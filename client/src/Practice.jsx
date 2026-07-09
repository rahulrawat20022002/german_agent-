import { useEffect, useRef, useState } from "react";
import { SCENARIOS } from "./scenarios.js";
import { sendChat } from "./api.js";

const LEVELS = ["A1", "A2", "B1"];

// Hidden control message that asks Lena to open the conversation.
const OPENER = {
  role: "user",
  content:
    "(Beginne bitte das Gespräch auf Deutsch: begrüße mich freundlich und stelle mir eine erste, einfache Frage passend zur Situation.)",
  hidden: true,
};

// Friendly labels for mistake categories (the "where do I lack" panel).
const CATEGORY_LABELS = {
  gender: "Gender (der/die/das)",
  case: "Cases (Akk/Dat)",
  "word-order": "Word order",
  "verb-form": "Verb forms",
  preposition: "Prepositions",
  spelling: "Spelling",
  vocab: "Word choice",
  other: "Other",
};

let idSeq = 0;
const uid = () => `m${idSeq++}`;

/* ---------------------------------------------------------------------------
 * Voice layer — free browser Web Speech APIs, running as a HANDS-FREE loop:
 *
 *   chat starts ─► Lena speaks ─► mic auto-arms ─► you speak ─► auto-send ─►
 *        ▲                                                        │
 *        └────────────── Lena replies (spoken) ◄──────────────────┘
 *
 * The mic is deliberately OFF while Lena is speaking (she'd hear herself
 * through your speakers) and re-arms the moment she finishes. Browsers stop
 * recognition after a few seconds of silence — we transparently restart it.
 * A server-side upgrade path (/api/transcribe, /api/speak) can replace these
 * APIs later without touching the conversation logic.
 * ------------------------------------------------------------------------- */
const SpeechRecognitionImpl =
  typeof window !== "undefined" &&
  (window.SpeechRecognition || window.webkitSpeechRecognition);

// Don't read emoji names aloud.
const stripForSpeech = (s) =>
  (s || "").replace(/\p{Extended_Pictographic}/gu, "").replace(/\s+/g, " ").trim();

function pickVoice(langPrefix, preferred = []) {
  const voices = window.speechSynthesis?.getVoices?.() || [];
  const inLang = voices.filter((v) => v.lang?.toLowerCase().startsWith(langPrefix));
  for (const name of preferred) {
    const hit = inLang.find((v) => v.name.includes(name));
    if (hit) return hit;
  }
  return inLang[0] || null;
}

