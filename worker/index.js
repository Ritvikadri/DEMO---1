// TextTone API proxy – keys live only here (Worker secrets), never in the browser.
const MAX_CHARS = 20000;
const json = (o, s, h) => new Response(JSON.stringify(o), { status: s, headers: { "Content-Type": "application/json", ...h } });

export default {
  async fetch(req, env) {
    const origin = req.headers.get("Origin") || "";
    const allowed = (env.ALLOWED_ORIGIN || "").split(",").map(s => s.trim()).filter(Boolean);
    const cors = {
      "Access-Control-Allow-Origin": allowed.includes(origin) ? origin : (allowed[0] || ""),
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
      Vary: "Origin"
    };
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    if (!allowed.includes(origin)) return json({ error: "Origin not allowed" }, 403, cors);
    if (req.method !== "POST") return json({ error: "POST only" }, 405, cors);

    const url = new URL(req.url);
    let body; try { body = await req.json(); } catch { return json({ error: "Bad JSON" }, 400, cors); }

    /* ---- Gemini: summarize / rewrite / translate / detect ---- */
    if (url.pathname === "/api/ai") {
      const prompt = String(body.prompt || "");
      if (!prompt || prompt.length > MAX_CHARS) return json({ error: "Prompt missing or too long" }, 400, cors);
      if (!env.GEMINI_API_KEY) return json({ error: "Server has no Gemini key configured" }, 500, cors);
      const model = env.GEMINI_MODEL || "gemini-2.5-flash";
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": env.GEMINI_API_KEY },
        body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] })
      });
      const j = await r.json();
      if (j.error) return json({ error: j.error.message }, 502, cors);
      const text = ((j.candidates?.[0]?.content?.parts) || []).map(p => p.text).join("");
      return json({ text }, 200, cors);
    }

    /* ---- OpenAI: text to speech (MP3) ---- */
    if (url.pathname === "/api/tts") {
      const input = String(body.input || "");
      if (!input || input.length > 4096) return json({ error: "Text missing or longer than 4096 characters" }, 400, cors);
      if (!env.OPENAI_API_KEY) return json({ error: "Server has no OpenAI key configured" }, 500, cors);
      const voices = ["alloy", "ash", "coral", "echo", "fable", "nova", "onyx", "sage", "shimmer"];
      const voice = voices.includes(body.voice) ? body.voice : "coral";
      const speed = Math.min(4, Math.max(0.25, +body.speed || 1));
      const r = await fetch("https://api.openai.com/v1/audio/speech", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + env.OPENAI_API_KEY },
        body: JSON.stringify({ model: "gpt-4o-mini-tts", voice, input, speed })
      });
      if (!r.ok) { let m = "OpenAI request failed"; try { m = (await r.json()).error.message || m; } catch {} return json({ error: m }, 502, cors); }
      return new Response(r.body, { status: 200, headers: { "Content-Type": "audio/mpeg", ...cors } });
    }
    return json({ error: "Not found" }, 404, cors);
  }
};
