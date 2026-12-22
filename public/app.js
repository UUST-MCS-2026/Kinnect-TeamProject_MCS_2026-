/*
 * Kinnect — интерфейс. День 3: вход, регистрация, подтверждение почты, профиль.
 * Данные и вход — в backend.js (AmirSitdikov), здесь только экраны.
 */
import { $, el, snack } from "./util.js";
import * as B from "./backend.js";

const EMOJI = ["🍿","🎬","🦉","🐙","🦊","🌙","🎧","🍕","🐈","🌵","🚀","🎈","🐼","🦄","🍉","⚡"];
const COLORS = ["#E8B23A","#E0483D","#1E9E6A","#3D6FB6","#8A55B0","#D9773A","#2AA5A0","#C2417F"];
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
/** Частые опечатки в адресе почты → правильный домен */
const DOMAIN_TYPOS = { "gmial.com": "gmail.com", "gmai.com": "gmail.com", "gamil.com": "gmail.com", "gmail.ru": "gmail.com",
  "yandx.ru": "yandex.ru", "yandex.ry": "yandex.ru", "mail.ry": "mail.ru", "mial.ru": "mail.ru" };

const S = { user: null, profile: null, view: "" };

/* ================= запуск ================= */
B.init(onUser);

async function onUser(u){
  S.user = u;
  if (!u) return renderAuth("login");
  if (!u.emailVerified) return renderVerify();
  try { S.profile = await B.getProfile(); }
  catch (e) { return renderError(B.errorText(e)); }
  if (!S.profile) return renderOnboarding();
  renderProfile();
}

function renderError(text){
  $("#app").replaceChildren(el("main", { class: "center" }, el("div", { class: "card" },
    el("h1", { text: "Не получилось загрузить данные" }), el("p", { class: "muted", text }),
    el("button", { class: "btn primary block", onclick: () => onUser(S.user), text: "Попробовать ещё раз" }))));
}

/** Аватар: фото, а если его нет — значок на цветном круге */
function avatar(p, big){
  const cls = "ava" + (big ? " lg" : "");
  return p.photo ? el("img", { class: cls, src: p.photo, alt: "" }) : el("span", { class: cls, style: "background:" + p.color, text: p.emoji });
}

/* ================= вход, регистрация, восстановление ================= */
function pwField(placeholder, autocomplete){
  const input = el("input", { class: "input", type: "password", placeholder, autocomplete });
  const eye = el("button", { type: "button", class: "eye", "aria-label": "Показать пароль", text: "👁" });
  eye.addEventListener("click", () => { input.type = input.type === "password" ? "text" : "password"; });
  return { input, node: el("div", { class: "input-wrap" }, input, eye) };
}
const pwChecks = p => ({ len: p.length >= 8, letter: /[A-Za-zА-Яа-яЁё]/.test(p), digit: /\d/.test(p) });

