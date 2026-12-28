const $ = s => document.querySelector(s);
const chatEl = $("#chat"), input = $("#input"), form = $("#form"), sendBtn = $("#send"), statusEl = $("#status");
const layout = $("#layout"), listEl = $("#chatList");
const SUGGESTIONS = [
  "What is the punishment for theft?",
  "What is qatl-i-amd?",
  "What does the Constitution say about equality of citizens?",
  "Is there a right to a fair trial?",
  "What is the difference between murder and culpable homicide?"
];
const STORE_KEY = "qanoon_chats_v2";
// config.js (served by the Cloudflare Worker) normally sets window.API_URL. If that file ever fails to
// load or is stale, fall back to the known backend so the chat still works.
const FALLBACK_API = "https://ai-law-chatbot-fiuo.onrender.com";
const apiUrl = () => (window.API_URL || (["localhost", "127.0.0.1"].includes(location.hostname) ? "http://localhost:8000" : FALLBACK_API)).replace(/\/$/, "");
const HERO_HTML = $("#hero").outerHTML;

let busy = false;
let store = loadStore();

/* ---------- storage ---------- */
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const esc = s => String(s).replace(/[&<>"]/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
const titleOf = q => { const t = q.replace(/\s+/g, " ").trim(); return t.length > 44 ? t.slice(0, 44).trimEnd() + "…" : t; };

function loadStore() {
  try {
    const s = JSON.parse(localStorage.getItem(STORE_KEY));
    if (s && Array.isArray(s.chats)) return { chats: s.chats, activeId: null };
  } catch {}
  const chats = [];
  try { // carry over the single chat saved by the previous version
    const old = JSON.parse(localStorage.getItem("qanoon_history") || "[]");
    if (old.length) chats.push({ id: uid(), title: titleOf(old[0].content), updated: Date.now(),
      messages: old.map(m => ({ role: m.role, content: m.content })) });
  } catch {}
  return { chats, activeId: null };
}

function saveStore() {
  store.chats = store.chats.slice(0, 60);
  for (let i = 0; i < 8; i++) {
    try { localStorage.setItem(STORE_KEY, JSON.stringify({ chats: store.chats })); return; }
    catch { if (store.chats.length <= 1) return; store.chats.pop(); } // storage full: drop the oldest chat
  }
}

const activeChat = () => store.chats.find(c => c.id === store.activeId) || null;

/* ---------- sidebar ---------- */
function bucket(ts) {
  const d = new Date(ts), n = new Date();
  const day = x => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(n) - day(d)) / 864e5);
  return diff <= 0 ? "Today" : diff === 1 ? "Yesterday" : diff < 8 ? "Previous 7 days" : "Older";
}

function renderList() {
  if (!store.chats.length) {
    listEl.innerHTML = `<p class="empty-list">No chats yet. Ask a question and it will appear here.</p>`;
    return;
  }
  const chats = [...store.chats].sort((a, b) => b.updated - a.updated);
  let html = "", last = "";
  for (const c of chats) {
    const b = bucket(c.updated);
    if (b !== last) { html += `<div class="group-label">${b}</div>`; last = b; }
    html += `<div class="chat-item${c.id === store.activeId ? " active" : ""}" data-id="${c.id}">
      <button class="ci-main" type="button" title="${esc(c.title)}">${esc(c.title)}</button>
      <button class="ci-act ren" type="button" aria-label="Rename chat" title="Rename">✎</button>
      <button class="ci-act del" type="button" aria-label="Delete chat" title="Delete">🗑</button></div>`;
  }
  listEl.innerHTML = html;
}

listEl.addEventListener("click", e => {
  const item = e.target.closest(".chat-item"); if (!item) return;
  const chat = store.chats.find(c => c.id === item.dataset.id); if (!chat) return;
  if (e.target.closest(".ren")) {
    const name = prompt("Rename chat", chat.title);
    if (name && name.trim()) { chat.title = name.trim().slice(0, 80); saveStore(); renderList(); }
  } else if (e.target.closest(".del")) {
    if (!confirm(`Delete "${chat.title}"?`)) return;
    store.chats = store.chats.filter(c => c.id !== chat.id);
    saveStore();
    if (store.activeId === chat.id) newChat(); else renderList();
  } else {
    openChat(chat.id);
  }
});

const isMobile = () => matchMedia("(max-width:900px)").matches;
const closeDrawer = () => layout.classList.remove("open");
$("#menuBtn").onclick = () => isMobile() ? layout.classList.toggle("open") : layout.classList.toggle("collapsed");
$("#closeSidebar").onclick = closeDrawer;
$("#sbOverlay").onclick = closeDrawer;

