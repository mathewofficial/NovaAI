/* Nova voice: talk to Nova (speech recognition) and Nova talks back in your recorded words */
(() => {
  const N = window.Nova, $ = N.$;

  // ---------------- Nova speaks ----------------
  let ctx = null, gen = 0, q = [], pumping = false, spokenLen = 0, currentSrc = null;
  const cache = new Map(); // word -> Promise<AudioBuffer|null>
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const getCtx = () => { if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)(); return ctx; };

  // Call from a tap (browsers only allow sound after the user touches the page)
  N.voiceUnlock = () => {
    try { const c = getCtx(); if (c.state === "suspended") c.resume(); } catch {}
    try { if (window.speechSynthesis) speechSynthesis.speak(new SpeechSynthesisUtterance("")); } catch {}
  };

  function loadWord(w) {
    if (cache.has(w)) return cache.get(w);
    const p = (async () => {
      try {
        const r = await fetch("voice/words/" + encodeURIComponent(w) + ".wav");
        if (!r.ok) return null;
        const ab = await r.arrayBuffer();
        return await new Promise((res, rej) => getCtx().decodeAudioData(ab, res, rej));
      } catch { return null; }
    })();
    cache.set(w, p);
    return p;
  }

  const ONES = ["zero","one","two","three","four","five","six","seven","eight","nine","ten","eleven","twelve","thirteen","fourteen","fifteen","sixteen","seventeen","eighteen","nineteen"];
  const TENS = ["","","twenty","thirty","forty","fifty","sixty","seventy","eighty","ninety"];
  function numWords(n) {
    if (n < 20) return [ONES[n]];
    if (n < 100) return [TENS[Math.floor(n / 10)]].concat(n % 10 ? [ONES[n % 10]] : []);
    if (n < 1000) return [ONES[Math.floor(n / 100)], "hundred"].concat(n % 100 ? numWords(n % 100) : []);
    if (n < 1000000) return numWords(Math.floor(n / 1000)).concat(["thousand"], n % 1000 ? numWords(n % 1000) : []);
    return String(n).split("").map((d) => ONES[+d]);
  }

  function cleanForSpeech(md) {
    let t = md.replace(/```[\s\S]*?(```|$)/g, " ");            // code blocks (finished or still being written)
    t = t.replace(/`[^`]*`/g, " ");                               // inline code
    t = t.replace(/!\[[^\]]*\]\([^)]*\)/g, " ").replace(/\[([^\]]+)\]\([^)]*\)/g, "$1");
    t = t.replace(/https?:\/\/\S+/g, " ");
    t = t.replace(/^\s*[-+*]\s+/gm, "").replace(/^\s*\d+[.)]\s+/gm, "");
    t = t.replace(/[*_#>~|=]+/g, " ");
    t = t.replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/gu, " ");
    return t;
  }

  function tokenize(sentence) {
    const out = [];
    (sentence.match(/[A-Za-z0-9']+|[,.!?;:]+/g) || []).forEach((tok) => {
      if (/^[,.!?;:]+$/.test(tok)) { out.push({ pause: /[.!?]/.test(tok) ? 330 : /[;:]/.test(tok) ? 220 : 150 }); return; }
      if (/^\d+$/.test(tok)) { numWords(parseInt(tok, 10)).forEach((w) => out.push({ w, raw: w })); return; }
      const low = tok.toLowerCase().replace(/^'+|'+$/g, "");
      if (low) out.push({ w: low, alt: low.replace(/'/g, ""), raw: tok });
    });
    return out;
  }

  function playBuffer(buf, myGen) {
    return new Promise((resolve) => {
      if (myGen !== gen) return resolve();
      const src = getCtx().createBufferSource();
      src.buffer = buf; src.connect(getCtx().destination);
      currentSrc = src; src.onended = () => { if (currentSrc === src) currentSrc = null; resolve(); };
      src.start();
    });
  }
  function phoneSpeak(text, myGen) {
    return new Promise((resolve) => {
      if (myGen !== gen || !window.speechSynthesis || !text.trim()) return resolve();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = N.settings.voiceLang || "en-US";
      u.onend = u.onerror = () => resolve();
      speechSynthesis.speak(u);
    });
  }

  async function playSentence(tokens, myGen) {
    const bufs = await Promise.all(tokens.map((t) => (t.w ? loadWord(t.w).then((b) => b || (t.alt && t.alt !== t.w ? loadWord(t.alt) : null)) : null)));
    let pending = [];
    const flush = async () => { if (pending.length) { const txt = pending.join(" "); pending = []; await phoneSpeak(txt, myGen); } };
    for (let i = 0; i < tokens.length; i++) {
      if (myGen !== gen) return;
      const t = tokens[i];
      if (!t.w) { await flush(); await sleep(t.pause); continue; }
      if (bufs[i]) { await flush(); await playBuffer(bufs[i], myGen); await sleep(25); }
      else pending.push(t.raw);
    }
    await flush();
  }

  function setTalking(on) { const b = $("speakBtn"); if (b) b.classList.toggle("talking", !!on); }
  async function pump() {
    if (pumping) return;
    pumping = true; const myGen = gen; setTalking(true);
    while (q.length && myGen === gen) await playSentence(tokenize(q.shift()), myGen);
    if (myGen === gen) { pumping = false; setTalking(false); }
  }

  // Tell Nova about the text written so far; it speaks each finished sentence as it appears.
  N.speakFeed = (fullMarkdown, final) => {
    if (!N.settings.voiceOn) return;
    const clean = cleanForSpeech(fullMarkdown);
    const rest = clean.slice(spokenLen);
    const re = /[.!?:;]+["')\]]*\s+|\n+/g;
    let m, last = 0;
    while ((m = re.exec(rest))) { const end = m.index + m[0].length; q.push(rest.slice(last, end)); last = end; }
    spokenLen += last;
    if (final) { const tail = rest.slice(last); if (tail.trim()) q.push(tail); spokenLen = clean.length; }
    pump();
  };
  N.speakReset = () => { spokenLen = 0; };
  N.speakStop = () => {
    gen++; q = []; pumping = false; spokenLen = 0; setTalking(false);
    try { if (currentSrc) currentSrc.stop(); } catch {}
    currentSrc = null;
    try { if (window.speechSynthesis) speechSynthesis.cancel(); } catch {}
  };
  N.speakNow = (text) => { N.speakStop(); N.speakFeed(text, true); };

  // ---------------- talk to Nova ----------------
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  N.micSupported = !!SR;
  let rec = null, listening = false;
  N.toggleMic = () => {
    if (!SR) return N.toast("This browser can't listen. Try Safari or Chrome.");
    if (listening && rec) { rec.stop(); return; }
    N.voiceUnlock(); N.speakStop();
    const input = $("input"), base = input.value.trim() ? input.value.trim() + " " : "";
    let finalText = "";
    rec = new SR();
    rec.lang = N.settings.voiceLang || "en-US"; rec.interimResults = true; rec.continuous = false;
    rec.onresult = (e) => {
      let interim = ""; finalText = "";
      for (let i = 0; i < e.results.length; i++) { const r = e.results[i]; if (r.isFinal) finalText += r[0].transcript; else interim += r[0].transcript; }
      input.value = base + finalText + interim;
      input.dispatchEvent(new Event("input"));
    };
    rec.onerror = (e) => {
      if (e.error === "not-allowed" || e.error === "service-not-allowed") N.toast("The microphone is blocked. Allow it for this site in your browser settings.");
      else if (e.error !== "no-speech" && e.error !== "aborted") N.toast("Couldn't hear you (" + e.error + ").");
    };
    rec.onend = () => {
      listening = false; $("mic").classList.remove("listening");
      if (finalText.trim() && N.settings.autoSend !== false && N.send) N.send();
    };
    try { rec.start(); listening = true; $("mic").classList.add("listening"); } catch { N.toast("Couldn't start the microphone."); }
  };
})();