function renderAuth(mode){
  S.view = "auth";
  const err = el("p", { class: "err", role: "alert" });
  const email = el("input", { class: "input", type: "email", inputmode: "email", autocomplete: "email", placeholder: "name@gmail.com" });
  const typo = el("p", { class: "hint" });
  email.addEventListener("input", () => {
    const m = /@(.+)$/.exec(email.value.trim().toLowerCase());
    typo.replaceChildren();
    if (m && DOMAIN_TYPOS[m[1]]) {
      const fixed = email.value.trim().replace(/@.+$/, "@" + DOMAIN_TYPOS[m[1]]);
      typo.append("Возможно, вы имели в виду ", el("button", { type: "button", class: "link", onclick: () => { email.value = fixed; typo.replaceChildren(); }, text: fixed }), "?");
    }
  });
  const tabs = el("div", { class: "seg" },
    el("button", { type: "button", "aria-pressed": String(mode === "login"), onclick: () => renderAuth("login"), text: "Вход" }),
    el("button", { type: "button", "aria-pressed": String(mode === "register"), onclick: () => renderAuth("register"), text: "Регистрация" }));
  const emailOk = () => EMAIL_RE.test(email.value.trim());
  let form;

  if (mode === "reset") {
    const btn = el("button", { class: "btn primary block", text: "Отправить ссылку" });
    form = el("form", { novalidate: true, onsubmit: async e => {
      e.preventDefault(); err.textContent = "";
      if (!emailOk()) return (err.textContent = "Введите адрес почты полностью, например name@gmail.com");
      btn.disabled = true;
      try { await B.resetPassword(email.value.trim()); snack("Если такой аккаунт есть, письмо уже в пути. Проверьте и папку «Спам».", "ok"); renderAuth("login"); }
      catch (x) { err.textContent = x.message; btn.disabled = false; }
    } }, field("Почта", email), typo, err, btn,
      el("button", { type: "button", class: "link", onclick: () => renderAuth("login"), text: "← Вернуться ко входу" }));
    return paintAuth("Восстановление пароля", "Пришлём на почту ссылку, по которой можно задать новый пароль.", null, form, email);
  }

  if (mode === "login") {
    const pw = pwField("Пароль", "current-password");
    const btn = el("button", { class: "btn primary block", text: "Войти" });
    form = el("form", { novalidate: true, onsubmit: async e => {
      e.preventDefault(); err.textContent = "";
      if (!emailOk()) return (err.textContent = "Введите адрес почты полностью, например name@gmail.com");
      if (!pw.input.value) return (err.textContent = "Введите пароль.");
      btn.disabled = true; btn.textContent = "Входим…";
      try { await B.login(email.value.trim(), pw.input.value); }
      catch (x) { err.textContent = x.message; btn.disabled = false; btn.textContent = "Войти"; }
    } }, field("Почта", email), typo,
      el("div", { class: "field" },
        el("div", { class: "row-between" }, el("span", { class: "label", text: "Пароль" }), el("button", { type: "button", class: "link", onclick: () => renderAuth("reset"), text: "Забыли пароль?" })),
        pw.node),
      err, btn);
    return paintAuth("С возвращением", "Войдите, чтобы продолжить просмотр с того места, где остановились.", tabs, form, email);
  }

  // регистрация: пароль не короче 8 символов, с буквами и цифрами, вводится дважды
  const pw = pwField("Не короче 8 символов", "new-password");
  const pw2 = pwField("Повторите пароль", "new-password");
  const rules = { len: el("li", { text: "не короче 8 символов" }), letter: el("li", { text: "есть буквы" }), digit: el("li", { text: "есть цифры" }) };
  const match = el("p", { class: "hint" });
  const btn = el("button", { class: "btn primary block", text: "Создать аккаунт", disabled: true });
  const validate = () => {
    const p = pw.input.value, c = pwChecks(p);
    for (const k in rules) rules[k].classList.toggle("ok", c[k]);
    const okMatch = !!pw2.input.value && pw2.input.value === p;
    match.textContent = pw2.input.value ? (okMatch ? "✓ Пароли совпадают" : "✗ Пароли не совпадают") : "";
    match.className = "hint " + (pw2.input.value ? (okMatch ? "good" : "bad") : "");
    btn.disabled = !(emailOk() && c.len && c.letter && c.digit && okMatch);
    return !btn.disabled;
  };
  [email, pw.input, pw2.input].forEach(i => i.addEventListener("input", validate));
  form = el("form", { novalidate: true, onsubmit: async e => {
    e.preventDefault(); err.textContent = "";
    if (!validate()) return;
    btn.disabled = true; btn.textContent = "Создаём аккаунт…";
    try { await B.register(email.value.trim(), pw.input.value); }
    catch (x) { err.textContent = x.message; btn.textContent = "Создать аккаунт"; validate(); }
  } }, field("Почта", email), typo,
    el("div", { class: "field" }, el("span", { class: "label", text: "Пароль" }), pw.node, el("ul", { class: "rules" }, Object.values(rules))),
    el("div", { class: "field" }, el("span", { class: "label", text: "Пароль ещё раз" }), pw2.node, match),
    el("p", { class: "hint", text: "После регистрации придёт письмо со ссылкой — по ней нужно подтвердить почту." }),
    err, btn);
  paintAuth("Создайте аккаунт", "Аккаунт привязан к почте — так прогресс и друзья сохранятся на всех ваших устройствах.", tabs, form, email);
}

const field = (label, input) => el("label", { class: "field" }, el("span", { class: "label", text: label }), input);

