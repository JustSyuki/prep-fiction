// Prep Fiction IA — petit chat texte sur les recettes. Rien n'est gardé : la conversation vit en mémoire.
import { apply } from "/js/theme.js";

const KEY = "prepfiction.v1";
let saved = {};
try { saved = JSON.parse(localStorage.getItem(KEY) || "{}"); } catch {}
const theme = saved.theme || { name: "glass", accent: "pulp", calm: false };
apply(theme, Boolean(theme.calm));

const lang = (saved.lang || ((navigator.language || "fr").startsWith("fr") ? "fr" : "en")) === "en" ? "en" : "fr";
const store = (saved.profile && saved.profile.store) || "carrefour";

const TXT = {
  fr: {
    title: "Prep Fiction IA",
    sub: "Ton assistant cuisine",
    back: "Retour à l’application",
    reset: "Nouvelle conversation",
    placeholder: "Pose ta question…",
    input: "Ta question",
    send: "Envoyer",
    foot: "Réponses générées par IA · estimations par portion",
    hello: "Qu’est-ce qu’on mange ?",
    helloSub: "Dis-moi ce que tu veux : calories, protéines, budget, temps, envies. Je te propose des recettes de Prep Fiction.",
    examples: "Essaie une question",
    examplesList: [
      "Quelle recette pour un dîner à moins de 500 kcal avec au moins 30 g de protéines ?",
      "Un plat rapide et pas cher pour ce soir, en moins de 20 minutes ?",
      "Une idée de petit-déjeuner végétarien riche en protéines ?",
    ],
    error: "Je n’arrive pas à répondre pour le moment. Réessaie dans un instant.",
    empty: "Je n’ai pas de réponse à te donner. Reformule ta question ou essaie plus simple.",
  },
  en: {
    title: "Prep Fiction AI",
    sub: "Your cooking assistant",
    back: "Back to the app",
    reset: "New conversation",
    placeholder: "Ask your question…",
    input: "Your question",
    send: "Send",
    foot: "AI answers · per-serving estimates",
    hello: "What are we eating?",
    helloSub: "Tell me what you want: calories, protein, budget, time, cravings. I’ll suggest Prep Fiction recipes.",
    examples: "Try a question",
    examplesList: [
      "Which recipe for a dinner under 500 kcal with at least 30 g of protein?",
      "A quick, cheap dish for tonight, under 20 minutes?",
      "A vegetarian breakfast idea rich in protein?",
    ],
    error: "I can’t answer right now. Try again in a moment.",
    empty: "I have no answer for that. Try asking another way or keep it simple.",
  },
};
const t = TXT[lang];

const $ = (id) => document.getElementById(id);
const msgsEl = $("msgs");
const formEl = $("composer");
const inputEl = $("input");
const sendEl = $("send");

$("aiTitle").textContent = t.title;
$("aiSub").textContent = t.sub;
$("back").setAttribute("aria-label", t.back);
$("reset").setAttribute("aria-label", t.reset);
inputEl.placeholder = t.placeholder;
inputEl.setAttribute("aria-label", t.input);
sendEl.setAttribute("aria-label", t.send);
$("aiFoot").textContent = t.foot;
document.title = `Prep Fiction · ${lang === "en" ? "AI" : "IA"}`;

const history = [];
let busy = false;
let controller = null;

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
// **gras** seulement ; tout le reste est du texte simple.
const fmt = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");

const CHEV = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>';

function scrollDown() {
  msgsEl.scrollTop = msgsEl.scrollHeight;
}

function renderWelcome() {
  msgsEl.innerHTML = "";
  const wrap = document.createElement("section");
  wrap.className = "ai-welcome";
  wrap.innerHTML = `
    <img class="mark" src="/icon.svg" alt="" width="58" height="58">
    <h1>${esc(t.hello)}</h1>
    <p>${esc(t.helloSub)}</p>
    <div class="ai-examples">
      <span class="label">${esc(t.examples)}</span>
      ${t.examplesList.map((q, i) => `<button class="ai-example" type="button" data-q="${esc(q)}"><span class="n">${i + 1}</span><span>${esc(q)}</span>${CHEV}</button>`).join("")}
    </div>`;
  msgsEl.appendChild(wrap);
}

function addUser(text) {
  const el = document.createElement("div");
  el.className = "msg user";
  el.textContent = text;
  msgsEl.appendChild(el);
  scrollDown();
}

function addBot() {
  const wrap = document.createElement("div");
  wrap.className = "msg-bot";
  wrap.innerHTML = `<img class="av" src="/icon.svg" alt="" width="28" height="28">
    <div class="txt"><span class="typing" aria-label="…"><i></i><i></i><i></i></span></div>`;
  msgsEl.appendChild(wrap);
  scrollDown();
  return wrap;
}

function setBotText(wrap, text, isError = false) {
  wrap.classList.toggle("error", isError);
  wrap.querySelector(".txt").innerHTML = fmt(text);
  scrollDown();
}

function setBusy(on) {
  busy = on;
  sendEl.disabled = on;
  msgsEl.setAttribute("aria-busy", on ? "true" : "false");
}

async function send(text) {
  const content = text.trim();
  if (!content || busy) return;
  if (!history.length) msgsEl.innerHTML = "";
  history.push({ role: "user", content });
  addUser(content);

  setBusy(true);
  controller = new AbortController();
  const bot = addBot();
  let answer = "";
  let first = true;

  try {
    const res = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messages: history.slice(-16), store, lang }),
      signal: controller.signal,
    });
    if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    const paint = () => { if (!first) setBotText(bot, answer); };
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      answer += decoder.decode(value, { stream: true });
      if (first && answer.trim()) {
        first = false;
        setBotText(bot, answer);
      } else {
        paint();
      }
    }
    answer += decoder.decode();
    answer = answer.trim();

    if (!answer) {
      setBotText(bot, t.empty, true);
      history.pop();
    } else {
      setBotText(bot, answer);
      history.push({ role: "assistant", content: answer });
    }
  } catch (error) {
    if (error?.name === "AbortError") {
      bot.remove();
    } else {
      console.error("[ai]", error);
      setBotText(bot, t.error, true);
      history.pop();
    }
  } finally {
    controller = null;
    setBusy(false);
    scrollDown();
  }
}

function reset() {
  if (controller) controller.abort();
  history.length = 0;
  setBusy(false);
  inputEl.value = "";
  autoSize();
  renderWelcome();
}

function autoSize() {
  inputEl.style.height = "auto";
  inputEl.style.height = `${Math.min(inputEl.scrollHeight, 120)}px`;
}

formEl.addEventListener("submit", (e) => {
  e.preventDefault();
  const text = inputEl.value;
  if (!text.trim() || busy) return;
  inputEl.value = "";
  autoSize();
  send(text);
});

inputEl.addEventListener("input", autoSize);
inputEl.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
    e.preventDefault();
    formEl.requestSubmit();
  }
});

msgsEl.addEventListener("click", (e) => {
  const btn = e.target.closest(".ai-example");
  if (btn && !busy) send(btn.dataset.q || "");
});

$("reset").addEventListener("click", reset);

renderWelcome();
