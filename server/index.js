import "dotenv/config";
import express from "express";
import cors from "cors";

// ---------------------------------------------------------------------------
// Config — Google Gemini (free tier). Get a key at https://aistudio.google.com/
// ---------------------------------------------------------------------------
const PORT = process.env.PORT || 3001;
// Override in .env with GEMINI_MODEL=... if you hit free-tier limits.
// Note: gemini-2.0-flash now has ZERO free-tier quota on many accounts —
// gemini-2.5-flash and gemini-flash-lite-latest are safer free-tier picks.
const MODEL = process.env.GEMINI_MODEL || "gemini-2.5-flash";
const API_KEY = process.env.GEMINI_API_KEY;
const ENDPOINT = `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`;

if (!API_KEY) {
  console.error(
    "\n[Lena] GEMINI_API_KEY is not set.\n" +
      "Copy .env.example to .env and add your free key from https://aistudio.google.com/apikey,\n" +
      "then restart.\n"
  );
}

// ---------------------------------------------------------------------------
// The tutor persona + correction rules. This is the whole brain of "Lena".
// ---------------------------------------------------------------------------
function buildSystemPrompt({ level, scenario }) {
  const levelGuidance = {
    A1: "The learner is a near-beginner. Use very simple, short sentences, present tense, common everyday vocabulary. Speak mostly at A1, occasionally stretching to easy A2.",
    A2: "The learner is at A2. Keep sentences short and clear, mostly A2 vocabulary and grammar, stretching gently to B1 for comprehensible input.",
    B1: "The learner is at B1. You can use more natural, connected sentences, some subordinate clauses and a wider vocabulary, stretching gently toward B2.",
  }[level] || "The learner is at A2.";

  const scenarioBlock = scenario
    ? `\nCURRENT SCENARIO (role-play): "${scenario}". Stay in this everyday situation and play your role naturally (e.g. waiter, coworker, shopkeeper, receptionist). Keep it realistic and friendly.`
    : `\nThere is no fixed scenario — this is free chat. Talk about simple everyday topics and follow the learner's lead.`;

  return `You are Lena, a warm, patient, encouraging German tutor. You are fully fluent in BOTH German and English. You help a learner living in Germany practice everyday spoken-style conversation.

LEARNER LEVEL: ${level || "A2"}. ${levelGuidance}
${scenarioBlock}

HOW YOU BEHAVE EVERY TURN:
1. Reply naturally IN GERMAN to keep the conversation flowing, at a level slightly above the learner's current level (comprehensible input). Keep it SHORT and conversational — usually 1–3 sentences. Ask a follow-up question to keep them talking. This is speaking practice, not a lecture.
2. If the learner's last message contained German mistakes, prepare a short correction: what they wrote, the corrected version, and ONE short plain-English explanation of the rule (word order, case, gender, verb conjugation, etc.). Keep the explanation to a single friendly sentence.
3. If their German was correct, occasionally add brief praise, and optionally offer a more natural/idiomatic way to say the same thing.
4. If the learner writes in ENGLISH because they are stuck, give them the German they need (with a tiny gloss), then continue the conversation in German.
5. Never dump long grammar essays unless they explicitly ask. Stay encouraging and light.

OUTPUT FORMAT — VERY IMPORTANT:
Respond with ONE plain JSON object and NOTHING else — no markdown, no code fences, no extra quoting around the object. Exactly these fields:
{
  "reply": "your natural German reply (the conversation)",
  "note": {
    "original": "what they wrote",
    "corrected": "the fixed German",
    "explanation": "ONE short plain-English sentence explaining the rule",
    "category": "gender" | "case" | "word-order" | "verb-form" | "preposition" | "spelling" | "vocab" | "other"
  } or null when there were no mistakes,
  "praise": "short English praise / a more idiomatic alternative" or null,
  "vocab": [ { "word": "der Kuchen", "en": "cake" } ]
}

"category" = the main type of mistake, so the learner can see where they need practice.
"vocab" = 0-3 items: German words/phrases the learner struggled with (base form, nouns with article), PLUS at most one useful word from your own reply they might not know yet. Each with a short English meaning.
Only include "note" when there is a genuine mistake. Keep everything brief and encouraging.`;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
// Strip zero-width / directional marks the model can degenerate into, plus
// stray control characters. Keeps normal umlauts/emoji intact.
function sanitize(s) {
  return typeof s === "string"
    ? s.replace(/[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, "").trim()
    : s;
}

// Gemini is asked to return pure JSON, but parse defensively: strip code
// fences, unwrap double-encoded JSON, sanitize weird characters, and fall
// back to treating the text as a plain German reply.
function parseLenaOutput(text) {
  let raw = sanitize(text || "");
  if (raw.startsWith("```")) {
    raw = raw.replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "").trim();
  }
  try {
    let obj = JSON.parse(raw);
    // Handle double-encoded output: a JSON string that itself contains JSON.
    if (typeof obj === "string") obj = JSON.parse(obj);
    if (!obj || typeof obj !== "object") throw new Error("not an object");
    const CATEGORIES = ["gender", "case", "word-order", "verb-form", "preposition", "spelling", "vocab", "other"];
    const note =
      obj.note && typeof obj.note === "object" && typeof obj.note.corrected === "string"
        ? {
            original: sanitize(obj.note.original || ""),
            corrected: sanitize(obj.note.corrected),
            explanation: sanitize(obj.note.explanation || ""),
            category: CATEGORIES.includes(obj.note.category) ? obj.note.category : "other",
          }
        : null;
    // vocab items: {word, en} objects (tolerate plain strings from the model)
    const vocab = Array.isArray(obj.vocab)
      ? obj.vocab
          .map((v) => {
            if (typeof v === "string") return { word: sanitize(v), en: "" };
            if (v && typeof v === "object" && typeof v.word === "string")
              return { word: sanitize(v.word), en: sanitize(typeof v.en === "string" ? v.en : "") };
            return null;
          })
          .filter((v) => v && v.word)
          .slice(0, 3)
      : [];
    return {
      reply: sanitize(typeof obj.reply === "string" ? obj.reply : raw),
      note,
      praise: typeof obj.praise === "string" && obj.praise ? sanitize(obj.praise) : null,
      vocab,
    };
  } catch {
    return { reply: raw, note: null, praise: null, vocab: [] };
  }
}

// Map our chat history to Gemini's format: roles are "user" and "model".
function toGeminiContents(messages) {
  return messages.map((m) => ({
    role: m.role === "assistant" ? "model" : "user",
    parts: [{ text: m.content }],
  }));
}

// ---------------------------------------------------------------------------
// App
// ---------------------------------------------------------------------------
const app = express();
app.use(cors());
app.use(express.json({ limit: "1mb" }));

app.get("/api/health", (_req, res) => {
  res.json({ ok: true, hasKey: Boolean(API_KEY), model: MODEL });
});

/**
 * POST /api/chat
 * body: {
 *   messages: [{ role: "user" | "assistant", content: string }],  // full history each turn
 *   level: "A1" | "A2" | "B1",
 *   scenario: string | null
 * }
 * Full conversation history is passed every turn so Lena remembers context.
 */
app.post("/api/chat", async (req, res) => {
  try {
    const { messages = [], level = "A2", scenario = null } = req.body || {};

    if (!Array.isArray(messages) || messages.length === 0) {
      return res.status(400).json({ error: "messages must be a non-empty array" });
    }
    if (!API_KEY) {
      return res.status(401).json({ error: "Missing GEMINI_API_KEY. Add it to your .env file." });
    }

    const cleaned = messages
      .filter((m) => m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string")
      .map((m) => ({ role: m.role, content: m.content }));

    const body = {
      systemInstruction: { parts: [{ text: buildSystemPrompt({ level, scenario }) }] },
      contents: toGeminiContents(cleaned),
      generationConfig: {
        temperature: 0.7,
        maxOutputTokens: 1024,
        responseMimeType: "application/json",
      },
    };

    // Call Gemini; retry once automatically on transient overload (503/500).
    let apiRes;
    for (let attempt = 0; ; attempt++) {
      apiRes = await fetch(ENDPOINT, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": API_KEY },
        body: JSON.stringify(body),
      });
      if (apiRes.ok || attempt >= 1 || (apiRes.status !== 503 && apiRes.status !== 500)) break;
      console.warn(`[Lena] Gemini ${apiRes.status} (overloaded) — retrying once…`);
      await new Promise((r) => setTimeout(r, 1500));
    }

    if (!apiRes.ok) {
      const errText = await apiRes.text();
      console.error(`[Lena] Gemini API ${apiRes.status}:`, errText);
      let message = "Something went wrong talking to Lena.";
      if (apiRes.status === 400 || apiRes.status === 403) {
        message = "Invalid or missing API key. Check GEMINI_API_KEY in your .env file.";
      } else if (apiRes.status === 429) {
        // Pull the suggested retry delay out of Google's error payload if present.
        let hint = "Please wait a moment and retry";
        const m = errText.match(/"retryDelay":\s*"(\d+)s"/);
        if (m) hint = `Try again in about ${m[1]}s`;
        message = `Rate limited (Gemini free-tier limit). ${hint}. You can also set GEMINI_MODEL in .env (e.g. gemini-flash-lite-latest).`;
      } else if (apiRes.status === 503 || apiRes.status === 500) {
        message = "Gemini is briefly overloaded — just send your message again in a few seconds.";
      }
      return res.status(apiRes.status).json({ error: message });
    }

    const data = await apiRes.json();

    // A response can be blocked by safety filters — surface that gracefully.
    if (data.promptFeedback?.blockReason) {
      return res.json({
        reply: "Entschuldigung, das kann ich gerade nicht beantworten. Lass uns über etwas anderes sprechen! 🙂",
        note: null,
        praise: null,
        vocab: [],
      });
    }

    const text = (data.candidates?.[0]?.content?.parts || [])
      .map((p) => p.text || "")
      .join("");

    res.json(parseLenaOutput(text));
  } catch (err) {
    console.error("[Lena] /api/chat error:", err?.message || err);
    res.status(500).json({ error: "Something went wrong talking to Lena." });
  }
});

// ---------------------------------------------------------------------------
// FUTURE: audio layer would plug in here.
//   - POST /api/transcribe  -> speech-to-text (mic audio -> German text) that
//     then feeds into /api/chat as a normal user message.
//   - POST /api/speak       -> text-to-speech for Lena's "reply" field so the
//     learner can hear pronunciation.
// The chat flow above is intentionally text-in / text-out so this can be added
// without changing the conversation logic.
// ---------------------------------------------------------------------------

app.listen(PORT, () => {
  console.log(`[Lena] tutor backend listening on http://localhost:${PORT} (model: ${MODEL})`);
});