export default function Practice({ initialScenario = null, onHome }) {
  const [level, setLevel] = useState("A2");
  const [scenario, setScenario] = useState(initialScenario || SCENARIOS[0]);
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [showCorrections, setShowCorrections] = useState(true);
  const [vocab, setVocab] = useState([]); // [{word, en}] words worth reviewing
  const [mistakes, setMistakes] = useState({}); // {category: count} — focus areas
  const [started, setStarted] = useState(false);

  // Voice state
  const [voiceOn, setVoiceOn] = useState(true); // Lena speaks her replies
  const [handsFree, setHandsFree] = useState(Boolean(SpeechRecognitionImpl));
  const [listening, setListening] = useState(false); // mic actually hot
  const [speaking, setSpeaking] = useState(false); // TTS in progress
  const [micLang, setMicLang] = useState("de"); // "de" speak German | "en" when stuck

  const scrollRef = useRef(null);
  const inputRef = useRef(null);
  const bootRef = useRef(false); // guards StrictMode double-mount
  const recognitionRef = useRef(null);

  // Live flags for long-lived speech callbacks (avoid stale closures).
  const wantListenRef = useRef(Boolean(SpeechRecognitionImpl)); // hands-free desired
  const speakingRef = useRef(false);
  const listeningRef = useRef(false);
  const speechFallbackTimer = useRef(null);
  const speakGenRef = useRef(0); // invalidates event handlers of canceled speech

  const stateRef = useRef({});
  useEffect(() => {
    stateRef.current = { messages, loading, level, scenario, voiceOn, showCorrections, micLang, started };
  });

  // If the user picked a scenario on the landing page, jump straight in.
  useEffect(() => {
    if (initialScenario && !bootRef.current) {
      bootRef.current = true;
      startConversation(initialScenario);
    }
    // Warm up the TTS voice list (loads async in most browsers).
    window.speechSynthesis?.getVoices?.();
    return () => {
      wantListenRef.current = false;
      recognitionRef.current?.abort?.();
      window.speechSynthesis?.cancel?.();
      clearTimeout(speechFallbackTimer.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [messages, loading]);

  // ----- learning trackers --------------------------------------------------
  function addVocab(items) {
    if (!items?.length) return;
    setVocab((prev) => {
      const seen = new Set(prev.map((v) => v.word.toLowerCase()));
      const next = [...prev];
      for (const it of items) {
        const word = (it.word || "").trim();
        if (word && !seen.has(word.toLowerCase())) {
          seen.add(word.toLowerCase());
          next.push({ word, en: (it.en || "").trim() });
        }
      }
      return next;
    });
  }

  function addMistake(category) {
    if (!category) return;
    setMistakes((prev) => ({ ...prev, [category]: (prev[category] || 0) + 1 }));
  }

  // ----- hands-free mic loop -------------------------------------------------
  function startListening() {
    const rec = ensureRecognition();
    if (!rec || listeningRef.current) return;
    if (speakingRef.current || stateRef.current.loading) return; // never over Lena's voice
    rec.lang = stateRef.current.micLang === "en" ? "en-US" : "de-DE";
    try {
      rec.start();
      listeningRef.current = true;
      setListening(true);
    } catch {
      /* start() throws if already running — harmless */
    }
  }

  function stopListening() {
    listeningRef.current = false;
    setListening(false);
    recognitionRef.current?.stop?.();
  }

  // Re-arm the mic when it's our turn to talk again (hands-free only).
  function maybeResumeListening(delay = 400) {
    if (!wantListenRef.current) return;
    setTimeout(() => {
      if (
        wantListenRef.current &&
        !speakingRef.current &&
        !listeningRef.current &&
        !stateRef.current.loading &&
        stateRef.current.started
      ) {
        startListening();
      }
    }, delay);
  }

  function ensureRecognition() {
    if (!SpeechRecognitionImpl) return null;
    if (recognitionRef.current) return recognitionRef.current;
    const rec = new SpeechRecognitionImpl();
    rec.interimResults = true;
    rec.continuous = false;
    rec.maxAlternatives = 1;
    rec.onresult = (e) => {
      let finalText = "";
      let interim = "";
      for (const res of e.results) {
        if (res.isFinal) finalText += res[0].transcript;
        else interim += res[0].transcript;
      }
      if (interim) setInput(interim);
      if (finalText.trim()) {
        setInput("");
        sendText(finalText.trim());
      }
    };
    // Fires on every stop: after a result, after silence, after errors.
    // In hands-free mode we simply re-arm (unless Lena is busy).
    rec.onend = () => {
      listeningRef.current = false;
      setListening(false);
      maybeResumeListening(450);
    };
    rec.onerror = (e) => {
      listeningRef.current = false;
      setListening(false);
      if (e.error === "not-allowed" || e.error === "audio-capture") {
        wantListenRef.current = false;
        setHandsFree(false);
        setError(
          e.error === "not-allowed"
            ? "Microphone access was blocked. Allow the mic in your browser's site settings, then click 🎤."
            : "No microphone found. Plug one in, then click 🎤."
        );
      }
      // other errors (no-speech, network, aborted): onend handles the restart
    };
    recognitionRef.current = rec;
    return rec;
  }

  // Mic button = hands-free master switch.
  function toggleHandsFree() {
    if (wantListenRef.current) {
      wantListenRef.current = false;
      setHandsFree(false);
      stopListening();
    } else {
      wantListenRef.current = true;
      setHandsFree(true);
      setError(null);
      window.speechSynthesis?.cancel(); // barge-in: stop Lena talking
      speakingRef.current = false;
      setSpeaking(false);
      startListening();
    }
  }

  // ----- text-to-speech ------------------------------------------------------
  // Speaks Lena's German reply; if there was a mistake, explains it in English
  // and then pronounces the corrected German slowly for shadowing. Returns
  // true if anything was queued. The mic re-arms when the last utterance ends.
  function speakTurn({ reply, note }) {
    const s = stateRef.current;
    if (!s.voiceOn || !window.speechSynthesis) return false;
    window.speechSynthesis.cancel();
    clearTimeout(speechFallbackTimer.current);

    const queue = [];
    const german = stripForSpeech(reply);
    if (german) queue.push({ text: german, lang: "de-DE", rate: 0.95 });
    if (note && s.showCorrections) {
      const explain = stripForSpeech(
        `Quick note: ${note.explanation || "there was a small mistake."} The better way to say it is:`
      );
      queue.push({ text: explain, lang: "en-US", rate: 1.0 });
      const corrected = stripForSpeech(note.corrected);
      if (corrected) queue.push({ text: corrected, lang: "de-DE", rate: 0.82 });
    }
    if (queue.length === 0) return false;

    speakingRef.current = true;
    setSpeaking(true);
    const gen = ++speakGenRef.current; // handlers of any canceled queue become no-ops
    let remaining = queue.length;
    const finish = () => {
      if (speakGenRef.current !== gen) return;
      remaining -= 1;
      if (remaining <= 0) {
        clearTimeout(speechFallbackTimer.current);
        speakingRef.current = false;
        setSpeaking(false);
        maybeResumeListening(300); // Lena finished — your turn
      }
    };

    let estMs = 2500;
    for (const item of queue) {
      estMs += item.text.length * 95 + 800;
      const u = new SpeechSynthesisUtterance(item.text);
      u.lang = item.lang;
      u.rate = item.rate;
      u.voice =
        item.lang === "de-DE"
          ? pickVoice("de", ["Anna", "Petra", "Google Deutsch", "Markus", "Helena"])
          : pickVoice("en", ["Samantha", "Google US English", "Aria"]);
      u.onend = finish;
      u.onerror = finish; // includes cancel/interrupt
      window.speechSynthesis.speak(u);
    }
    // Safety net: some browsers drop utterance events — never leave the loop stuck.
    speechFallbackTimer.current = setTimeout(() => {
      if (speakingRef.current && speakGenRef.current === gen) {
        speakingRef.current = false;
        setSpeaking(false);
        maybeResumeListening(200);
      }
    }, estMs);
    return true;
  }

  // ----- conversation core ---------------------------------------------------
  async function runTurn(history, scenarioOverride) {
    setLoading(true);
    setError(null);
    const s = stateRef.current;
    try {
      const data = await sendChat({
        messages: history,
        level: s.level,
        scenario: (scenarioOverride || s.scenario).prompt,
      });
      const assistant = {
        id: uid(),
        role: "assistant",
        content: data.reply || "",
        note: data.note || null,
        praise: data.praise || null,
      };
      setMessages([...history, assistant]);
      addVocab(data.vocab);
      if (data.note) addMistake(data.note.category);
      setLoading(false);
      const spoke = speakTurn(data);
      if (!spoke) maybeResumeListening(500); // voice off → your turn right away
    } catch (e) {
      setError(e.message || "Something went wrong.");
      setMessages(history);
      setLoading(false);
      maybeResumeListening(800); // let the user retry by voice too
    }
  }

  function startConversation(nextScenario = scenario) {
    setScenario(nextScenario);
    setVocab([]);
    setMistakes({});
    setError(null);
    setStarted(true);
    window.speechSynthesis?.cancel();
    // Entering a chat = hands-free from the first moment (if supported).
    if (SpeechRecognitionImpl) {
      wantListenRef.current = true;
      setHandsFree(true);
    }
    const history = [{ id: uid(), ...OPENER }];
    setMessages(history);
    runTurn(history, nextScenario);
  }

  // Shared by the composer (typed) and the mic (spoken).
  function sendText(text) {
    const s = stateRef.current;
    if (!text || s.loading) return;
    window.speechSynthesis?.cancel(); // don't talk over the user's new turn
    stopListening(); // mic pauses while Lena thinks & speaks; auto re-arms after
    const userMsg = { id: uid(), role: "user", content: text };
    const history = [...s.messages, userMsg];
    setMessages(history);
    setInput("");
    runTurn(history);
  }

  function handleSend(e) {
    e?.preventDefault();
    sendText(input.trim());
    inputRef.current?.focus();
  }

  const visibleMessages = messages.filter((m) => !m.hidden);
  const maxMistakes = Math.max(1, ...Object.values(mistakes));
  const focusEntries = Object.entries(mistakes).sort((a, b) => b[1] - a[1]);

  const micTitle = handsFree
    ? "Hands-free is ON — click to turn the mic off"
    : "Start hands-free voice mode";

  return (
    <div className="app">
      <header className="topbar">
        <button className="brand" onClick={onHome} title="Back to start">
          <span className="avatar" aria-hidden>L</span>
          <div>
            <div className="brand-name">Lena</div>
            <div className="brand-sub">Your German conversation partner</div>
          </div>
        </button>

        <div className="controls">
          <label className="level">
            Level
            <select value={level} onChange={(e) => setLevel(e.target.value)}>
              {LEVELS.map((l) => (
                <option key={l} value={l}>{l}</option>
              ))}
            </select>
          </label>

          <label className="toggle">
            <input
              type="checkbox"
              checked={voiceOn}
              onChange={(e) => {
                setVoiceOn(e.target.checked);
                if (!e.target.checked) window.speechSynthesis?.cancel();
              }}
            />
            🔊 Voice
          </label>

          <label className="toggle">
            <input
              type="checkbox"
              checked={showCorrections}
              onChange={(e) => setShowCorrections(e.target.checked)}
            />
            Corrections
          </label>

          {started && (
            <button className="btn btn-ghost btn-sm" onClick={() => startConversation(scenario)}>
              New chat
            </button>
          )}
        </div>
      </header>

      {!started ? (
        <main className="picker">
          <h1>Was möchtest du üben?</h1>
          <p className="picker-sub">
            Pick a situation — the conversation is hands-free: Lena speaks, then the mic
            listens for your answer automatically.
          </p>
          <div className="scenario-grid picker-grid">
            {SCENARIOS.map((s) => (
              <button key={s.id} className="scenario-card" onClick={() => startConversation(s)}>
                <span className="scenario-emoji" aria-hidden>{s.emoji}</span>
                <span className="scenario-title">{s.title}</span>
                <span className="scenario-blurb">{s.blurb}</span>
              </button>
            ))}
          </div>
        </main>
      ) : (
        <main className="chat-layout">
          <section className="chat">
            <div className="scenario-chip">
              {scenario.emoji} {scenario.title}
              {listening && <span className="listening-chip">● listening…</span>}
              {speaking && <span className="speaking-chip">🔊 Lena spricht…</span>}
            </div>

            <div className="messages" ref={scrollRef}>
              {visibleMessages.map((m) =>
                m.role === "user" ? (
                  <div key={m.id} className="row user">
                    <div className="bubble user-bubble">{m.content}</div>
                  </div>
                ) : (
                  <div key={m.id} className="row lena">
                    <div className="bubble lena-bubble">
                      <div className="lena-reply">{m.content}</div>
                      {showCorrections && m.note && (
                        <div className="note">
                          <div className="note-head">
                            💬 Quick note
                            {m.note.category && CATEGORY_LABELS[m.note.category] && (
                              <span className="note-tag">{CATEGORY_LABELS[m.note.category]}</span>
                            )}
                          </div>
                          <div className="note-line">
                            <span className="note-label">You said:</span>{" "}
                            <span className="note-wrong">{m.note.original}</span>
                          </div>
                          <div className="note-line">
                            <span className="note-label">Better:</span>{" "}
                            <span className="note-right">{m.note.corrected}</span>
                          </div>
                          <div className="note-explain">{m.note.explanation}</div>
                        </div>
                      )}
                      {showCorrections && m.praise && (
                        <div className="praise">✨ {m.praise}</div>
                      )}
                    </div>
                  </div>
                )
              )}

              {loading && (
                <div className="row lena">
                  <div className="bubble lena-bubble typing">
                    <span></span><span></span><span></span>
                  </div>
                </div>
              )}
            </div>

            {error && <div className="error">{error}</div>}

            <form className="composer" onSubmit={handleSend}>
              {SpeechRecognitionImpl && (
                <>
                  <button
                    type="button"
                    className={`mic-btn ${listening ? "recording" : handsFree ? "armed" : ""}`}
                    onClick={toggleHandsFree}
                    title={micTitle}
                    aria-label={micTitle}
                  >
                    {handsFree ? "🎤" : "🔇"}
                  </button>
                  <button
                    type="button"
                    className="lang-chip"
                    onClick={() => setMicLang((l) => (l === "de" ? "en" : "de"))}
                    title="Language the microphone listens for — switch to EN when you're stuck"
                  >
                    {micLang.toUpperCase()}
                  </button>
                </>
              )}
              <input
                ref={inputRef}
                type="text"
                value={input}
                placeholder={
                  listening
                    ? "Sprich jetzt — ich höre zu…"
                    : speaking
                      ? "Lena spricht… (mic re-arms after)"
                      : handsFree
                        ? "Hands-free active — or type here…"
                        : "Schreib auf Deutsch… (or English if you're stuck)"
                }
                onChange={(e) => setInput(e.target.value)}
                disabled={loading}
              />
              <button type="submit" disabled={loading || !input.trim()}>
                Send
              </button>
            </form>
          </section>

          <aside className="sidebar">
            <h2>Focus areas</h2>
            {focusEntries.length === 0 ? (
              <p className="empty">Your mistake patterns will show up here so you know what to drill.</p>
            ) : (
              <ul className="focus-list">
                {focusEntries.map(([cat, count]) => (
                  <li key={cat} className="focus-row">
                    <span className="focus-label">{CATEGORY_LABELS[cat] || cat}</span>
                    <span className="focus-bar">
                      <i style={{ width: `${(count / maxMistakes) * 100}%` }} />
                    </span>
                    <span className="focus-count">{count}×</span>
                  </li>
                ))}
              </ul>
            )}

            <h2>Vocab to review</h2>
            {vocab.length === 0 ? (
              <p className="empty">Words from your corrections (and useful new ones) collect here.</p>
            ) : (
              <ul className="vocab-list">
                {vocab.map((v) => (
                  <li key={v.word}>
                    <span className="vocab-word">{v.word}</span>
                    {v.en && <span className="vocab-en"> — {v.en}</span>}
                  </li>
                ))}
              </ul>
            )}
          </aside>
        </main>
      )}
    </div>
  );
}
