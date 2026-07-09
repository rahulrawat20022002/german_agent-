// Thin wrapper around the backend chat endpoint.
export async function sendChat({ messages, level, scenario }) {
  let res;
  try {
    res = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      // Send only role/content to the API — strip any UI-only fields.
      body: JSON.stringify({
        messages: messages.map((m) => ({ role: m.role, content: m.content })),
        level,
        scenario,
      }),
    });
  } catch {
    throw new Error(
      "Can't reach the tutor backend. Start it with `npm run dev` from the project root."
    );
  }

  if (!res.ok) {
    let msg = null;
    try {
      const data = await res.json();
      msg = data.error || null;
    } catch {
      /* non-JSON error body (e.g. proxy error when the backend is down) */
    }
    if (!msg) {
      msg =
        res.status >= 500
          ? "The tutor backend isn't running. Start it with `npm run dev` from the project root, then open http://localhost:5173."
          : `Request failed (${res.status}).`;
    }
    throw new Error(msg);
  }
  return res.json();
}
