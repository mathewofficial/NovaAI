/* Nova app: menu, dialogs, buttons, install, startup */
(() => {
  const N = window.Nova, $ = N.$;
  const input = $("input");

  N.wireDialogs();
  N.applyTheme();

  // ---------- small helpers ----------
  N.updateHint = () => {
    const p = N.activeProject();
    $("hint").textContent = "Enter to send · Shift+Enter for a new line" + (p ? " · Project: " + p.name : "");
  };
  const openDrawer = () => { $("drawer").classList.add("open"); $("scrim").classList.add("open"); N.renderChatList(); };
  const closeDrawer = () => { $("drawer").classList.remove("open"); $("scrim").classList.remove("open"); };

  // ---------- chat list in the side menu ----------
  const when = (t) => { const d = new Date(t || Date.now()); return d.toLocaleDateString(undefined, { month: "short", day: "numeric" }) + " " + d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" }); };
  N.renderChatList = () => {
    const box = $("chatList"), q = $("chatSearch").value.trim().toLowerCase();
    box.innerHTML = "";
    const cur = N.store.current;
    const chats = N.store.chats.slice().sort((a, b) => b.updated - a.updated)
      .filter((c) => c.messages.length || c.id === cur)
      .filter((c) => !q || c.title.toLowerCase().includes(q) || c.messages.some((m) => ((m.shown !== undefined ? m.shown : m.content) || "").toLowerCase().includes(q)));
    if (!chats.length) { box.innerHTML = '<div class="empty">No chats found.</div>'; return; }
    chats.forEach((c) => {
      const row = document.createElement("div"); row.className = "chat-row" + (c.id === cur ? " cur" : "");
      const t = document.createElement("button"); t.className = "t"; t.type = "button";
      t.textContent = c.title || "New chat";
      const sm = document.createElement("small"); sm.textContent = when(c.updated); t.appendChild(sm);
      t.onclick = () => { if (N.isBusy()) N.abort(); N.openChat(c.id); N.renderChat(); N.renderChatList(); closeDrawer(); };
      const ren = document.createElement("button"); ren.className = "mini"; ren.type = "button"; ren.textContent = "✎"; ren.setAttribute("aria-label", "Rename");
      ren.onclick = () => { const v = prompt("Rename chat", c.title); if (v && v.trim()) { c.title = v.trim().slice(0, 60); N.persist(); N.renderChatList(); } };
      const del = document.createElement("button"); del.className = "mini"; del.type = "button"; del.textContent = "🗑"; del.setAttribute("aria-label", "Delete");
      del.onclick = () => {
        if (!confirm("Delete this chat?")) return;
        if (N.isBusy() && c.id === N.store.current) N.abort();
        N.deleteChat(c.id); N.renderChat(); N.renderChatList();
      };
      row.append(t, ren, del); box.appendChild(row);
    });
  };
  $("chatSearch").addEventListener("input", N.renderChatList);

  function newChat() {
    if (N.isBusy()) N.abort();
    N.newChat(); N.renderChat(); N.renderChatList(); closeDrawer(); input.focus();
  }
  $("newChat").addEventListener("click", newChat);
  $("dNew").addEventListener("click", newChat);
  $("menuBtn").addEventListener("click", openDrawer);
  $("dClose").addEventListener("click", closeDrawer);
  $("scrim").addEventListener("click", closeDrawer);

  // ---------- mode, project, voice toggle ----------
  $("mode").value = N.mode();
  $("mode").addEventListener("change", () => {
    N.settings.mode = $("mode").value; N.saveSettings();
    const c = N.cur(); if (c && !c.messages.length) N.renderChat();
    N.toast("Mode: " + $("mode").selectedOptions[0].textContent.trim());
  });
  N.refreshProjectSelect();
  $("projectSel").addEventListener("change", () => { N.settings.projectId = $("projectSel").value; N.saveSettings(); N.updateHint(); });

  function showSpeak() {
    const b = $("speakBtn"), on = !!N.settings.voiceOn;
    b.textContent = on ? "🔊" : "🔇"; b.classList.toggle("on", on);
    b.title = on ? "Nova speaks replies (tap to turn off)" : "Tap to let Nova speak replies";
  }
  $("speakBtn").addEventListener("click", () => {
    N.settings.voiceOn = !N.settings.voiceOn; N.saveSettings(); showSpeak();
    if (N.settings.voiceOn) { N.voiceUnlock(); N.speakNow("Hi."); N.toast("Nova will speak its replies. Words you recorded use your voice."); }
    else N.speakStop();
  });
  showSpeak();
  if (!N.micSupported) $("mic").style.display = "none";
  $("mic").addEventListener("click", () => N.toggleMic());

  // ---------- attach menu, file pickers, drag/drop, paste ----------
  const menu = $("attachMenu");
  $("attachBtn").addEventListener("click", (e) => { e.stopPropagation(); menu.classList.toggle("open"); });
  document.addEventListener("click", (e) => { if (!menu.contains(e.target)) menu.classList.remove("open"); });
  $("pickFile").addEventListener("click", () => { menu.classList.remove("open"); $("fileInput").click(); });
  $("pickImage").addEventListener("click", () => { menu.classList.remove("open"); $("imageInput").click(); });
  $("pickRepo").addEventListener("click", () => { menu.classList.remove("open"); N.openRepoDialog(); });
  $("fileInput").addEventListener("change", async (e) => { await N.addTextFiles([...e.target.files]); e.target.value = ""; });
  $("imageInput").addEventListener("change", async (e) => { await N.addImages([...e.target.files]); e.target.value = ""; });
  async function handleFiles(files) {
    const imgs = files.filter((f) => f.type.startsWith("image/")), rest = files.filter((f) => !f.type.startsWith("image/"));
    if (imgs.length) await N.addImages(imgs);
    if (rest.length) await N.addTextFiles(rest);
  }
  document.addEventListener("dragover", (e) => { if (e.dataTransfer && [...e.dataTransfer.types].includes("Files")) e.preventDefault(); });
  document.addEventListener("drop", (e) => { if (e.dataTransfer && e.dataTransfer.files.length) { e.preventDefault(); handleFiles([...e.dataTransfer.files]); } });
  input.addEventListener("paste", (e) => { const fs = e.clipboardData && [...e.clipboardData.files]; if (fs && fs.length) { e.preventDefault(); handleFiles(fs); } });

  // ---------- Settings dialog ----------
  N.openSettings = () => {
    const s = N.settings;
    $("groq").value = s.groqKey || ""; $("mem").value = s.memory || "";
    $("theme").value = s.theme || "auto"; $("accent").value = s.accent || "purple";
    $("voiceLang").value = s.voiceLang || ""; $("autoSend").checked = s.autoSend !== false;
    $("model").value = s.model || ""; $("ghToken").value = s.ghToken || "";
    $("fnUrl").value = s.functionUrl || ""; $("anon").value = s.anonKey || ""; $("pw").value = s.password || "";
    closeDrawer(); $("settings").showModal();
  };
  $("settings").addEventListener("close", () => {
    if ($("settings").returnValue !== "save") return;
    Object.assign(N.settings, {
      groqKey: $("groq").value.trim(), memory: $("mem").value.trim(), theme: $("theme").value, accent: $("accent").value,
      voiceLang: $("voiceLang").value.trim(), autoSend: $("autoSend").checked, model: $("model").value.trim(), ghToken: $("ghToken").value.trim(),
      functionUrl: $("fnUrl").value.trim(), anonKey: $("anon").value.trim(), password: $("pw").value,
    });
    N.saveSettings(); N.applyTheme(); N.toast("Settings saved ✓");
  });
  $("dSettings").addEventListener("click", N.openSettings);

  // ---------- Teach Nova dialog ----------
  N.openTeach = () => {
    const t = N.getTeach();
    N.TEACH_FIELDS.forEach((f) => { $("t_" + f).value = t[f] || ""; });
    closeDrawer(); $("teach").showModal();
  };
  $("teachClear").addEventListener("click", () => { N.clearTeach(); N.TEACH_FIELDS.forEach((f) => { $("t_" + f).value = ""; }); });
  $("teach").addEventListener("close", () => {
    if ($("teach").returnValue !== "save") return;
    const t = {}; N.TEACH_FIELDS.forEach((f) => { t[f] = $("t_" + f).value.trim(); });
    N.saveTeach(t); N.toast("Nova will remember that ✓");
  });
  $("dTeach").addEventListener("click", N.openTeach);
  $("dProjects").addEventListener("click", () => { closeDrawer(); N.openProjects(); });

  // ---------- export / import chats (move them between devices) ----------
  $("dExport").addEventListener("click", () => {
    const data = { nova: 1, exported: new Date().toISOString(), chats: N.store.chats.filter((c) => c.messages.length), projects: N.projects, teach: N.getTeach() };
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: "application/json" }));
    a.download = "nova-chats-" + new Date().toISOString().slice(0, 10) + ".json";
    document.body.appendChild(a); a.click(); a.remove();
    N.toast("Saved. Import this file on another device to copy your chats there.", 5000);
  });
  $("dImport").addEventListener("click", () => $("importInput").click());
  $("importInput").addEventListener("change", async (e) => {
    const f = e.target.files[0]; e.target.value = ""; if (!f) return;
    try {
      const d = JSON.parse(await f.text());
      if (!d || d.nova !== 1) throw new Error("bad file");
      const have = new Set(N.store.chats.map((c) => c.id)); let n = 0;
      (d.chats || []).forEach((c) => { if (c && c.id && Array.isArray(c.messages) && !have.has(c.id)) { N.store.chats.push(c); n++; } });
      const haveP = new Set(N.projects.map((p) => p.id));
      (d.projects || []).forEach((p) => { if (p && p.id && !haveP.has(p.id)) N.projects.push(p); });
      if (d.teach && !Object.values(N.getTeach()).some(Boolean)) N.saveTeach(d.teach);
      N.persist(); N.saveProjects(); N.refreshProjectSelect(); N.renderChatList();
      N.toast(n ? `Imported ${n} chat${n > 1 ? "s" : ""} ✓` : "Nothing new to import.");
    } catch { N.toast("That doesn't look like a Nova export file."); }
  });

  // ---------- install as an app ----------
  let deferredPrompt = null;
  window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); deferredPrompt = e; });
  $("dInstall").addEventListener("click", () => {
    closeDrawer();
    const standalone = window.matchMedia("(display-mode: standalone)").matches || navigator.standalone;
    const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
    $("installText").textContent = standalone ? "Nova is already installed and running as an app 🎉"
      : ios ? "On iPhone or iPad: tap the Share button (the square with an arrow) in Safari, scroll down, and tap “Add to Home Screen”."
      : "On Chromebook or Android: open the browser menu (⋮) and choose “Install Nova” or “Add to Home screen”. Nova then gets its own icon and opens full screen.";
    $("installNow").hidden = !deferredPrompt;
    $("installDlg").showModal();
  });
  $("installNow").addEventListener("click", async () => {
    if (!deferredPrompt) return;
    deferredPrompt.prompt(); await deferredPrompt.userChoice; deferredPrompt = null; $("installDlg").close("done");
  });
  if ("serviceWorker" in navigator && /^https?:$/.test(location.protocol)) {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  }

  // ---------- start ----------
  N.updateHint();
  N.renderChat();
  N.renderChatList();
  if (!window.matchMedia('(pointer: coarse)').matches) input.focus({ preventScroll: true }); // don't pop the keyboard up on phones
})();
