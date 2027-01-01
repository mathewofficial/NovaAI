# ✦ Nova — your own free AI assistant

Nova is a friendly, helpful AI assistant (coding first) that runs on **GitHub Pages**. Everything here is free:

| Part | Where it lives | Cost |
|---|---|---|
| `index.html` (the chat page) | GitHub Pages | Free |
| `supabase/functions/nova-chat/index.ts` (keeps your key secret) | Supabase Edge Functions | Free tier |
| The AI itself | Groq (default) | Free tier, no credit card |

> **Why the Supabase part?** GitHub Pages files are public. A key placed in `index.html` could be copied by anyone.
> The function keeps it hidden on the server.

**Free-tier limits:** Groq limits how many messages you can send per minute and per day. If you hit it, Nova says
"Free limit reached" — wait a bit and try again. It's plenty for personal use.

## Easiest setup (no Supabase, works from a phone)

1. Get a free key at **console.groq.com/keys**.
2. Turn on GitHub Pages for the repo (**Settings → Pages → main / root**).
3. Open your Nova site, tap **⚙**, paste the Groq key, tap **Save**. Done.

The key is stored only in that browser (never in GitHub). You'd enter it once per device/browser.
Trade-off: the key lives on the device, so only do this on devices you own. The Supabase method below keeps the
key on a server instead and is better if you want to share Nova with other people.

---

## Advanced: Supabase method

## 1. Get a free AI key (1 min)

1. Go to **console.groq.com**, sign up, open **API Keys**, and create a key.
2. Keep it somewhere safe (e.g. your Vaultly).

## 2. Create the Supabase function (all in the browser — works on a Chromebook)

1. Supabase dashboard → **Edge Functions** → **Deploy a new function** → **Via Editor**.
2. Name it **`nova-chat`**. Delete the sample code and paste in everything from `supabase/functions/nova-chat/index.ts`. Click **Deploy**.
3. Go to **Edge Functions → Secrets** and add:

   | Name | Value |
   |---|---|
   | `LLM_API_KEY` | your Groq key |
   | `NOVA_PASSWORD` | a passphrase only you know (stops strangers using your free quota) |
   | `ALLOWED_ORIGIN` | `https://YOUR-GITHUB-USERNAME.github.io` (no trailing slash) |

4. Copy two things:
   - **Function URL** — on the function's page, like `https://abcd1234.supabase.co/functions/v1/nova-chat`
   - **anon / publishable key** — **Project Settings → API Keys** (safe to be public)

## 3. Put Nova on GitHub Pages

1. Create a new repo, e.g. **`nova`**.
2. In `index.html`, find `NOVA_CONFIG` near the top and paste in the Function URL and anon key.
3. Upload `index.html` to the repo.
4. Repo **Settings → Pages** → *Deploy from a branch* → `main` / `root` → Save.
5. Open `https://YOUR-GITHUB-USERNAME.github.io/nova/`, click **⚙**, enter your passphrase, and say hi!

---

## Changing Nova

- **Personality / focus:** edit `SYSTEM_PROMPT` in the function and redeploy.
- **Different model:** add a secret `LLM_MODEL`. Groq's current list is at console.groq.com/docs/models.
- **Different free provider:** set `LLM_BASE_URL` and `LLM_MODEL` (any OpenAI-compatible service works), e.g.
  - OpenRouter (has free models): `https://openrouter.ai/api/v1`
  - Google Gemini: `https://generativelanguage.googleapis.com/v1beta/openai`

## Troubleshooting

| You see | Fix |
|---|---|
| "Nova isn't connected yet" | Fill in `NOVA_CONFIG` in `index.html`. |
| "Wrong passphrase" | ⚙ → enter the exact `NOVA_PASSWORD`. |
| `Failed to fetch` / CORS error | `ALLOWED_ORIGIN` must exactly match your Pages address (no path, no trailing slash). |
| 401 "Invalid JWT" | Wrong anon key in `NOVA_CONFIG`. |
| "AI service error (401)" | `LLM_API_KEY` is wrong. |
| "AI service error (404)" or mentions the model | The model name changed — set `LLM_MODEL` to one from your provider's list. |
| "Free limit reached" | Wait a minute and try again. |

Chats are stored only in your browser (localStorage). "New chat" clears the current one.