/* ---------- rendering ---------- */
function md(text, sources) {
  let t = esc(text).replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
  t = t.replace(/\[(\d+)\]/g, (m, n) => sources && sources[n-1] ? `<span class="cite" data-i="${n-1}">${n}</span>` : m);
  const out = []; let list = false;
  for (const line of t.split("\n")) {
    const li = line.match(/^\s*(?:[-*•]|\d+\.)\s+(.*)/);
    if (li) { if (!list) { out.push("<ul>"); list = true; } out.push(`<li>${li[1]}</li>`); }
    else { if (list) { out.push("</ul>"); list = false; } if (line.trim()) out.push(`<p>${line}</p>`); }
  }
  if (list) out.push("</ul>");
  return out.join("");
}

const nearBottom = () => chatEl.scrollHeight - chatEl.scrollTop - chatEl.clientHeight < 140;
const scrollDown = () => chatEl.scrollTo({ top: chatEl.scrollHeight, behavior: "auto" });
function setStatus(kind, label) { statusEl.className = "status " + kind; statusEl.querySelector("b").textContent = label; }

function addMsg(role, html) {
  $("#hero")?.remove();
  const el = document.createElement("div");
  el.className = `msg ${role === "user" ? "user" : "bot"}`;
  el.innerHTML = `<div class="av">${role === "user" ? "👤" : "⚖"}</div><div class="bubble">${html}</div>`;
  chatEl.appendChild(el); scrollDown();
  return el.querySelector(".bubble");
}

function attachSources(bubble, sources) {
  if (!sources?.length) return;
  const box = document.createElement("div");
  box.className = "sources";
  box.innerHTML = `<h4>Sources</h4><div class="cards">${sources.map((s, i) =>
    `<button class="card" data-i="${i}"><b>[${s.id}] ${esc(s.source)}</b><span>Page ${s.page} · ${esc(s.text)}</span></button>`).join("")}</div>`;
  bubble.appendChild(box);
  bubble.querySelectorAll(".card,.cite").forEach(b => b.onclick = () => openModal(sources[+b.dataset.i]));
}

function wireCites(bubble, sources) {
  bubble.querySelectorAll(".cite").forEach(b => b.onclick = () => openModal(sources[+b.dataset.i]));
}

function openModal(s) {
  $("#mTitle").textContent = s.source; $("#mPage").textContent = "Page " + s.page; $("#mText").textContent = s.text;
  $("#modal").hidden = false;
}
$("#closeModal").onclick = () => $("#modal").hidden = true;
$("#modal").onclick = e => { if (e.target.id === "modal") $("#modal").hidden = true; };
document.addEventListener("keydown", e => { if (e.key === "Escape") { $("#modal").hidden = true; closeDrawer(); } });

function showHero() {
  chatEl.innerHTML = HERO_HTML;
  $("#chips").innerHTML = SUGGESTIONS.map(s => `<button class="chip">${esc(s)}</button>`).join("");
  document.querySelectorAll(".chip").forEach(c => c.onclick = () => ask(c.textContent));
}

function renderChat() {
  const chat = activeChat();
  if (!chat || !chat.messages.length) { showHero(); return; }
  chatEl.innerHTML = "";
  for (const m of chat.messages) {
    if (m.role === "user") addMsg("user", esc(m.content));
    else { const b = addMsg("bot", md(m.content, m.sources)); attachSources(b, m.sources); wireCites(b, m.sources || []); }
  }
  scrollDown();
}

function openChat(id) {
  if (busy && id !== store.activeId) return; // let the running answer finish first
  store.activeId = id; renderList(); renderChat(); closeDrawer(); input.focus();
}

function newChat() {
  if (busy) return;
  store.activeId = null; renderList(); showHero(); closeDrawer(); setStatus("", "Ready"); input.focus();
}
$("#newChatBtn").onclick = newChat;
$("#clearBtn").onclick = newChat;

/* ---------- asking ---------- */
function errorMessage(e) {
  if (e.name === "AbortError") return "The response took too long. Please try again.";
  if (e instanceof TypeError || e.message === "Failed to fetch")
    return "Can't reach the server. It may be waking up, so wait a moment and try again.";
  return e.message || "Something went wrong.";
}

