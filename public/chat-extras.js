/* Смайлы, стикеры, реакции, упоминания @Ник и кликабельные таймкоды для чата Kinnect (день 7) */
import { el } from "./util.js";

/* ---------- смайлы ---------- */
export const EMOJI_GROUPS = [
  { id: "faces", title: "Эмоции", list: "😀 😃 😄 😁 😆 😂 🤣 😊 🙂 😉 😍 🥰 😘 😋 😎 🤩 🥳 😏 😌 😴 🤔 😮 😯 😲 😳 🥺 😭 😤 😠 🤯 😱 🤗 🤭 🤫 🤐 😵 🤡 👻 💀 🤖 😈 🙈".split(" ") },
  { id: "cinema", title: "Кино", list: "🍿 🎬 🎥 📽️ 🎞️ 📺 🎟️ 🎭 🕵️ 🦸 🧛 🧟 🦖 🐉 🚀 👾 💣 💥 ⚔️ 🪄 🌌 🌙 ⭐ ✨ 🏆 🎉 🎵 ⏯️ ⏸️ ⏩ ⏪".split(" ") },
  { id: "hands", title: "Жесты", list: "👍 👎 👏 🙌 🤝 🙏 ✌️ 🤞 🤟 👌 👈 👉 👆 👇 👋 🫶 💪 🫡 🤷 🤦".split(" ") },
  { id: "hearts", title: "Сердечки", list: "❤️ 🧡 💛 💚 💙 💜 🖤 🤍 💔 ❤️‍🔥 💕 💖 💯 🔥".split(" ") },
  { id: "food", title: "Еда", list: "🍕 🍔 🌭 🍟 🌮 🍣 🍜 🍩 🍪 🍫 🍰 🍦 🍓 🍉 🥤 ☕ 🍵 🍺 🥂 🧋".split(" ") },
];
export const QUICK_REACTIONS = ["❤️", "😂", "😮", "😢", "🔥", "👍"];

const RECENT_KEY = "kinnect-recent-emoji";
export function recentEmoji(){ try { return JSON.parse(localStorage.getItem(RECENT_KEY) || "[]"); } catch { return []; } }
export function rememberEmoji(e){
  try { const r = [e, ...recentEmoji().filter(x => x !== e)].slice(0, 18); localStorage.setItem(RECENT_KEY, JSON.stringify(r)); } catch {}
}

