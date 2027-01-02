/* Nova chat: rendering, sending, streaming, thinking animation */
(() => {
  const N = window.Nova, $ = N.$;
  const scroller = $("scroller"), chatEl = $("chat"), input = $("input"), sendBtn = $("send");
  const THINK_MS = 2000, CHARS_PER_SEC = 50;   // Nova thinks 2 s, then writes at most 50 characters per second
  const HISTORY_BUDGET = 48000;                // max characters of earlier chat sent along with each message
  const MODELS = ["openai/gpt-oss-120b", "llama-3.3-70b-versatile", "openai/gpt-oss-20b", "llama-3.1-8b-instant"];
  const VISION_MODELS = ["qwen/qwen3.8-27b", "meta-models/muse-spark-open"];
  const RETRY_STATUS = [400, 403, 404, 413, 429];
  let busy = false, controller = null, stick = true;

  // ---------- scrolling: follow new text unless you scroll up ----------
  const atBottom = () => scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 80;
  function updateJump() { $("jump").style.display = (!stick && busy) ? "block" : "none"; }
  function scrollDown(force) {
    if (force) stick = true;
    if (stick) scroller.scrollTop = scroller.scrollHeight;
    updateJump();
  }
  N.scrollDown = scrollDown;
  let touchY = 0;
  scroller.addEventListener("touchstart", (e) => { touchY = e.touches[0].clientY; }, { passive: true });
  scroller.addEventListener("touchmove", (e) => {
    const y = e.touches[0].clientY;
    if (y > touchY + 4) { stick = false; updateJump(); }
    touchY = y;
  }, { passive: true });
  scroller.addEventListener("wheel", (e) => { if (e.deltaY < 0) { stick = false; updateJump(); } }, { passive: true });
  scroller.addEventListener("scroll", () => { if (atBottom()) { stick = true; updateJump(); } });
  $("jump").addEventListener("click", () => scrollDown(true));

  // ---------- rendering ----------
  function addBubble(role) {
    const wrap = document.createElement("div");
    wrap.className = "msg " + role;
    const av = document.createElement("div"); av.className = "avatar";
    if (role === "user") av.textContent = "You"; else { const im = document.createElement("img"); im.src = "IMG_1070.png"; im.alt = ""; av.appendChild(im); }
    const bubble = document.createElement("div"); bubble.className = "bubble";
    wrap.append(av, bubble); chatEl.appendChild(wrap);
    return { wrap, bubble };
  }
  function addMessage(m, imgs) {
    const { wrap, bubble } = addBubble(m.role);
    if (m.role === "user") {
      bubble.textContent = (m.shown !== undefined ? m.shown : m.content) || (m.files && m.files.length ? "(attached files)" : "");
      if (m.files && m.files.length) {
        const row = document.createElement("div"); row.className = "chips-row";
        m.files.forEach((f) => { const c = document.createElement("span"); c.className = "file-chip"; c.textContent = (f.kind === "repo" ? "🐙 " : f.kind === "image" ? "🖼 " : "📄 ") + f.name; row.appendChild(c); });
        bubble.appendChild(row);
      }
      (imgs || []).forEach((u) => { const im = document.createElement("img"); im.src = u; im.className = "thumb"; bubble.appendChild(im); });
    } else N.renderMarkdown(bubble, m.content);
    return { wrap, bubble };
  }
  function showWelcome() {
    const chips = N.MODES[N.mode()].chips.map((t) => `<button type="button" class="sug"></button>`).join("");
    chatEl.innerHTML = `<div class="welcome"><img class="logo" src="IMG_1070.png" alt=""><h2>Hi, I'm Nova!</h2>
      <p>Your friendly AI assistant. Ask me anything, or attach a file with 📎.</p>
      <div class="chips">${chips}<button type="button" id="teachNudge">✦ Teach Nova about you</button></div></div>`;
    chatEl.querySelectorAll(".sug").forEach((b, i) => {
      b.textContent = N.MODES[N.mode()].chips[i];
      b.addEventListener("click", () => { input.value = b.textContent; input.focus(); autoGrow(); });
    });
    $("teachNudge").addEventListener("click", () => N.openTeach && N.openTeach());
  }
  N.renderChat = () => {
    chatEl.innerHTML = "";
    const c = N.cur();
    if (!c || !c.messages.length) showWelcome(); else c.messages.forEach((m) => addMessage(m));
    scrollDown(true);
  };

  // ---------- building the request ----------
  const memoryCount = () => { const n = parseInt(N.settings.memory, 10); return n >= 2 && n <= 200 ? n : 30; };
  function buildRequestMessages(chat, images) {
    const msgs = chat.messages.slice(-memoryCount());
    let used = 0; const out = [];
    for (let i = msgs.length - 1; i >= 0; i--) {
      const m = msgs[i], latest = i === msgs.length - 1;
      let content = m.content;
      if (!latest && used + content.length > HISTORY_BUDGET) {
        if (m.role === "user" && m.files && m.files.length) {
          content = (m.shown || "") + `\n[Earlier attached: ${m.files.map((f) => f.name).join(", ")}. The contents are no longer included.]`;
          if (used + content.length > HISTORY_BUDGET) break;
        } else break;
      }
      used += content.length; out.unshift({ role: m.role, content });
    }
    while (out.length && out[0].role !== "user") out.shift();
    if (images && images.length && out.length) {
      const last = out[out.length - 1];
      last.content = [{ type: "text", text: last.content }].concat(images.map((u) => ({ type: "image_url", image_url: { url: u } })));
    }
    return out;
  }
  function userContent(text, atts) {
    let out = text || (atts.length ? "Please look at what I attached." : "");
    atts.filter((a) => a.kind !== "image").forEach((a) => {
      out += `\n\n<<<FILE ${a.name}>>>\n${a.text}\n<<<END FILE>>>`;
    });
    if (atts.some((a) => a.kind === "image")) out += `\n\n[The user attached ${atts.filter((a) => a.kind === "image").length} picture(s).]`;
    return out;
  }

  // ---------- running one reply ----------
  function setBusy(b) {
    busy = b;
    sendBtn.textContent = b ? "Stop" : "Send";
    updateJump();
    if (!b) controller = null;
  }

  async function runAssistant(chat, images, userWrap) {
    const { wrap, bubble } = addBubble("assistant");
    wrap.classList.add("thinking");
    bubble.innerHTML = '<span class="dots" aria-label="Nova is thinking"><i></i><i></i><i></i></span>';
    scrollDown(true); setBusy(true); N.speakReset();

    let reply = "", shown = 0, revealRaf = 0, ok = false;
    controller = new AbortController();
    const sig = controller.signal;
    const groqKey = (N.settings.groqKey || "").trim();
    const cfg = window.NOVA_CONFIG || {};
    const fnUrl = N.settings.functionUrl || cfg.functionUrl || "", anon = N.settings.anonKey || cfg.anonKey || "";
    try {
      const messages = buildRequestMessages(chat, images);
      let res;
      if (groqKey) {
        const models = (images && images.length ? VISION_MODELS : [N.settings.model].concat(MODELS)).filter((m, i, a) => m && a.indexOf(m) === i);
        const system = N.buildSystemPrompt();
        for (const m of models) {
          res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
            method: "POST", signal: sig,
            headers: { "Content-Type": "application/json", "Authorization": "Bearer " + groqKey },
            body: JSON.stringify({ model: m, max_tokens: 3000, stream: true, messages: [{ role: "system", content: system }].concat(messages) }),
          });
          if (res.ok || !RETRY_STATUS.includes(res.status)) break;
        }
      } else {
        if (images && images.length) throw new Error("Reading photos needs your Groq key (Settings).");
        res = await fetch(fnUrl, {
          method: "POST", signal: sig,
          headers: { "Content-Type": "application/json", "Authorization": "Bearer " + anon, "apikey": anon },
          body: JSON.stringify({ messages, password: N.settings.password || "", extra: N.buildExtra() }),
        });
      }
      if (!res.ok) {
        let msg = `Request failed (${res.status}).`;
        try { const j = await res.json(); msg = (typeof j.error === "string" ? j.error : j.error && j.error.message) || msg; } catch {}
        if (res.status === 429) msg = "Free limit reached for now. Wait a minute and try again.";
        if (res.status === 413) msg = "That was too much text for the free limit. Try a smaller file, or start a New chat.";
        if (res.status === 401 && groqKey) msg = "Groq rejected the key. Check it in Settings.";
        if (images && images.length && res.status !== 429 && res.status !== 401) msg = "Reading photos isn't available right now. " + msg;
        throw new Error(msg);
      }

      const reader = res.body.getReader(), decoder = new TextDecoder();
      let buf = "", streamDone = false, lastRender = 0, dirty = false, budget = 0, revealResolve;
      const t0 = performance.now();
      let lastT = t0 + THINK_MS;
      const revealDone = new Promise((r) => (revealResolve = r));
      const reveal = () => {
        if (sig.aborted) return revealResolve();
        const now = performance.now();
        if (now >= t0 + THINK_MS) {
          budget += (now - lastT) * CHARS_PER_SEC / 1000; lastT = now;
          const take = Math.min(Math.floor(budget), reply.length - shown);
          if (take > 0) { shown += take; budget -= take; dirty = true; }
          else if (shown >= reply.length) budget = 0;
          if (dirty && (now - lastRender > 60 || shown >= reply.length)) {
            wrap.classList.remove("thinking");
            const part = reply.slice(0, shown);
            N.renderMarkdown(bubble, part); N.speakFeed(part, false);
            lastRender = now; dirty = false; scrollDown();
          }
        }
        if (streamDone && shown >= reply.length) return revealResolve();
        revealRaf = requestAnimationFrame(reveal);
      };
      revealRaf = requestAnimationFrame(reveal);

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        const events = buf.split("\n\n"); buf = events.pop();
        for (const evt of events) {
          const line = evt.split("\n").find((l) => l.startsWith("data:"));
          if (!line) continue;
          let data; try { data = JSON.parse(line.slice(5)); } catch { continue; }
          if (data.error) throw new Error(data.error.message || "The AI service returned an error.");
          const piece = data.choices && data.choices[0] && data.choices[0].delta && data.choices[0].delta.content;
          if (piece) reply += piece;
        }
      }
      streamDone = true;
      await revealDone;
      if (sig.aborted) { const e = new Error("Aborted"); e.name = "AbortError"; throw e; }
      wrap.classList.remove("thinking");
      N.renderMarkdown(bubble, reply || "_(no reply)_");
      N.speakFeed(reply, true);
      chat.messages.push({ role: "assistant", content: reply, t: Date.now() });
      chat.updated = Date.now(); N.persist(); N.renderChatList && N.renderChatList();
      ok = true;
    } catch (err) {
      N.speakStop();
      if (err.name === "AbortError") {
        reply = reply.slice(0, shown); // keep only what you actually saw
        if (reply) { N.renderMarkdown(bubble, reply); chat.messages.push({ role: "assistant", content: reply, t: Date.now() }); chat.updated = Date.now(); N.persist(); ok = true; }
        else { wrap.remove(); }
      } else {
        bubble.innerHTML = "";
        if (reply) N.renderMarkdown(bubble, reply);
        const e = document.createElement("p"); e.className = "error"; e.textContent = "⚠ " + err.message; bubble.appendChild(e);
        if (/key/i.test(err.message) && !groqKey && !fnUrl) N.openSettings && N.openSettings();
        if (reply) { chat.messages.push({ role: "assistant", content: reply, t: Date.now() }); N.persist(); ok = true; }
      }
    } finally {
      cancelAnimationFrame(revealRaf);
      wrap.classList.remove("thinking");
      setBusy(false);
      scrollDown();
    }
    return ok;
  }

  // ---------- sending ----------
  async function send() {
    if (busy) return;
    const text = input.value.trim();
    const atts = N.attachments.slice();
    if (!text && !atts.length) return;
    const groqKey = (N.settings.groqKey || "").trim(), cfg = window.NOVA_CONFIG || {};
    if (!groqKey && !(N.settings.functionUrl || cfg.functionUrl)) {
      N.toast("Nova needs your free Groq key first. Paste it in Settings.", 5000);
      N.openSettings && N.openSettings();
      return;
    }
    N.voiceUnlock(); N.speakStop();
    const chat = N.cur() || N.newChat();
    const files = atts.map((a) => ({ name: a.name, kind: a.kind }));
    const msg = { role: "user", content: userContent(text, atts), shown: text, files, t: Date.now() };
    const images = atts.filter((a) => a.kind === "image").map((a) => a.dataUrl);
    if (!chat.messages.length) chat.title = (text || (atts[0] && atts[0].name) || "New chat").slice(0, 40);
    if (chatEl.querySelector(".welcome")) chatEl.innerHTML = "";
    chat.messages.push(msg); chat.updated = Date.now(); N.persist(); N.renderChatList && N.renderChatList();
    const { wrap: userWrap } = addMessage(msg, images);
    input.value = ""; autoGrow(); N.clearAttachments();
    const ok = await runAssistant(chat, images, userWrap);
    if (!ok) {
      // the reply failed: take the question back out of the chat and put it back in the box so nothing is lost
      const i = chat.messages.lastIndexOf(msg);
      if (i !== -1 && chat.messages[chat.messages.length - 1] === msg) { chat.messages.pop(); N.persist(); userWrap.remove(); input.value = text; autoGrow(); N.attachments = atts; N.renderAttachments(); if (!chat.messages.length) N.renderChat(); }
    }
  }
  N.send = send;
  N.abort = () => { if (controller) controller.abort(); N.speakStop(); };
  N.isBusy = () => busy;

  function autoGrow() { input.style.height = "auto"; input.style.height = Math.min(input.scrollHeight, 180) + "px"; }
  N.autoGrow = autoGrow;
  input.addEventListener("input", autoGrow);
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); $("composer").requestSubmit(); }
  });
  $("composer").addEventListener("submit", (e) => {
    e.preventDefault();
    if (busy) { N.abort(); return; }
    send();
  });
})();
