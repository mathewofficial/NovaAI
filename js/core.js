/* Nova core: storage, settings, prompts, chat store, markdown + code tools */
window.Nova = window.Nova || {};
(() => {
  const N = window.Nova;
  const $ = (id) => document.getElementById(id);
  N.$ = $;

  // ---------- storage ----------
  N.load = (k, fallback) => { try { const v = JSON.parse(localStorage.getItem(k)); return v ?? fallback; } catch { return fallback; } };
  N.save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { N.toast("Couldn't save: your browser storage is full. Delete some chats."); return false; } };
  N.uid = () => Math.random().toString(36).slice(2, 9) + Date.now().toString(36);

  let toastTimer;
  N.toast = (msg, ms = 3500) => {
    const t = $("toast"); if (!t) return;
    t.textContent = msg; t.style.display = "block";
    clearTimeout(toastTimer); toastTimer = setTimeout(() => (t.style.display = "none"), ms);
  };

  // ---------- settings / theme ----------
  N.settings = N.load("nova.settings.v1", {});
  N.saveSettings = () => N.save("nova.settings.v1", N.settings);
  N.applyTheme = () => {
    const r = document.documentElement, s = N.settings;
    if (s.theme === "dark" || s.theme === "light") r.dataset.theme = s.theme; else delete r.dataset.theme;
    if (s.accent && s.accent !== "purple") r.dataset.accent = s.accent; else delete r.dataset.accent;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = getComputedStyle(r).getPropertyValue("--panel").trim() || "#0f1020";
  };

  // ---------- dialogs ----------
  document.addEventListener("click", (e) => {
    const b = e.target.closest("[data-close]");
    if (b) { const d = $(b.dataset.close); if (d) d.close("cancel"); }
  });
  N.wireDialogs = () => document.querySelectorAll("dialog").forEach((d) =>
    d.addEventListener("click", (e) => {
      if (e.target !== d) return; // only clicks that hit the dialog box itself
      const r = d.getBoundingClientRect();
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) d.close("cancel");
    })
  );

  // ---------- Teach Nova answers ----------
  const STORE_TEACH = "nova.teach.v1";
  N.TEACH_FIELDS = ["callMe", "projects", "tools", "level", "style", "tone", "device", "extra"];
  N.getTeach = () => N.load(STORE_TEACH, {});
  N.saveTeach = (t) => N.save(STORE_TEACH, t);
  N.clearTeach = () => { try { localStorage.removeItem(STORE_TEACH); } catch {} };

  // ---------- projects ----------
  N.projects = N.load("nova.projects.v1", []);
  N.saveProjects = () => N.save("nova.projects.v1", N.projects);
  N.activeProject = () => N.projects.find((p) => p.id === N.settings.projectId) || null;

  // ---------- modes and prompts ----------
  N.BASE_PROMPT = `You are Nova, a friendly and helpful personal AI assistant.
- Be warm and encouraging, but get to the point.
- When you write code, use fenced code blocks with the language name (for example \`\`\`js or \`\`\`html), and prefer complete, working snippets.
- If the user attaches files, their contents appear between <<<FILE name>>> and <<<END FILE>>> markers. Use them, and refer to files by name.
- If you're unsure about something, say so instead of guessing.`;

  N.MODES = {
    coding: {
      prompt: "Mode: Coding help. Write, explain, review and debug code. Briefly explain what changed and why. The user often builds plain HTML/CSS/JS sites hosted on GitHub Pages.",
      chips: ["Explain this JavaScript error for me", "Write a dark-mode toggle in plain JS", "Review my HTML for accessibility", "How do I deploy a site on GitHub Pages?"],
    },
    minecraft: {
      prompt: "Mode: Minecraft modding helper (Java Edition). Help with Fabric, Forge and NeoForge mods, data packs, resource packs, JSON models, blockstates, recipes, loot tables, mixins, registries and Gradle setup. State which Minecraft version and loader you assume, because APIs change between versions.",
      chips: ["How do I add a custom block in Fabric?", "Write a recipe JSON for a new item", "Explain blockstate JSON files", "How do I port a mod to a new Minecraft version?"],
    },
    simple: {
      prompt: "Mode: Explain simply. Use plain words, short sentences and everyday examples. Avoid jargon, and explain any technical word you must use.",
      chips: ["Explain how the internet works", "What is an API?", "What is the difference between Java and JavaScript?", "How does a password manager keep passwords safe?"],
    },
    writing: {
      prompt: "Mode: Writing helper. Help draft, rewrite, proofread and improve text. Keep the user's own voice. Offer a short version first, then ask if they want more.",
      chips: ["Help me write a short project description", "Make this text sound friendlier", "Fix the grammar in my text", "Write a README intro for my project"],
    },
    chat: {
      prompt: "Mode: Everyday chat. Answer any question helpfully and conversationally. Only write code when asked.",
      chips: ["Tell me something interesting", "Help me plan my day", "Give me ideas for a new project", "Quiz me on general knowledge"],
    },
  };
  N.mode = () => (N.MODES[N.settings.mode] ? N.settings.mode : "coding");

  N.buildExtra = () => {
    const t = N.getTeach(), L = [];
    L.push(N.MODES[N.mode()].prompt);
    if (t.callMe) L.push(`Call the user "${t.callMe}".`);
    if (t.projects) L.push(`What they are working on: ${t.projects}`);
    if (t.tools) L.push(`Languages and tools they use: ${t.tools}`);
    if (t.level) L.push(`Their coding level: ${t.level}. Match your explanations to it.`);
    if (t.style) L.push(`How they want answers: ${t.style}.`);
    if (t.tone) L.push(`Tone they like: ${t.tone}.`);
    if (t.device) L.push(`Their device: ${t.device}.`);
    if (t.extra) L.push(`Always remember: ${t.extra}`);
    let out = "About the user and how to help (follow this):\n- " + L.join("\n- ");
    const p = N.activeProject();
    if (p) out += `\n\nActive project: ${p.name}\nProject notes:\n${p.notes || "(none)"}`;
    return out;
  };
  N.buildSystemPrompt = () => `${N.BASE_PROMPT}\nToday's date is ${new Date().toDateString()}.\n\n${N.buildExtra()}`;

  // ---------- chat store (many chats) ----------
  const KEY = "nova.chats.v2";
  N.store = N.load(KEY, null);
  if (!N.store || !Array.isArray(N.store.chats)) {
    N.store = { current: null, chats: [] };
    const old = N.load("nova.chat.v1", []); // migrate the single chat from the old version
    if (Array.isArray(old) && old.length) {
      const first = (old.find((m) => m.role === "user") || {}).content || "Earlier chat";
      const c = { id: N.uid(), title: first.slice(0, 40), created: Date.now(), updated: Date.now(), messages: old };
      N.store.chats.push(c); N.store.current = c.id;
    }
  }
  N.persist = () => N.save(KEY, N.store);
  N.cur = () => N.store.chats.find((c) => c.id === N.store.current) || null;
  N.newChat = () => {
    const c = N.cur();
    if (c && !c.messages.length) return c; // reuse the empty chat
    const nc = { id: N.uid(), title: "New chat", created: Date.now(), updated: Date.now(), messages: [] };
    N.store.chats.unshift(nc); N.store.current = nc.id; N.persist(); return nc;
  };
  N.openChat = (id) => { if (N.store.chats.some((c) => c.id === id)) { N.store.current = id; N.persist(); } };
  N.deleteChat = (id) => {
    N.store.chats = N.store.chats.filter((c) => c.id !== id);
    if (N.store.current === id) N.store.current = N.store.chats[0] ? N.store.chats[0].id : null;
    if (!N.cur()) N.newChat(); else N.persist();
  };
  if (!N.cur()) N.newChat();

  // ---------- markdown ----------
  marked.setOptions({ gfm: true, breaks: false });
  DOMPurify.addHook("afterSanitizeAttributes", (n) => {
    if (n.tagName === "A") { n.setAttribute("target", "_blank"); n.setAttribute("rel", "noopener noreferrer"); }
  });

  const EXT = { html: "html", htm: "html", css: "css", js: "js", javascript: "js", mjs: "js", ts: "ts", typescript: "ts", json: "json", py: "py", python: "py",
    java: "java", kotlin: "kt", sh: "sh", bash: "sh", shell: "sh", sql: "sql", xml: "xml", yaml: "yml", yml: "yml", md: "md", markdown: "md", c: "c", cpp: "cpp",
    cs: "cs", go: "go", rust: "rs", php: "php", lua: "lua", gradle: "gradle", toml: "toml", properties: "properties", svg: "svg", text: "txt", txt: "txt" };

  function runnableKind(lang, code) {
    if (["html", "htm", "svg"].includes(lang)) return lang === "svg" ? "svg" : "html";
    if (["js", "javascript", "mjs"].includes(lang)) return "js";
    if (!lang && /^\s*(<!doctype html|<html)/i.test(code)) return "html";
    return null;
  }

  function download(name, text) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
    a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }

  N.previewHtml = (kind, code) => {
    if (kind === "html") return /<html|<!doctype/i.test(code) ? code : `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><body>${code}</body>`;
    if (kind === "svg") return `<!doctype html><body style="margin:0;display:grid;place-items:center;min-height:100vh;background:#fff">${code}</body>`;
    const safe = code.replace(/<\/script/gi, "<\\/script");
    return `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><body style="font:14px/1.4 monospace;background:#111;color:#eee;padding:10px"><pre id="o" style="white-space:pre-wrap;margin:0"></pre><script>
const o=document.getElementById("o");const w=(c,a)=>{o.textContent+=(c?c+": ":"")+a.map(x=>{try{return typeof x==="object"?JSON.stringify(x):String(x)}catch(e){return String(x)}}).join(" ")+"\\n"};
console.log=(...a)=>w("",a);console.info=console.log;console.warn=(...a)=>w("warn",a);console.error=(...a)=>w("error",a);
window.onerror=(m,s,l)=>{w("error",[m+" (line "+l+")"])};
(async()=>{\n${safe}\n})().catch(e=>w("error",[e&&e.message||String(e)]));
<\/script>`;
  };
  N.openPreview = (kind, code) => {
    $("prevFrame").srcdoc = N.previewHtml(kind, code);
    $("previewDlg").showModal();
  };

  function addCodeTools(root) {
    root.querySelectorAll("pre > code").forEach((code) => {
      const pre = code.parentElement;
      if (pre.querySelector(".code-tools")) return;
      const lang = ((code.className.match(/language-([\w+-]+)/) || [, ""])[1] || "").toLowerCase();
      try { hljs.highlightElement(code); } catch {}
      const text = code.textContent;
      const tools = document.createElement("div"); tools.className = "code-tools";
      const mk = (label, title, fn) => { const b = document.createElement("button"); b.type = "button"; b.textContent = label; b.title = title; b.onclick = () => fn(b); tools.appendChild(b); };
      const kind = runnableKind(lang, text);
      if (kind) mk("▶ Run", "Run this code", () => N.openPreview(kind, text));
      mk("⬇", "Save as a file", () => {
        const ext = kind === "html" ? "html" : EXT[lang] || "txt";
        download("nova-code." + ext, text);
      });
      mk("Copy", "Copy", async (b) => {
        try { await navigator.clipboard.writeText(text); b.textContent = "Copied!"; } catch { b.textContent = "Press Ctrl+C"; }
        setTimeout(() => (b.textContent = "Copy"), 1500);
      });
      pre.appendChild(tools);
    });
  }

  N.renderMarkdown = (el, text) => {
    el.innerHTML = DOMPurify.sanitize(marked.parse(text));
    addCodeTools(el);
  };

  $("prevFrame") && $("previewDlg").addEventListener("close", () => { $("prevFrame").srcdoc = ""; });
})();