function paintAuth(title, sub, tabs, form, focus){
  $("#app").replaceChildren(el("div", { class: "auth" },
    el("aside", { class: "auth-art" },
      el("div", { class: "brand", text: "Kinnect" }),
      el("div", null,
        el("h1", { text: "Смотрите вместе, даже когда вы далеко" }),
        el("ul", null,
          el("li", { text: "Общая пауза и перемотка — нажал один, остановилось у всех" }),
          el("li", { text: "Чат рядом с видео, который не закрывает экран" }),
          el("li", { text: "Прогресс сохраняется: продолжайте с телефона или компьютера" }))),
      el("p", { class: "small", text: "YouTube · Rutube · VK Видео · свои файлы" })),
    el("main", { class: "auth-side" }, el("div", { class: "card" },
      el("div", { class: "brand mobile", text: "Kinnect" }),
      el("div", null, el("h1", { text: title }), el("p", { class: "muted", text: sub })),
      tabs, form))));
  setTimeout(() => focus.focus(), 50);
}

/* ================= подтверждение почты ================= */
function renderVerify(){
  S.view = "verify";
  const err = el("p", { class: "err", role: "alert" });
  const check = el("button", { class: "btn primary block", text: "Я подтвердил(а) почту" });
  const resend = el("button", { class: "btn soft block", text: "Отправить письмо ещё раз" });
  async function tryVerify(silent){
    try {
      const u = await B.refreshUser();
      if (u && u.emailVerified) { clearInterval(poll); snack("Почта подтверждена!", "ok"); return onUser(u); }
      if (!silent) err.textContent = "Почта ещё не подтверждена. Откройте письмо и нажмите на ссылку в нём.";
    } catch (x) { if (!silent) err.textContent = x.message; }
  }
  // сами проверяем каждые 4 секунды, пока открыт этот экран
  const poll = setInterval(() => { if (S.view !== "verify") return clearInterval(poll); if (!document.hidden) tryVerify(true); }, 4000);
  check.addEventListener("click", () => tryVerify(false));
  resend.addEventListener("click", async () => {
    err.textContent = ""; resend.disabled = true;
    try { await B.resendVerification(); snack("Письмо отправлено ещё раз", "ok"); }
    catch (x) { err.textContent = x.message; }
    setTimeout(() => { resend.disabled = false; }, 60000); // не чаще раза в минуту
  });
  $("#app").replaceChildren(el("main", { class: "center" }, el("div", { class: "card" },
    el("div", { class: "envelope", text: "✉️" }),
    el("h1", { text: "Подтвердите почту" }),
    el("p", { class: "muted" }, "Мы отправили письмо на ", el("b", { text: S.user.email }), ". Откройте его и нажмите на ссылку — после этого аккаунт заработает."),
    el("ol", { class: "steps" },
      el("li", { text: "Письмо от Kinnect обычно приходит за минуту-две." }),
      el("li", { text: "Не видите письмо? Загляните в папку «Спам»." }),
      el("li", { text: "Нажмите на ссылку в письме и вернитесь сюда." })),
    check, resend, err,
    el("button", { class: "link", onclick: () => { clearInterval(poll); B.logout(); }, text: "Указать другую почту" }))));
}

/* ================= профиль: выбор значка и цвета ================= */
function pickers(st, onChange){
  const emojiRow = el("div", { class: "choices" }), colorRow = el("div", { class: "choices" });
  const paint = () => {
    emojiRow.replaceChildren(...EMOJI.map(e => el("button", { type: "button", class: "choice", "aria-pressed": String(st.emoji === e), onclick: () => { st.emoji = e; paint(); onChange(); }, text: e })));
    colorRow.replaceChildren(...COLORS.map(c => el("button", { type: "button", class: "choice swatch", style: "background:" + c, "aria-label": "Цвет " + c, "aria-pressed": String(st.color === c), onclick: () => { st.color = c; paint(); onChange(); } })));
  };
  paint();
  return [el("div", { class: "field" }, el("span", { class: "label", text: "Значок" }), emojiRow),
          el("div", { class: "field" }, el("span", { class: "label", text: "Цвет" }), colorRow)];
}

