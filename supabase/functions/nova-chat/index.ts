// Nova chat proxy — Supabase Edge Function (Deno)
// Keeps your AI key secret and streams replies to the site.
// Works with any OpenAI-compatible provider. Default: Groq (free tier, no credit card).
//
// Secrets to set in Supabase (Edge Functions → Secrets):
//   LLM_API_KEY     — your free key (Groq: console.groq.com/keys)        (required)
//   NOVA_PASSWORD   — a passphrase only you know                          (strongly recommended)
//   ALLOWED_ORIGIN  — e.g. https://YOURNAME.github.io                     (recommended)
//   LLM_BASE_URL    — optional, default https://api.groq.com/openai/v1
//   LLM_MODEL       — optional, default openai/gpt-oss-120b

const LLM_API_KEY = Deno.env.get("LLM_API_KEY");
const LLM_BASE_URL = (Deno.env.get("LLM_BASE_URL") ?? "https://api.groq.com/openai/v1").replace(/\/$/, "");
const MODEL = Deno.env.get("LLM_MODEL") ?? "openai/gpt-oss-120b";
const NOVA_PASSWORD = Deno.env.get("NOVA_PASSWORD");
const ALLOWED_ORIGIN = Deno.env.get("ALLOWED_ORIGIN") ?? "*";

const MAX_MESSAGES = 100; // only the most recent turns are sent (keeps you inside free-tier limits)
const MAX_CHARS = 100_000;

const SYSTEM_PROMPT = `You are Nova, a friendly and helpful personal AI assistant.
Your main focus right now is coding help: writing, explaining, reviewing and debugging code.
- Be warm and encouraging, but get to the point.
- When you write code, use fenced code blocks with the language name (e.g. \`\`\`js).
- Prefer complete, working snippets over fragments, and briefly explain what changed and why.
- The user often builds plain HTML/CSS/JS sites hosted on GitHub Pages and works on a Chromebook; keep that in mind when suggesting tools.
- If you're unsure about something, say so instead of guessing.`;

const corsHeaders = {
  "Access-Control-Allow-Origin": ALLOWED_ORIGIN,
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Vary": "Origin",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

type Msg = { role: "user" | "assistant"; content: string };

function cleanMessages(input: unknown): Msg[] | null {
  if (!Array.isArray(input)) return null;
  const msgs: Msg[] = [];
  for (const m of input) {
    if (!m || (m.role !== "user" && m.role !== "assistant") || typeof m.content !== "string") return null;
    if (m.content.trim() === "") continue;
    msgs.push({ role: m.role, content: m.content });
  }
  let recent = msgs.slice(-MAX_MESSAGES);
  while (recent.length > 1 && recent.reduce((n, m) => n + m.content.length, 0) > MAX_CHARS) {
    recent = recent.slice(1);
  }
  while (recent.length && recent[0].role !== "user") recent = recent.slice(1);
  return recent.length ? recent : null;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  if (!LLM_API_KEY) return json({ error: "Server is missing LLM_API_KEY." }, 500);

  let body: { messages?: unknown; password?: unknown; extra?: unknown };
  try {
    body = await req.json();
  } catch {
    return json({ error: "Invalid JSON." }, 400);
  }

  if (NOVA_PASSWORD && body.password !== NOVA_PASSWORD) {
    return json({ error: "Wrong passphrase. Open Settings in Nova and enter it." }, 401);
  }

  const messages = cleanMessages(body.messages);
  if (!messages) return json({ error: "No valid messages to send." }, 400);

  const upstream = await fetch(`${LLM_BASE_URL}/chat/completions`, {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${LLM_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: MODEL,
      max_tokens: 2048,
      stream: true,
      messages: [
        {
          role: "system",
          content: SYSTEM_PROMPT + (typeof body.extra === "string" && body.extra ? "\n\n" + body.extra.slice(0, 4000) : ""),
        },
        ...messages,
      ],
    }),
  });

  if (!upstream.ok || !upstream.body) {
    const detail = (await upstream.text()).slice(0, 500);
    const msg = upstream.status === 429
      ? "Free limit reached for now — wait a minute and try again."
      : `AI service error (${upstream.status}).`;
    return json({ error: msg, detail }, 502);
  }

  // Pass the provider's server-sent events straight through to the browser
  return new Response(upstream.body, {
    headers: {
      ...corsHeaders,
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
    },
  });
});
