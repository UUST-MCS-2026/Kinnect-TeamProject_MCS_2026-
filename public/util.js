/* Общие помощники интерфейса */
export const $ = (s, r = document) => r.querySelector(s);

/** Создать элемент: el("button", { class: "btn", onclick: f, text: "Ок" }, ...дети) */
export function el(tag, attrs, ...kids){
  const n = document.createElement(tag);
  if (attrs) for (const [k, v] of Object.entries(attrs)){
    if (v == null || v === false) continue;
    if (k === "class") n.className = v;
    else if (k === "text") n.textContent = v;
    else if (k.startsWith("on") && typeof v === "function") n.addEventListener(k.slice(2), v);
    else if (k === "style") n.style.cssText = v;
    else n.setAttribute(k, v === true ? "" : v);
  }
  for (const k of kids.flat()) if (k != null && k !== false) n.append(k instanceof Node ? k : String(k));
  return n;
}

/** Всплывающее сообщение внизу экрана на 3,5 секунды */
export function snack(text, kind = ""){
  const s = el("div", { class: "snack " + kind, role: "status", text });
  document.body.append(s);
  setTimeout(() => s.classList.add("show"), 10);
  setTimeout(() => { s.classList.remove("show"); setTimeout(() => s.remove(), 300); }, 3500);
}

/** Скопировать текст в буфер обмена */
export async function copyText(text){
  try { await navigator.clipboard.writeText(text); return true; }
  catch {
    const t = el("textarea", { style: "position:fixed;opacity:0" }, text);
    document.body.append(t); t.select();
    const ok = document.execCommand("copy");
    t.remove();
    return ok;
  }
}

/** Склонение числительных на русском: plural(3, "участник", "участника", "участников") */
export function plural(n, one, few, many){
  const a = Math.abs(n) % 100, b = a % 10;
  if (a > 10 && a < 20) return `${n} ${many}`;
  if (b === 1) return `${n} ${one}`;
  if (b >= 2 && b <= 4) return `${n} ${few}`;
  return `${n} ${many}`;
}

/** Секунды в строку «12:34» или «1:02:03» */
export function fmt(sec){
  sec = Math.max(0, Math.floor(sec || 0));
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  const pad = n => String(n).padStart(2, "0");
  return h ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

/** Размер файла в МБ / ГБ */
export function mb(bytes){
  if (!bytes) return "";
  if (bytes >= 1024 ** 3) return (bytes / 1024 ** 3).toFixed(2) + " ГБ";
  return (bytes / 1024 ** 2).toFixed(1) + " МБ";
}

/** Короткий случайный идентификатор (для вкладки или элемента) */
export function rid(len = 6){
  const abc = "abcdefghijklmnopqrstuvwxyz0123456789";
  return Array.from(crypto.getRandomValues(new Uint8Array(len)), b => abc[b % abc.length]).join("");
}

/** Ключ видео по названию и серии (нужен для сопоставления копий файла и сохранения прогресса) */
export function videoKey(v){
  const raw = `${(v.title || "").trim().toLowerCase()}|${(v.episode || "").trim().toLowerCase()}`;
  let h = 2166136261;
  for (let i = 0; i < raw.length; i++) { h ^= raw.charCodeAt(i); h = Math.imul(h, 16777619); }
  return "v" + (h >>> 0).toString(36);
}