/** Первый вход: имя и значок. existing — редактирование уже созданного профиля */
function renderOnboarding(existing){
  S.view = "onboarding";
  const p = existing || {};
  const st = { emoji: p.emoji || EMOJI[Math.floor(Math.random() * 8)], color: p.color || COLORS[Math.floor(Math.random() * COLORS.length)], photo: p.photo || "" };
  const nick = el("input", { class: "input", maxlength: "32", placeholder: "Например, Аня", value: p.nick || (S.user.email.split("@")[0] || "").slice(0, 32) });
  const err = el("p", { class: "err", role: "alert" });
  const pv = el("div", { class: "preview" });
  const paintPv = () => pv.replaceChildren(avatar({ ...st, photo: "" }, true), el("div", null, el("b", { text: nick.value.trim() || "Ваше имя" }), el("div", { class: "hint", text: "Так вас увидят друзья" })));
  nick.addEventListener("input", paintPv); paintPv();
  const btn = el("button", { class: "btn primary block", text: existing ? "Сохранить" : "Готово, в Kinnect!" });
  $("#app").replaceChildren(el("main", { class: "center" }, el("div", { class: "card left" },
    el("h1", { text: existing ? "Изменить профиль" : "Как вас называть?" }),
    el("p", { class: "muted", text: "Имя и значок видят друзья в лобби и чате. Поменять можно в любой момент." }),
    pv,
    el("form", { onsubmit: async e => {
      e.preventDefault(); err.textContent = "";
      const v = nick.value.trim();
      if (v.length < 2) return (err.textContent = "Имя — минимум два символа.");
      btn.disabled = true;
      try { await B.saveProfile({ nick: v, emoji: st.emoji, color: st.color, photo: st.photo }, !!existing); snack("Профиль сохранён", "ok"); onUser(S.user); }
      catch (x) { err.textContent = x.message; btn.disabled = false; }
    } }, field("Имя", nick), ...pickers(st, paintPv), err, btn),
    existing ? el("button", { class: "link", onclick: renderProfile, text: "← Назад" }) : null)));
}

/* ================= экран профиля ================= */
function renderProfile(){
  S.view = "profile";
  const p = S.profile;
  $("#app").replaceChildren(el("main", { class: "center" }, el("div", { class: "card" },
    avatar(p, true),
    el("h1", { text: p.nick }),
    el("p", { class: "muted", text: S.user.email }),
    el("div", { class: "code" }, "Ваш код для друзей: ", el("b", { text: p.code })),
    el("p", { class: "hint", text: "Списки друзей и лобби появятся на следующих этапах." }),
    el("button", { class: "btn soft block", onclick: () => renderOnboarding(p), text: "Изменить имя и значок" }),
    el("button", { class: "btn soft block", onclick: openChangePassword, text: "Сменить пароль" }),
    el("button", { class: "btn soft block", onclick: () => B.logout(), text: "Выйти" }),
    el("button", { class: "btn danger block", onclick: openDelete, text: "Удалить аккаунт" }))));
}

/** Окно с полями поверх экрана */
function modal(title, body, okText, onOk, danger){
  const err = el("p", { class: "err", role: "alert" });
  const ok = el("button", { class: "btn " + (danger ? "danger" : "primary"), text: okText });
  const dlg = el("dialog", { class: "dlg" }, el("h2", { text: title }), ...body, err,
    el("div", { class: "dlg-actions" }, el("button", { class: "btn ghost", onclick: () => dlg.close(), text: "Отмена" }), ok));
  ok.addEventListener("click", async () => {
    err.textContent = ""; ok.disabled = true;
    try { await onOk(); dlg.close(); } catch (x) { err.textContent = x.message; ok.disabled = false; }
  });
  dlg.addEventListener("close", () => dlg.remove());
  document.body.append(dlg); dlg.showModal();
}

function openChangePassword(){
  const oldPw = pwField("Текущий пароль", "current-password"), newPw = pwField("Новый пароль", "new-password");
  modal("Сменить пароль", [field("Текущий пароль", oldPw.node), field("Новый пароль", newPw.node),
    el("p", { class: "hint", text: "Не короче 8 символов, с буквами и цифрами." })], "Сменить", async () => {
    const c = pwChecks(newPw.input.value);
    if (!(c.len && c.letter && c.digit)) throw new Error("Новый пароль: не короче 8 символов, с буквами и цифрами.");
    await B.changePassword(oldPw.input.value, newPw.input.value);
    snack("Пароль изменён", "ok");
  });
}

function openDelete(){
  const pw = pwField("Пароль", "current-password");
  modal("Удалить аккаунт?", [el("p", { class: "muted", text: "Профиль и все ваши данные удалятся навсегда. Это нельзя отменить." }),
    field("Введите пароль для подтверждения", pw.node)], "Удалить навсегда", async () => {
    await B.deleteAccount(pw.input.value);
    snack("Аккаунт удалён");
  }, true);
}
