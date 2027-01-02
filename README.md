# ✦ Nova — your own free AI assistant

Nova runs on **GitHub Pages** and uses **Groq's free tier** for the AI. No server needed.

## What Nova can do

- **Chats:** many chats with a side menu (☰): search, rename, delete, export and import to move chats between devices.
- **Modes:** Coding, Minecraft, Explain simply, Writing, Chat.
- **Teach Nova:** answer a few questions (your name, what you work on, how you like answers) and Nova remembers them.
- **Projects:** give each project notes, pick one, and Nova uses them in every chat.
- **Attach things (📎):** upload HTML/CSS/JS/code/text files, add a photo or screenshot, or read files from a GitHub repo.
- **Code blocks:** ▶ Run (HTML and JavaScript run in a safe sandbox), ⬇ save as a file, Copy.
- **Voice:** 🎤 talk to Nova; 🔊 Nova speaks replies using **your recorded words** (`voice/words/`), falling back to your phone's voice for words you haven't recorded. Record words at `record.html`.
- **Install as an app:** ☰ → Install app.
- **Looks:** automatic / dark / light and 5 colours (Settings).

## Setup (2 minutes, works from a phone)

1. Get a free key at **console.groq.com/keys**.
2. Repo **Settings → Pages** → deploy from branch `main` / root.
3. Open your Nova site, tap **☰ → ⚙ Settings**, paste the Groq key, tap **Save**.

The key stays in that browser only (never in GitHub). Enter it once on each device.

## Good to know

- **Free limits:** Groq limits messages per minute and per day. If one model is full, Nova automatically tries another.
- **Attachments:** Nova reads about 30,000 characters of attached text per message (free-tier limit). Longer files are cut off, and Nova tells you.
- **Photos** need a Groq model that can see images; if none is available, Nova says so.
- **Reading private repos:** add a GitHub token in Settings → Advanced.
- **Privacy:** chats, notes and your key are stored only in your browser. Use Export to back them up.

## Optional: Supabase function instead of a key in the browser

`supabase/functions/nova-chat/index.ts` can keep the key on a server (better if you share Nova with other people).
Deploy it, add secrets `LLM_API_KEY`, `NOVA_PASSWORD`, `ALLOWED_ORIGIN`, then put the function URL and anon key in
Settings → Advanced. (Photos and repo reading of private repos still work only in the direct-key mode.)

## Files

| File | What it is |
|---|---|
| `index.html`, `css/app.css`, `js/*.js` | The app |
| `sw.js`, `manifest.webmanifest`, `icons/` | Install-as-app support |
| `record.html` | Record your voice, one word at a time |
| `voice/words/` | Your recorded words (`word.wav`) |
