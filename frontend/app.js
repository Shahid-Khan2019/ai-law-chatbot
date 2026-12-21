const $ = s => document.querySelector(s);
const chat = $("#chat"), input = $("#input"), form = $("#form"), sendBtn = $("#send"), statusEl = $("#status");
const SUGGESTIONS = [
  "What is the punishment for theft?",
  "What is qatl-i-amd?",
  "What does the Constitution say about equality of citizens?",
  "Is there a right to a fair trial?",
  "What is the difference between murder and culpable homicide?"
];
let history = JSON.parse(localStorage.getItem("qanoon_history") || "[]");
let busy = false;

const esc = s => s.replace(/[&<>"]/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));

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

function scroll() { chat.scrollTop = chat.scrollHeight; }
function setStatus(kind, label) { statusEl.className = "status " + kind; statusEl.querySelector("b").textContent = label; }

function addMsg(role, html) {
  $("#hero")?.remove();
  const el = document.createElement("div");
  el.className = `msg ${role === "user" ? "user" : "bot"}`;
  el.innerHTML = `<div class="av">${role === "user" ? "👤" : "⚖"}</div><div class="bubble">${html}</div>`;
  chat.appendChild(el); scroll();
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
  scroll();
}

function openModal(s) {
  $("#mTitle").textContent = s.source; $("#mPage").textContent = "Page " + s.page; $("#mText").textContent = s.text;
  $("#modal").hidden = false;
}
$("#closeModal").onclick = () => $("#modal").hidden = true;
$("#modal").onclick = e => { if (e.target.id === "modal") $("#modal").hidden = true; };
document.addEventListener("keydown", e => { if (e.key === "Escape") $("#modal").hidden = true; });

// word-by-word reveal of the answer
async function reveal(bubble, text, sources) {
  const words = text.split(/(\s+)/); let shown = "";
  bubble.classList.add("cursor");
  for (let i = 0; i < words.length; i++) {
    shown += words[i];
    if (i % 3 === 0 || i === words.length - 1) { bubble.innerHTML = md(shown, null); scroll(); await new Promise(r => setTimeout(r, 14)); }
  }
  bubble.classList.remove("cursor");
  bubble.innerHTML = md(text, sources);
}

async function ask(q) {
  if (busy || !q.trim()) return;
  busy = true; sendBtn.disabled = true; setStatus("busy", "Researching…");
  addMsg("user", esc(q));
  const bubble = addMsg("bot", `<div class="typing"><i></i><i></i><i></i></div>`);
  try {
    if (window.API_CONFIG_ERROR) throw new Error(window.API_CONFIG_ERROR);
    if (!window.API_URL) throw new Error("Backend URL is not configured for this deployment.");
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 60000);
    const res = await fetch(window.API_URL + "/chat", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ question: q, history: history.slice(-8) }),
      signal: controller.signal
    });
    clearTimeout(timeoutId);
    if (!res.ok) { const e = await res.json().catch(() => ({})); throw new Error(e.detail || "Server error"); }
    const data = await res.json();
    await reveal(bubble, data.answer, data.sources);
    attachSources(bubble, data.sources);
    history.push({ role: "user", content: q }, { role: "assistant", content: data.answer });
    localStorage.setItem("qanoon_history", JSON.stringify(history.slice(-20)));
    setStatus("", "Ready");
  } catch (e) {
    const message = e.name === "AbortError"
      ? "The response took too long. Please try again."
      : (e.message === "Failed to fetch"
        ? "Can't reach the server. Make sure the backend is running, then try again."
        : e.message);
    bubble.innerHTML = `<p>⚠️ ${esc(message)}</p>`;
    setStatus("err", "Error");
  }
  busy = false; sendBtn.disabled = false; input.focus();
}

function renderHero() {
  $("#chips").innerHTML = SUGGESTIONS.map(s => `<button class="chip">${esc(s)}</button>`).join("");
  document.querySelectorAll(".chip").forEach(c => c.onclick = () => ask(c.textContent));
}
renderHero();

form.onsubmit = e => { e.preventDefault(); const q = input.value; input.value = ""; input.style.height = "auto"; ask(q); };
input.addEventListener("keydown", e => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); form.requestSubmit(); } });
input.addEventListener("input", () => { input.style.height = "auto"; input.style.height = Math.min(input.scrollHeight, 140) + "px"; });
$("#clearBtn").onclick = () => {
  history = []; localStorage.removeItem("qanoon_history");
  chat.innerHTML = `<section id="hero" class="hero"><div class="seal">⚖</div><h2>Ask anything about <span>Pakistani law</span></h2><p>Answers come from the actual legal texts, with the exact source shown for every claim.</p><div class="chips" id="chips"></div></section>`;
  renderHero(); setStatus("", "Ready");
};
