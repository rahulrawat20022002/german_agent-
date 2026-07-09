import { useEffect, useRef } from "react";
import { SCENARIOS } from "../scenarios.js";

/* ---------------------------------------------------------------------------
 * The award-site landing page. All DOM sections scroll over the fixed 3D
 * canvas (rendered by App). This component feeds page scroll progress into
 * progressRef so the 3D scene animates with the scroll.
 * ------------------------------------------------------------------------- */

// Reveal-on-scroll wrapper (IntersectionObserver adds .in once).
function Reveal({ children, delay = 0, className = "", as: Tag = "div" }) {
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          el.classList.add("in");
          io.disconnect();
        }
      },
      { threshold: 0.2 }
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return (
    <Tag ref={ref} className={`reveal ${className}`} style={{ transitionDelay: `${delay}ms` }}>
      {children}
    </Tag>
  );
}

// 3D-tilting card that follows the cursor.
function TiltCard({ children, className = "", onClick }) {
  const ref = useRef(null);
  const onMove = (e) => {
    const el = ref.current;
    const r = el.getBoundingClientRect();
    const px = (e.clientX - r.left) / r.width - 0.5;
    const py = (e.clientY - r.top) / r.height - 0.5;
    el.style.setProperty("--rx", `${py * -10}deg`);
    el.style.setProperty("--ry", `${px * 12}deg`);
  };
  const onLeave = () => {
    const el = ref.current;
    el.style.setProperty("--rx", "0deg");
    el.style.setProperty("--ry", "0deg");
  };
  return (
    <button
      ref={ref}
      className={`tilt ${className}`}
      onMouseMove={onMove}
      onMouseLeave={onLeave}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

const MARQUEE = [
  "Na klar", "Genau", "Alles klar", "Wie bitte?", "Stimmt so", "Passt schon",
  "Doch!", "Einen Moment", "Gerne", "Ehrlich?", "Los geht's", "Weiter so",
];

export default function Landing({ onStart, progressRef }) {
  // Feed window scroll progress (0..1) into the 3D scene.
  useEffect(() => {
    const onScroll = () => {
      const max = document.documentElement.scrollHeight - window.innerHeight;
      progressRef.current.target = max > 0 ? Math.min(1, window.scrollY / max) : 0;
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      progressRef.current.target = 0;
    };
  }, [progressRef]);

  return (
    <div className="page">
      {/* ------------------------------------------------ nav */}
      <nav className="nav">
        <span className="wordmark">
          Lena<span className="wordmark-dot">.</span>
        </span>
        <button className="btn btn-ghost btn-sm" onClick={() => onStart(null)}>
          Start practicing
        </button>
      </nav>

      {/* ------------------------------------------------ hero */}
      <header className="hero">
        <Reveal>
          <p className="eyebrow">Dein KI-Sprachpartner · A1–B1</p>
        </Reveal>
        <Reveal delay={120}>
          <h1 className="hero-title">
            Sprich Deutsch.
            <br />
            <em>Wirklich.</em>
          </h1>
        </Reveal>
        <Reveal delay={260}>
          <p className="hero-sub">
            Daily conversation practice with Lena — a patient, bilingual tutor who
            chats with you in German and explains your mistakes in plain English.
          </p>
        </Reveal>
        <Reveal delay={380}>
          <div className="hero-cta">
            <button className="btn btn-primary" onClick={() => onStart(null)}>
              Jetzt üben <span aria-hidden>→</span>
            </button>
            <a className="btn btn-ghost" href="#how">
              See how it works
            </a>
          </div>
        </Reveal>
        <div className="scroll-cue" aria-hidden>
          <span>scroll</span>
          <i />
        </div>
      </header>

      {/* ------------------------------------------------ marquee */}
      <div className="marquee" aria-hidden>
        <div className="marquee-track">
          {[0, 1].map((dup) => (
            <span key={dup}>
              {MARQUEE.map((w) => (
                <span className="marquee-item" key={w}>
                  {w} <i>·</i>
                </span>
              ))}
            </span>
          ))}
        </div>
      </div>

      {/* ------------------------------------------------ how it works */}
      <section className="section" id="how">
        <Reveal>
          <p className="kicker">01 — Wie es funktioniert</p>
          <h2 className="section-title">
            A conversation, <em>not a lecture</em>
          </h2>
        </Reveal>
        <div className="steps">
          {[
            {
              n: "01",
              de: "Du schreibst",
              en: "Write in German — or English when you're stuck. Lena keeps the conversation flowing either way.",
            },
            {
              n: "02",
              de: "Lena antwortet",
              en: "She replies in natural, spoken-style German, pitched just above your level — comprehensible input.",
            },
            {
              n: "03",
              de: "Du wächst",
              en: "Every mistake gets a Quick note: what you wrote, the fix, and the rule in one plain-English sentence.",
            },
          ].map((s, i) => (
            <Reveal key={s.n} delay={i * 140} className="step">
              <span className="step-n">{s.n}</span>
              <h3>{s.de}</h3>
              <p>{s.en}</p>
            </Reveal>
          ))}
        </div>
      </section>

      {/* ------------------------------------------------ correction demo */}
      <section className="section demo-section">
        <Reveal>
          <p className="kicker">02 — Die Korrektur</p>
          <h2 className="section-title">
            Mistakes become <em>Quick notes</em>
          </h2>
        </Reveal>
        {/*
          HIGGSFIELD SLOT: when the Higgsfield MCP server is connected, a
          generated product video can replace/augment this live demo:
          <video className="demo-video" src="/media/lena-demo.mp4" autoPlay muted loop playsInline />
        */}
        <div className="demo-chat">
          <Reveal delay={150} className="demo-row user">
            <div className="bubble user-bubble">Ich habe gestern ins Kino gegangen.</div>
          </Reveal>
          <Reveal delay={700} className="demo-row lena">
            <div className="bubble lena-bubble">
              <div className="lena-reply">Oh, schön! Welchen Film hast du gesehen? 🎬</div>
              <div className="note">
                <div className="note-head">💬 Quick note</div>
                <div className="note-line">
                  <span className="note-label">You wrote:</span>{" "}
                  <span className="note-wrong">Ich habe gestern ins Kino gegangen.</span>
                </div>
                <div className="note-line">
                  <span className="note-label">Better:</span>{" "}
                  <span className="note-right">Ich bin gestern ins Kino gegangen.</span>
                </div>
                <div className="note-explain">
                  Movement verbs like <em>gehen</em> take <em>sein</em>, not{" "}
                  <em>haben</em>, in the perfect tense.
                </div>
              </div>
            </div>
          </Reveal>
          <Reveal delay={1250} className="demo-row user">
            <div className="bubble user-bubble">Ich bin gestern ins Kino gegangen! Der Film war toll.</div>
          </Reveal>
          <Reveal delay={1800} className="demo-row lena">
            <div className="bubble lena-bubble">
              <div className="lena-reply">Perfekt! 🎉 Und was für ein Film war es?</div>
              <div className="praise">✨ Nailed it — that perfect tense was spot on.</div>
            </div>
          </Reveal>
        </div>
      </section>

      {/* ------------------------------------------------ scenarios */}
      <section className="section">
        <Reveal>
          <p className="kicker">03 — Die Szenen</p>
          <h2 className="section-title">
            Wähle deine <em>Szene</em>
          </h2>
          <p className="section-sub">
            Nine everyday situations from real life in Germany. Click one to start
            practicing it right away.
          </p>
        </Reveal>
        <div className="scenario-grid">
          {SCENARIOS.map((s, i) => (
            <Reveal key={s.id} delay={(i % 3) * 110}>
              <TiltCard className="scenario-card" onClick={() => onStart(s)}>
                <span className="scenario-emoji" aria-hidden>{s.emoji}</span>
                <span className="scenario-title">{s.title}</span>
                <span className="scenario-blurb">{s.blurb}</span>
                <span className="scenario-go" aria-hidden>Üben →</span>
              </TiltCard>
            </Reveal>
          ))}
        </div>
      </section>

      {/* ------------------------------------------------ levels */}
      <section className="section">
        <Reveal>
          <p className="kicker">04 — Dein Niveau</p>
          <h2 className="section-title">
            Lena <em>passt sich an</em>
          </h2>
        </Reveal>
        <div className="levels">
          {[
            { l: "A1", t: "Anfänger", d: "Short, simple sentences. Present tense. The everyday basics, gently." },
            { l: "A2", t: "Alltag", d: "Clear everyday German, stretching softly toward B1 — comprehensible input." },
            { l: "B1", t: "Gespräche", d: "Connected, natural sentences. Subordinate clauses. Real conversations." },
          ].map((x, i) => (
            <Reveal key={x.l} delay={i * 140} className="level-card">
              <span className="level-badge">{x.l}</span>
              <h3>{x.t}</h3>
              <p>{x.d}</p>
            </Reveal>
          ))}
        </div>
        <Reveal delay={200}>
          <p className="levels-note">
            Plus a running <strong>„Vocab I struggled with“</strong> list, collected
            automatically from your corrections — review it whenever you like.
          </p>
        </Reveal>
      </section>

      {/* ------------------------------------------------ final CTA */}
      <section className="finale">
        <Reveal>
          <h2 className="finale-title">
            Bereit, wenn <em>du</em> es bist.
          </h2>
        </Reveal>
        <Reveal delay={140}>
          <p className="finale-sub">No streaks. No pressure. Just conversation.</p>
        </Reveal>
        <Reveal delay={260}>
          <button className="btn btn-primary btn-lg" onClick={() => onStart(null)}>
            Los geht's <span aria-hidden>→</span>
          </button>
        </Reveal>
      </section>

      <footer className="footer">
        <span>Lena — built with React, Three.js & Gemini.</span>
        <span>Made for learners living in Germany. 🇩🇪</span>
      </footer>
    </div>
  );
}
