/* Nova tools: attachments (files, photos, GitHub repos) and project notes */
(() => {
  const N = window.Nova, $ = N.$;
  const MAX_FILE_CHARS = 20000;   // one uploaded file
  const MAX_TOTAL_CHARS = 30000;  // everything attached to one message (keeps you inside the free limit)
  const MAX_IMAGES = 3;

  N.attachments = [];

  const usedChars = () => N.attachments.reduce((n, a) => n + (a.text ? a.text.length : 0), 0);
  const fmt = (n) => Number(n).toLocaleString();

  // ---------- attachment chips above the message box ----------
  N.renderAttachments = () => {
    const box = $("attachments");
    box.innerHTML = "";
    N.attachments.forEach((a) => {
      const c = document.createElement("div"); c.className = "file-chip";
      if (a.kind === "image") {
        const im = document.createElement("img"); im.src = a.dataUrl; im.style.cssText = "width:22px;height:22px;border-radius:4px;object-fit:cover";
        c.appendChild(im);
      } else c.appendChild(document.createTextNode(a.kind === "repo" ? "🐙" : "📄"));
      const s = document.createElement("span"); s.textContent = a.name; c.appendChild(s);
      const x = document.createElement("button"); x.type = "button"; x.textContent = "✕"; x.setAttribute("aria-label", "Remove " + a.name);
      x.onclick = () => { N.attachments = N.attachments.filter((z) => z.id !== a.id); N.renderAttachments(); };
      c.appendChild(x); box.appendChild(c);
    });
  };
  N.clearAttachments = () => { N.attachments = []; N.renderAttachments(); };

  function addText(name, text, kind, budgetOverride) {
    const room = MAX_TOTAL_CHARS - usedChars();
    const limit = Math.min(budgetOverride || MAX_FILE_CHARS, room);
    if (limit < 300) { N.toast("That's already a lot attached. Remove something first."); return false; }
    if (text.length > limit) {
      text = text.slice(0, limit) + "\n…[cut off because it was too long]";
      N.toast(`"${name}" is long, so Nova will only read the first ${fmt(limit)} characters.`, 5500);
    }
    N.attachments.push({ id: N.uid(), kind, name, text, chars: text.length });
    N.renderAttachments();
    return true;
  }

  // ---------- upload text files (html, css, js, code, notes…) ----------
  N.addTextFiles = async (files) => {
    for (const f of files) {
      if (f.size > 3_000_000) { N.toast(`"${f.name}" is too big to read (over 3 MB).`); continue; }
      let text;
      try { text = await f.text(); } catch { N.toast(`Couldn't read "${f.name}".`); continue; }
      if (text.includes("\u0000")) { N.toast(`"${f.name}" isn't a text file, so Nova can't read it.`); continue; }
      addText(f.name, text, "file");
    }
  };

  // ---------- photos / screenshots (needs a model that can see pictures) ----------
  async function toDataUrl(file) {
    const url = URL.createObjectURL(file);
    try {
      const img = new Image(); img.src = url; await img.decode();
      const s = Math.min(1, 1024 / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement("canvas");
      c.width = Math.max(1, Math.round(img.naturalWidth * s)); c.height = Math.max(1, Math.round(img.naturalHeight * s));
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      return c.toDataURL("image/jpeg", 0.82);
    } finally { URL.revokeObjectURL(url); }
  }
  N.addImages = async (files) => {
    for (const f of files) {
      if (N.attachments.filter((a) => a.kind === "image").length >= MAX_IMAGES) { N.toast(`Nova can look at up to ${MAX_IMAGES} pictures at once.`); break; }
      try {
        const dataUrl = await toDataUrl(f);
        N.attachments.push({ id: N.uid(), kind: "image", name: f.name || "photo", dataUrl });
        N.renderAttachments();
      } catch { N.toast(`Couldn't open the picture "${f.name}".`); }
    }
  };

  // ---------- GitHub repo reader ----------
  const TEXT_EXT = /\.(html?|css|js|mjs|cjs|ts|tsx|jsx|json|md|txt|xml|svg|ya?ml|toml|py|java|kt|kts|c|cpp|h|hpp|cs|go|rs|php|rb|sh|sql|lua|gradle|properties|cfg|ini|mcmeta|lang|csv)$/i;
  const SKIP = /(^|\/)(node_modules|\.git|dist|build|out|\.gradle|vendor|__pycache__|\.idea)\/|(^|\/)(package-lock\.json|yarn\.lock|pnpm-lock\.yaml)$|\.min\.(js|css)$/i;
  let repoCtx = null; // {owner, repo, branch, files:[{path,size}]}

  function parseRepo(s) {
    s = (s || "").trim().replace(/\.git$/, "");
    let m = s.match(/github\.com\/([^/\s]+)\/([^/\s#?]+)(?:\/tree\/([^/\s#?]+))?/i);
    if (m) return { owner: m[1], repo: m[2].replace(/\.git$/, ""), branch: m[3] || "" };
    m = s.match(/^([\w.-]+)\/([\w.-]+)$/);
    return m ? { owner: m[1], repo: m[2], branch: "" } : null;
  }
  async function gh(path) {
    const h = { Accept: "application/vnd.github+json" };
    if (N.settings.ghToken) h.Authorization = "Bearer " + N.settings.ghToken;
    const r = await fetch("https://api.github.com" + path, { headers: h });
    if (r.status === 404) throw new Error("I can't find that repo. If it's private, add a GitHub token in Settings → Advanced.");
    if (r.status === 403 || r.status === 429) throw new Error("GitHub says too many requests for now. Try again in a few minutes, or add a GitHub token in Settings → Advanced.");
    if (!r.ok) throw new Error("GitHub error " + r.status + ".");
    return r.json();
  }
  const repoState = (t, c) => { const s = $("repoState"); s.textContent = t; s.className = "state " + (c || ""); };

  async function loadRepo() {
    const p = parseRepo($("repoInput").value);
    if (!p) return repoState("Type it like owner/name, for example mathewofficial/NovaAI.", "err");
    $("repoLoad").disabled = true; $("repoAttach").disabled = true; $("repoList").hidden = true;
    repoState("Loading…");
    try {
      const info = await gh(`/repos/${p.owner}/${p.repo}`);
      const branch = p.branch || info.default_branch;
      const tree = await gh(`/repos/${p.owner}/${p.repo}/git/trees/${encodeURIComponent(branch)}?recursive=1`);
      const files = (tree.tree || []).filter((t) => t.type === "blob" && TEXT_EXT.test(t.path) && !SKIP.test(t.path) && t.size <= 60000)
        .map((t) => ({ path: t.path, size: t.size }));
      files.sort((a, b) => {
        const ra = /^readme/i.test(a.path) ? 0 : 1, rb = /^readme/i.test(b.path) ? 0 : 1;
        if (ra !== rb) return ra - rb;
        const da = a.path.split("/").length, db = b.path.split("/").length;
        return da - db || a.path.localeCompare(b.path);
      });
      if (!files.length) { repoState("I found no readable code or text files in that repo.", "err"); return; }
      repoCtx = { owner: p.owner, repo: info.name, branch, files };
      let acc = 0;
      const list = $("repoList"); list.innerHTML = "";
      files.forEach((f, i) => {
        const pre = acc + f.size <= MAX_TOTAL_CHARS - usedChars();
        if (pre) acc += f.size;
        const l = document.createElement("label");
        const cb = document.createElement("input"); cb.type = "checkbox"; cb.dataset.i = i; cb.checked = pre;
        const n = document.createElement("span"); n.textContent = f.path; n.style.overflowWrap = "anywhere";
        const sz = document.createElement("small"); sz.textContent = f.size > 1000 ? (f.size / 1000).toFixed(1) + " KB" : f.size + " B";
        l.append(cb, n, sz); list.appendChild(l);
      });
      list.hidden = false; $("repoAttach").disabled = false;
      repoState(`${files.length} files in ${info.full_name} (${branch}). Nova can read about ${fmt(MAX_TOTAL_CHARS - usedChars())} characters at once, so some are pre-selected.`, "ok");
    } catch (e) {
      repoState(e.message || "Couldn't load that repo.", "err");
    } finally { $("repoLoad").disabled = false; }
  }

  async function fetchRepoFile(f) {
    const { owner, repo, branch } = repoCtx;
    if (N.settings.ghToken) {
      const r = await fetch(`https://api.github.com/repos/${owner}/${repo}/contents/${f.path.split("/").map(encodeURIComponent).join("/")}?ref=${encodeURIComponent(branch)}`,
        { headers: { Accept: "application/vnd.github.raw", Authorization: "Bearer " + N.settings.ghToken } });
      if (!r.ok) throw new Error("Couldn't read " + f.path);
      return r.text();
    }
    const r = await fetch(`https://raw.githubusercontent.com/${owner}/${repo}/${encodeURIComponent(branch)}/${f.path.split("/").map(encodeURIComponent).join("/")}`);
    if (!r.ok) throw new Error("Couldn't read " + f.path);
    return r.text();
  }

  async function attachRepo() {
    const picked = [...$("repoList").querySelectorAll("input:checked")].map((cb) => repoCtx.files[+cb.dataset.i]);
    if (!picked.length) return repoState("Tick at least one file.", "err");
    $("repoAttach").disabled = true;
    let budget = MAX_TOTAL_CHARS - usedChars(), out = "", n = 0, cut = false;
    try {
      for (const f of picked) {
        if (budget < 300) { cut = true; break; }
        repoState(`Reading ${f.path}…`);
        let t = await fetchRepoFile(f);
        if (t.includes("\u0000")) continue;
        let block = `--- ${f.path} ---\n${t}\n\n`;
        if (block.length > budget) { block = block.slice(0, budget) + "\n…[cut off]\n"; cut = true; }
        out += block; budget -= block.length; n++;
      }
      if (!n) return repoState("Nothing could be read.", "err");
      N.attachments.push({ id: N.uid(), kind: "repo", name: `${repoCtx.owner}/${repoCtx.repo} (${n} file${n > 1 ? "s" : ""})`, text: out, chars: out.length });
      N.renderAttachments();
      $("repoDlg").close("done");
      if (cut) N.toast("Some files were too long, so Nova only gets the first part of them.", 5000);
    } catch (e) {
      repoState(e.message, "err");
    } finally { $("repoAttach").disabled = false; }
  }
  N.openRepoDialog = () => { $("repoList").hidden = true; $("repoAttach").disabled = true; repoState(""); $("repoDlg").showModal(); };
  $("repoLoad").addEventListener("click", loadRepo);
  $("repoInput").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); loadRepo(); } });
  $("repoAttach").addEventListener("click", attachRepo);

  // ---------- project notes ----------
  let editingId = null;
  N.refreshProjectSelect = () => {
    const sel = $("projectSel"); sel.innerHTML = "";
    const none = document.createElement("option"); none.value = ""; none.textContent = "No project"; sel.appendChild(none);
    N.projects.forEach((p) => { const o = document.createElement("option"); o.value = p.id; o.textContent = p.name; sel.appendChild(o); });
    sel.value = N.activeProject() ? N.settings.projectId : "";
  };
  function renderProjects() {
    const box = $("projList"); box.innerHTML = "";
    if (!N.projects.length) { box.innerHTML = '<div class="empty">No projects yet. Add your first one below.</div>'; }
    N.projects.forEach((p) => {
      const r = document.createElement("div"); r.className = "proj-item";
      const n = document.createElement("div"); n.className = "n"; n.textContent = (N.settings.projectId === p.id ? "● " : "") + p.name;
      const edit = document.createElement("button"); edit.type = "button"; edit.textContent = "Edit";
      edit.onclick = () => { editingId = p.id; $("pName").value = p.name; $("pNotes").value = p.notes || ""; };
      const use = document.createElement("button"); use.type = "button"; use.textContent = N.settings.projectId === p.id ? "Stop using" : "Use";
      use.onclick = () => { N.settings.projectId = N.settings.projectId === p.id ? "" : p.id; N.saveSettings(); N.refreshProjectSelect(); renderProjects(); N.updateHint && N.updateHint(); };
      r.append(n, edit, use); box.appendChild(r);
    });
  }
  N.openProjects = () => { editingId = null; $("pName").value = ""; $("pNotes").value = ""; renderProjects(); $("projectsDlg").showModal(); };
  $("pNew").addEventListener("click", () => { editingId = null; $("pName").value = ""; $("pNotes").value = ""; $("pName").focus(); });
  $("pSave").addEventListener("click", () => {
    const name = $("pName").value.trim(), notes = $("pNotes").value.trim();
    if (!name) return N.toast("Give the project a name first.");
    if (editingId) { const p = N.projects.find((x) => x.id === editingId); if (p) { p.name = name; p.notes = notes; } }
    else { const p = { id: N.uid(), name, notes }; N.projects.push(p); editingId = p.id; if (!N.settings.projectId) { N.settings.projectId = p.id; N.saveSettings(); } }
    N.saveProjects(); N.refreshProjectSelect(); renderProjects(); N.updateHint && N.updateHint(); N.toast("Saved ✓");
  });
  $("pDelete").addEventListener("click", () => {
    if (!editingId) return N.toast("Tap Edit on a project first.");
    if (!confirm("Delete this project?")) return;
    N.projects = N.projects.filter((p) => p.id !== editingId);
    if (N.settings.projectId === editingId) { N.settings.projectId = ""; N.saveSettings(); }
    editingId = null; $("pName").value = ""; $("pNotes").value = "";
    N.saveProjects(); N.refreshProjectSelect(); renderProjects(); N.updateHint && N.updateHint();
  });
})();