/** Сообщение из 1–3 смайлов без текста показываем крупно */
const EMOJI_ONLY = /^(?:\p{Extended_Pictographic}|\p{Emoji_Component}|\u200d|\ufe0f|\s)+$/u;
export function jumboCount(text){
  const t = (text || "").trim();
  if (!t || !EMOJI_ONLY.test(t) || /^[\d#*\s]+$/.test(t)) return 0;
  const n = typeof Intl !== "undefined" && Intl.Segmenter
    ? [...new Intl.Segmenter("ru", { granularity: "grapheme" }).segment(t.replace(/\s/g, ""))].length
    : [...t.replace(/\s/g, "")].length;
  return n <= 3 ? n : 0;
}

/* ---------- 16 фирменных кино-стикеров ---------- */
export const STICKERS = {
  popcorn: { e: "🍿", t: "Попкорн готов", bg: "#F6C453", fg: "#3A2A00", r: -3 },
  play:    { e: "▶️", t: "Жми плей!", bg: "#FF5A4E", fg: "#FFFFFF", r: 3 },
  pause:   { e: "⏸️", t: "Пауза!", bg: "#2AA5A0", fg: "#FFFFFF", r: -3 },
  spoiler: { e: "🤫", t: "Без спойлеров!", bg: "#8A55B0", fg: "#FFFFFF", r: 3 },
  cry:     { e: "😭", t: "Я плачу", bg: "#3D6FB6", fg: "#FFFFFF", r: -4 },
  lol:     { e: "😂", t: "Ахахах", bg: "#FFE066", fg: "#4A3300", r: 4 },
  shock:   { e: "😱", t: "Не может быть", bg: "#FF8A3D", fg: "#2A1200", r: -2 },
  fire:    { e: "🔥", t: "Огонь!", bg: "#E0483D", fg: "#FFF3D6", r: 3 },
  bored:   { e: "😴", t: "Скучно…", bg: "#9AA7AD", fg: "#14212A", r: -3 },
  what:    { e: "🤔", t: "Чё происходит?", bg: "#1E9E6A", fg: "#FFFFFF", r: 2 },
  dead:    { e: "💀", t: "Я всё", bg: "#1B2C35", fg: "#EEF2F0", r: -3 },
  bravo:   { e: "👏", t: "Браво!", bg: "#C2417F", fg: "#FFFFFF", r: 4 },
  love:    { e: "😍", t: "Обожаю", bg: "#FF7EB6", fg: "#3A0020", r: -3 },
  brb:     { e: "🏃", t: "Сейчас вернусь", bg: "#5B6BD6", fg: "#FFFFFF", r: 2 },
  next:    { e: "📺", t: "Ещё серию?", bg: "#14212A", fg: "#F6C453", r: -2 },
  night:   { e: "🌙", t: "Спокойной ночи", bg: "#2B2F5E", fg: "#F6E7B0", r: 3 },
};
export const stickerText = id => STICKERS[id] ? STICKERS[id].e + " " + STICKERS[id].t : "Стикер";
export function stickerEl(id, small){
  const s = STICKERS[id];
  if (!s) return el("div", { class: "jumbo", text: "🖼️" });
  return el("div", { class: "sticker" + (small ? " sm" : ""), style: `--bg:${s.bg};--fg:${s.fg};--r:${s.r}deg`, role: "img", "aria-label": "Стикер: " + s.t },
    el("span", { class: "se", text: s.e }), el("span", { class: "st", text: s.t }));
}

/* ---------- панель выбора «Смайлы / Стикеры» ---------- */
export function buildPicker({ mode = "insert", tab = "emoji", onEmoji, onSticker, onClose, title }){
  const root = el("div", { class: "picker-in" });
  let cur = mode === "react" ? "emoji" : tab;
  const paint = () => {
    const head = el("div", { class: "picker-head" },
      mode === "react"
        ? el("b", { text: title || "Выберите реакцию" })
        : el("div", { class: "seg" },
            el("button", { type: "button", "aria-pressed": String(cur === "emoji"), onclick: () => { cur = "emoji"; paint(); }, text: "Смайлы" }),
            el("button", { type: "button", "aria-pressed": String(cur === "stickers"), onclick: () => { cur = "stickers"; paint(); }, text: "Стикеры" })),
      el("button", { type: "button", class: "btn ghost sm", "aria-label": "Закрыть", onclick: onClose, text: "✕" }));

    let body;
    if (cur === "stickers") {
      body = el("div", { class: "sticker-grid" }, Object.keys(STICKERS).map(id =>
        el("button", { type: "button", class: "sticker-btn", onclick: () => onSticker(id) }, stickerEl(id, true))));
    } else {
      const recent = recentEmoji();
      const groups = recent.length ? [{ id: "recent", title: "Недавние", list: recent }, ...EMOJI_GROUPS] : EMOJI_GROUPS;
      body = el("div", { class: "emoji-scroll" }, groups.map(g => el("section", null,
        el("div", { class: "emoji-title", text: g.title }),
        el("div", { class: "emoji-grid" }, g.list.map(e =>
          el("button", { type: "button", class: "emoji-btn", onclick: () => { rememberEmoji(e); onEmoji(e); }, text: e }))))));
    }
    root.replaceChildren(head, body);
  };
  paint();
  return root;
}

/* ---------- всплывающее меню реакций и действий с сообщением ---------- */
let openPop = null;
export function closeReactionPop(){
  if (openPop) { openPop.remove(); openPop = null; document.removeEventListener("pointerdown", outside, true); }
}
function outside(e){ if (openPop && !openPop.contains(e.target)) closeReactionPop(); }

export function showReactionPop({ host, anchor, current, onPick, onMore, actions = [] }){
  closeReactionPop();
  const pop = el("div", { class: "react-pop", role: "menu" },
    el("div", { class: "rp-row" },
      QUICK_REACTIONS.map(e => el("button", { type: "button", class: "rp" + (current === e ? " on" : ""),
        onclick: () => { closeReactionPop(); rememberEmoji(e); onPick(e); }, text: e })),
      el("button", { type: "button", class: "rp more", title: "Другие смайлы", onclick: () => { closeReactionPop(); onMore(); }, text: "+" })),
    actions.length ? el("div", { class: "rp-actions" }, actions.map(a =>
      el("button", { type: "button", class: "rp-act" + (a.danger ? " danger" : ""),
        onclick: () => { closeReactionPop(); a.run(); }, text: a.label }))) : null);
  host.append(pop);
  const r = anchor.getBoundingClientRect(), pr = { width: pop.offsetWidth, height: pop.offsetHeight };
  const left = Math.max(8, Math.min(window.innerWidth - pr.width - 8, r.left + r.width / 2 - pr.width / 2));
  let top = r.top - pr.height - 8;
  if (top < 8) top = Math.min(window.innerHeight - pr.height - 8, r.bottom + 8);
  pop.style.left = left + "px";
  pop.style.top = Math.max(8, top) + "px";
  openPop = pop;
  setTimeout(() => document.addEventListener("pointerdown", outside, true), 0);
}

/* ---------- упоминания @Ник ---------- */
export function findMentions(text, people){
  const low = (text || "").toLowerCase();
  return people.filter(p => p.nick && low.includes("@" + p.nick.toLowerCase())).map(p => p.uid);
}

export function splitMentions(text, nicks, rest){
  const list = nicks.filter(Boolean).sort((a, b) => b.length - a.length);
  if (!list.length) return rest(text);
  const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp("@(" + list.map(esc).join("|") + ")", "giu");
  const out = []; let last = 0;
  for (const m of text.matchAll(re)) {
    if (m.index > last) out.push(...rest(text.slice(last, m.index)));
    out.push(el("span", { class: "mention", text: m[0] }));
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push(...rest(text.slice(last)));
  return out;
}

/* ---------- кликабельные таймкоды (12:34, 1:02:03) ---------- */
const TC_RE = /(?<![\d:.,])(\d{1,2}):([0-5]\d)(?::([0-5]\d))?(?![\d:])/g;
const tcToSec = (a, b, c) => c !== undefined ? +a * 3600 + +b * 60 + +c : +a * 60 + +b;

export function pureTimecode(text){
  const m = /^\s*(?:(?:перемотай|перемотка|давай|го|на|>>|->)\s*)*(\d{1,2}):([0-5]\d)(?::([0-5]\d))?\s*!*\s*$/i.exec(text || "");
  return m ? tcToSec(m[1], m[2], m[3]) : null;
}

export function linkifyTimecodes(text, maxSec, fmt){
  const out = []; let last = 0;
  for (const m of text.matchAll(TC_RE)) {
    const sec = tcToSec(m[1], m[2], m[3]);
    if (maxSec && sec > maxSec + 1) continue;
    if (m.index > last) out.push(text.slice(last, m.index));
    out.push(el("button", { type: "button", class: "tc", "data-tc": String(sec),
      title: "Перемотать на " + fmt(sec) + " у всех", text: "▶ " + m[0] }));
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}