async function ask(q) {
  q = (q || "").trim();
  if (busy || !q) return;
  let chat = activeChat();
  if (!chat) {
    chat = { id: uid(), title: titleOf(q), updated: Date.now(), messages: [] };
    store.chats.unshift(chat); store.activeId = chat.id;
    chatEl.innerHTML = "";
  }
  const prior = chat.messages.slice(-8).map(m => ({ role: m.role, content: m.content }));
  chat.messages.push({ role: "user", content: q }); chat.updated = Date.now();
  saveStore(); renderList();

  busy = true; sendBtn.disabled = true; setStatus("busy", "Researching…");
  addMsg("user", esc(q));
  const bubble = addMsg("bot", `<div class="typing"><i></i><i></i><i></i></div>`);

  let answer = "", sources = null, gotAny = false, failed = null;
  const controller = new AbortController();
  let timer;
  const arm = ms => { clearTimeout(timer); timer = setTimeout(() => controller.abort(), ms); };
  let slowNote = setTimeout(() => {
    if (!answer) bubble.innerHTML = `<div class="typing"><i></i><i></i><i></i></div><span class="note-wake">The free server is waking up. The first answer after a quiet period can take a minute or two…</span>`;
  }, 6000);

  let raf = 0, sealed = false;
  const draw = () => {
    if (raf) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      if (sealed) return; // the final render has already happened
      const stick = nearBottom();
      bubble.classList.add("cursor");
      bubble.innerHTML = md(answer, sources);
      if (stick) scrollDown();
    });
  };

  try {
    if (window.API_CONFIG_ERROR) throw new Error(window.API_CONFIG_ERROR);
    arm(180000); // generous until the first byte: a sleeping free server needs time to wake
    const res = await fetch(apiUrl() + "/chat/stream", {
      method: "POST", headers: { "Content-Type": "text/plain;charset=UTF-8" },
      body: JSON.stringify({ question: q, history: prior }), signal: controller.signal
    });
    if (!res.ok) { const e = await res.json().catch(() => ({})); throw new Error(e.detail || "Server error"); }

    const reader = res.body.getReader(), dec = new TextDecoder();
    let buf = "", finished = false;
    const handle = ev => {
      gotAny = true;
      if (ev.type === "status") {
        if (!answer) { clearTimeout(slowNote); bubble.innerHTML = `<div class="typing"><i></i><i></i><i></i></div><span class="note-wake">${esc(ev.message)}</span>`; }
      } else if (ev.type === "sources") { sources = ev.sources; }
      else if (ev.type === "token") { answer += ev.text; draw(); }
      else if (ev.type === "error") { throw new Error(ev.message); }
      else if (ev.type === "done") { finished = true; }
    };
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      arm(90000); // once data flows, allow up to 90s of silence
      buf += dec.decode(value, { stream: true });
      let i;
      while ((i = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
        if (line) handle(JSON.parse(line));
      }
    }
    if (!finished && !answer) throw new Error("The connection closed before an answer arrived. Please try again.");
  } catch (e) {
    failed = e;
  } finally {
    clearTimeout(timer); clearTimeout(slowNote);
  }

  sealed = true; if (raf) cancelAnimationFrame(raf);
  bubble.classList.remove("cursor");
  if (answer) {
    bubble.innerHTML = md(answer, sources);
    attachSources(bubble, sources); wireCites(bubble, sources || []);
    if (failed) bubble.insertAdjacentHTML("beforeend", `<p>⚠️ ${esc(errorMessage(failed))}</p>`);
    chat.messages.push({ role: "assistant", content: answer, sources: sources || [] });
    chat.updated = Date.now();
  } else {
    bubble.innerHTML = `<p>⚠️ ${esc(errorMessage(failed || new Error("No answer received.")))}</p>`;
    chat.messages.pop(); // drop the unanswered question so retrying doesn't duplicate it
    if (!chat.messages.length) { store.chats = store.chats.filter(c => c !== chat); store.activeId = null; }
  }
  saveStore(); renderList();
  setStatus(failed ? "err" : "", failed ? "Error" : "Ready");
  busy = false; sendBtn.disabled = false; input.focus();
}

form.onsubmit = e => { e.preventDefault(); const q = input.value; input.value = ""; input.style.height = "auto"; ask(q); };
input.addEventListener("keydown", e => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); form.requestSubmit(); } });
input.addEventListener("input", () => { input.style.height = "auto"; input.style.height = Math.min(input.scrollHeight, 140) + "px"; });

/* ---------- wake the backend as soon as the page opens ---------- */
async function warmUp() {
  setStatus("wait", "Connecting…");
  const started = Date.now();
  while (Date.now() - started < 240000) {
    try {
      const r = await fetch(apiUrl() + "/health", { cache: "no-store" });
      if (r.ok) {
        const h = await r.json();
        if (h.rag_ready || h.index_ready === false) break;
        if (!busy) setStatus("wait", "Warming up…");
      }
    } catch {}
    await new Promise(r => setTimeout(r, 4000));
  }
  if (!busy) setStatus("", "Ready");
}

renderList();
showHero();
warmUp();
