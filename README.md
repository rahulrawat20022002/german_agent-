# Lena — German Conversation Practice 🇩🇪

A cinematic, award-site-style web app for practicing everyday, spoken-style German
with **Lena**, a patient bilingual tutor. You write in German (or English when
you're stuck) and Lena replies naturally in German at a level slightly above yours.
When you make a mistake, she adds a short English **💬 Quick note** showing what
you wrote, the correction, and a one-line explanation of the rule.

Built for a learner living in Germany working from **A2 → conversational fluency**.

## The experience

- 🌌 **3D landing page** (Three.js / react-three-fiber): a live GLSL
  noise-displaced shader orb, floating German phrases in 3D space, and a
  particle field — all reacting to **scroll** and **mouse parallax**
- 🎬 Scroll-driven journey: hero → phrase marquee → how it works → a live
  correction demo → scenario cards with 3D cursor tilt → levels → CTA
- 🖤 Dark editorial design system (Fraunces + Space Grotesk, gold/crimson on
  near-black), film-grain overlay, reveal-on-scroll animations
- ♿ Respects `prefers-reduced-motion` (WebGL scene and animations disabled)

## 🎙️ Voice buddy

Lena is a hands-free speaking partner:

- **🎤 Fully hands-free** — the moment you enter a chat, the loop runs itself:
  Lena speaks → the mic auto-arms → you talk → it auto-sends → she answers →
  the mic re-arms. No clicking. The mic is intentionally muted *while* Lena
  speaks (so she doesn't hear herself) and silently restarts after the
  browser's silence timeout. Click 🎤 once to pause hands-free, again to
  resume. A small **DE/EN** chip switches the mic language for when you're
  stuck.
- **🔊 Lena talks back** — her German reply is spoken aloud. If you made a
  mistake she says the correction **in English**, then pronounces the corrected
  German slowly so you can repeat it. Toggle with **🔊 Voice** in the top bar
  (corrections follow the **Corrections** toggle).
- **📊 Focus areas** — every mistake is categorized (gender, cases, word order,
  verb forms, prepositions…) and charted in the sidebar so you can see where
  you lack the most.
- **📚 Vocab to review** — words you struggled with *plus* useful new words from
  the conversation, each with an English meaning.

Voice uses the free browser Web Speech APIs — no extra keys, no extra cost.
**Use Chrome, Edge, or Safari** (Firefox has no speech recognition). Allow the
microphone when prompted. Voice quality follows your OS voices — on macOS,
System Settings → Accessibility → Spoken Content lets you download a nicer
German voice (e.g. "Anna (Premium)").

## Features

- 💬 Chat UI with message bubbles (you on the right, Lena on the left)
- ✅ English "Quick note" corrections in a distinct box under Lena's reply
- 🎚️ Switch your level (**A1 / A2 / B1**) any time — Lena recalibrates difficulty
- 🎭 Everyday scenarios: ordering food, coworker small talk, shopping, directions,
  doctor's appointment, weekend plans, roommate/apartment, the Bürgeramt — plus
  **free chat**
- 📒 A running **"Vocab I struggled with"** list, collected from your corrections
- 👁️ Toggle to **hide/show corrections** so you can just chat, then review after
- 🆕 Start a new conversation any time

## Tech

- **Frontend:** React (Vite) + **three.js / @react-three/fiber** for the 3D
  scene (lazy-loaded so the page paints instantly), single page, mobile-friendly
- **Backend:** Node/Express proxy that calls the **Google Gemini API**
  (default model `gemini-2.5-flash`, free tier) via the built-in `fetch` (no
  SDK). The full tutor persona and correction rules live in the system prompt;
  the whole conversation history is sent each turn so Lena remembers context.
  The backend hardens the model's JSON output (double-encoding, stray
  invisible characters) so the correction box renders reliably.
  ⚠️ Avoid `gemini-2.0-flash` — its free-tier quota is **0** on many accounts.
- Conversation state is kept in React memory (no database).

> Want a different model provider? Only `server/index.js` calls the model — the
> React frontend and the Lena JSON contract are provider-agnostic, so swapping in
> Ollama (local), Groq, or OpenRouter is a one-file change.

## Prerequisites

- **Node.js 18+** (uses the built-in `--watch` flag and `fetch`)
- A **free Google Gemini API key** — get one (no credit card) at
  https://aistudio.google.com/apikey

## Setup

```bash
# 1. Install dependencies (root = backend, and the client)
npm run install:all

# 2. Add your API key
cp .env.example .env
#    then open .env and set GEMINI_API_KEY=... (from https://aistudio.google.com/apikey)
```

> **Where the API key goes:** it is read from the `GEMINI_API_KEY`
> environment variable in `.env` (loaded by the backend). It is **never**
> hardcoded and **never** sent to the browser — all API calls go through the
> Express backend. `.env` is gitignored.

## Run (development)

```bash
npm run dev
```

This starts both:
- the backend on **http://localhost:3001**
- the Vite dev server on **http://localhost:5173** ← open this in your browser

The frontend proxies `/api` requests to the backend automatically.

## Run (production-style)

```bash
npm run build        # builds the client into client/dist
npm start            # starts the backend on :3001
```

Then serve `client/dist` with any static file server (or add static serving to
`server/index.js`), pointing its `/api` calls at the backend.

## How to use

1. Pick a scenario (or **Free chat**).
2. Lena greets you in German and asks a question — reply in German.
3. Stuck? Write in English; Lena gives you the German you need and continues.
4. Watch the **Quick note** boxes for corrections, and review the
   **Vocab I struggled with** list on the side.
5. Change your **Level** in the top bar whenever it feels too easy or too hard.

## Project structure

```
.
├── package.json          # backend deps + dev scripts (runs both apps)
├── .env.example          # copy to .env and add your key
├── server/
│   └── index.js          # Express + Gemini API; system prompt = Lena's brain
└── client/
    ├── index.html        # fonts (Fraunces, Space Grotesk) + favicon
    ├── vite.config.js    # /api proxy -> :3001
    └── src/
        ├── App.jsx            # view switcher + fixed 3D canvas + grain
        ├── Practice.jsx       # the chat app (topbar, picker, chat, vocab)
        ├── api.js             # calls /api/chat
        ├── scenarios.js       # the everyday scenario list
        ├── styles.css         # the whole design system
        └── landing/
            ├── Landing.jsx    # scroll sections, reveals, tilt cards
            └── Scene.jsx      # shader orb, 3D word sprites, particles
```

## Not in v1 (structured for later)

- **Voice input/output** (speech-to-text and text-to-speech). The code is
  text-in/text-out on purpose so audio can be added without changing the
  conversation logic. Look for the clearly marked plug-in points:
  - `server/index.js` — where `/api/transcribe` and `/api/speak` would live
  - `client/src/Practice.jsx` — a comment in the composer where a mic button goes
- **AI-generated hero/demo video** (e.g. via Higgsfield). The landing page has a
  marked `HIGGSFIELD SLOT` comment in `client/src/landing/Landing.jsx` where a
  generated `<video>` can drop in. The real-time WebGL scene covers the motion
  design in the meantime (and reacts to scroll/mouse, which video can't).

## Notes

- If you see an "Invalid or missing API key" error, check that `.env` exists and
  `GEMINI_API_KEY` is set, then restart `npm run dev`.
- Lena returns a small JSON object each turn (reply + optional correction +
  vocab), enforced by Gemini's response schema, so the correction box renders
  reliably; the backend also parses defensively and falls back to plain text.
- The Gemini free tier has generous but real rate limits — if you hit one you'll
  see a "Rate limited" message; wait a moment and retry.
