/*
 * Kinnect — интерфейс.
 * День 3: вход, регистрация, подтверждение почты, профиль.
 * День 4: список лобби, создание лобби, друзья, поиск, приглашения и вход по ссылке.
 * Данные, подписки и правила — в backend.js (AmirSitdikov), здесь только экраны.
 */
import { $, el, snack, copyText, plural } from "./util.js";
import * as B from "./backend.js";

const EMOJI = ["🍿","🎬","🦉","🐙","🦊","🌙","🎧","🍕","🐈","🌵","🚀","🎈","🐼","🦄","🍉","⚡"];
const COLORS = ["#E8B23A","#E0483D","#1E9E6A","#3D6FB6","#8A55B0","#D9773A","#2AA5A0","#C2417F"];
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const DOMAIN_TYPOS = { "gmial.com": "gmail.com", "gmai.com": "gmail.com", "gamil.com": "gmail.com", "gmail.ru": "gmail.com",
  "yandx.ru": "yandex.ru", "yandex.ry": "yandex.ru", "mail.ry": "mail.ru", "mial.ru": "mail.ru" };

const S = {
  user: null,
  profile: null,
  view: "",         // auth | verify | onboarding | app | lobby
  tab: "lobbies",   // lobbies | friends | profile
  friendReqs: [],
  lobbies: [],
  profiles: new Map(),
  lobbyId: null,
  lobby: null,
  unsubs: [],
  unsubLobby: null,
  pendingLobbyId: new URLSearchParams(location.search).get("lobby") || "",
};

/* ================= запуск и подписки ================= */
B.init(onUser);

function stopRealtime(){
  S.unsubs.forEach(f => f());
  S.unsubs = [];
  if (S.unsubLobby) { S.unsubLobby(); S.unsubLobby = null; }
  S.friendReqs = [];
  S.lobbies = [];
  S.lobby = null;
  S.lobbyId = null;
}

async function onUser(u){
  stopRealtime();
  S.user = u;
  if (!u) return renderAuth("login");
  if (!u.emailVerified) return renderVerify();
  try { S.profile = await B.getProfile(u.uid, true); }
  catch (e) { return renderError(B.errorText(e)); }
  if (!S.profile) return renderOnboarding();
  S.profiles.set(u.uid, S.profile);
  startRealtime();
  if (S.pendingLobbyId) {
    const id = S.pendingLobbyId;
    S.pendingLobbyId = "";
    return openLobby(id);
  }
  renderApp();
}

function startRealtime(){
  S.unsubs.push(
    B.watchFriendReqs(async list => {
      S.friendReqs = list;
      await warmProfiles(list.flatMap(r => r.members || []));
      if (S.view === "app") renderApp();
    }),
    B.watchLobbies(async list => {
      S.lobbies = list;
      await warmProfiles(list.flatMap(l => [l.host, ...(l.memberIds || [])]));
      if (S.view === "app") renderApp();
    }),
  );
}

/** Подгрузить недостающие профили в локальную карту S.profiles */
async function warmProfiles(ids){
  const missing = [...new Set(ids.filter(id => id && !S.profiles.has(id)))];
  if (!missing.length) return;
  const loaded = await B.getProfiles(missing);
  loaded.forEach((p, id) => S.profiles.set(id, p));
}

const prof = id => S.profiles.get(id) || { uid: id, nick: "Пользователь", emoji: "🎬", color: "#5E7176", photo: "" };
const friendPeer = req => (req.members || []).find(id => id !== S.user.uid);
const acceptedFriendIds = () => S.friendReqs.filter(r => r.status === "accepted").map(friendPeer).filter(Boolean);
const incomingReqs = () => S.friendReqs.filter(r => r.status === "pending" && r.to === S.user.uid);
const outgoingReqs = () => S.friendReqs.filter(r => r.status === "pending" && r.from === S.user.uid);

function renderError(text){
  $("#app").replaceChildren(el("main", { class: "center" }, el("div", { class: "card" },
    el("h1", { text: "Не получилось загрузить данные" }), el("p", { class: "muted", text }),
    el("button", { class: "btn primary block", onclick: () => onUser(S.user), text: "Попробовать ещё раз" }))));
}

/** Аватар: фото, а если его нет — значок на цветном круге */
function avatar(p, size = ""){
  const cls = "ava" + (size ? " " + size : "");
  return p.photo
    ? el("img", { class: cls, src: p.photo, alt: "" })
    : el("span", { class: cls, style: "background:" + (p.color || "#5E7176"), text: p.emoji || "🎬" });
}

/* ================= вход, регистрация, восстановление ================= */
function pwField(placeholder, autocomplete){
  const input = el("input", { class: "input", type: "password", placeholder, autocomplete });
  const eye = el("button", { type: "button", class: "eye", "aria-label": "Показать пароль", text: "👁" });
  eye.addEventListener("click", () => { input.type = input.type === "password" ? "text" : "password"; });
  return { input, node: el("div", { class: "input-wrap" }, input, eye) };
}
const pwChecks = p => ({ len: p.length >= 8, letter: /[A-Za-zА-Яа-яЁё]/.test(p), digit: /\d/.test(p) });
const field = (label, input) => el("label", { class: "field" }, el("span", { class: "label", text: label }), input);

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
  const poll = setInterval(() => { if (S.view !== "verify") return clearInterval(poll); if (!document.hidden) tryVerify(true); }, 4000);
  check.addEventListener("click", () => tryVerify(false));
  resend.addEventListener("click", async () => {
    err.textContent = ""; resend.disabled = true;
    try { await B.resendVerification(); snack("Письмо отправлено ещё раз", "ok"); }
    catch (x) { err.textContent = x.message; }
    setTimeout(() => { resend.disabled = false; }, 60000);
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

/* ================= создание и редактирование профиля ================= */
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

function renderOnboarding(existing){
  S.view = "onboarding";
  const p = existing || {};
  const st = { emoji: p.emoji || EMOJI[Math.floor(Math.random() * 8)], color: p.color || COLORS[Math.floor(Math.random() * COLORS.length)], photo: p.photo || "" };
  const nick = el("input", { class: "input", maxlength: "32", placeholder: "Например, Аня", value: p.nick || (S.user.email.split("@")[0] || "").slice(0, 32) });
  const err = el("p", { class: "err", role: "alert" });
  const pv = el("div", { class: "preview" });
  const paintPv = () => pv.replaceChildren(avatar({ ...st, photo: "" }, "lg"), el("div", null, el("b", { text: nick.value.trim() || "Ваше имя" }), el("div", { class: "hint", text: "Так вас увидят друзья" })));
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
      try {
        await B.saveProfile({ nick: v, emoji: st.emoji, color: st.color, photo: st.photo }, !!existing);
        snack("Профиль сохранён", "ok");
        if (existing) { S.profile = await B.getProfile(S.user.uid, true); S.profiles.set(S.user.uid, S.profile); S.tab = "profile"; renderApp(); }
        else onUser(S.user);
      } catch (x) { err.textContent = x.message; btn.disabled = false; }
    } }, field("Имя", nick), ...pickers(st, paintPv), err, btn),
    existing ? el("button", { class: "link", onclick: () => { S.tab = "profile"; renderApp(); }, text: "← Назад" }) : null)));
}

/* ================= главная оболочка приложения ================= */
function renderApp(){
  S.view = "app";
  if (S.unsubLobby) { S.unsubLobby(); S.unsubLobby = null; S.lobby = null; S.lobbyId = null; }
  if (location.search.includes("lobby=")) history.replaceState(null, "", "/");

  const reqCount = incomingReqs().length;
  const invCount = S.lobbies.filter(l => !(l.memberIds || []).includes(S.user.uid) && (l.invitedIds || []).includes(S.user.uid)).length;
  const navBtn = (id, label, icon, count) => el("button", {
    type: "button",
    "aria-current": S.tab === id ? "page" : null,
    onclick: () => { S.tab = id; renderApp(); },
  }, icon ? el("span", { text: icon }) : null, el("span", { text: label }), count ? el("span", { class: "badge", text: String(count) }) : null);

  const topbar = el("header", { class: "topbar" },
    el("div", { class: "row" },
      el("div", { class: "brand accent", text: "Kinnect" }),
      el("nav", { class: "nav", "aria-label": "Разделы" },
        navBtn("lobbies", "Лобби", "", invCount),
        navBtn("friends", "Друзья", "", reqCount),
        navBtn("profile", "Профиль", "", 0))),
    el("button", { class: "btn primary sm", onclick: openCreateLobby, text: "+ Создать лобби" }));

  const bottomNav = el("nav", { class: "bottom-nav", "aria-label": "Разделы" },
    navBtn("lobbies", "Лобби", "🎬", invCount),
    navBtn("friends", "Друзья", "👥", reqCount),
    navBtn("profile", "Профиль", "👤", 0));

  const body = S.tab === "lobbies" ? viewLobbies() : S.tab === "friends" ? viewFriends() : viewProfile();
  $("#app").replaceChildren(el("div", { class: "shell" }, topbar, el("main", { class: "page" }, body), bottomNav));
}

/* ================= вкладка «Лобби» ================= */
function viewLobbies(){
  const me = S.user.uid;
  const friendsSet = new Set(acceptedFriendIds());
  const invites = S.lobbies.filter(l => !l.memberIds.includes(me) && l.invitedIds.includes(me));
  const mine = S.lobbies.filter(l => l.memberIds.includes(me));
  const openFriends = S.lobbies.filter(l => !l.memberIds.includes(me) && !l.invitedIds.includes(me) && l.visibility === "open" && friendsSet.has(l.host));

  const sections = [];

  if (invites.length) {
    sections.push(el("section", { class: "section" },
      el("div", { class: "section-head" }, el("h2", { text: `Приглашения (${invites.length})` })),
      el("div", { class: "grid" }, invites.map(l => lobbyTile(l, "invite")))));
  }

  sections.push(el("section", { class: "section" },
    el("div", { class: "section-head" },
      el("h2", { text: "Мои лобби" }),
      el("button", { class: "btn soft sm", onclick: openCreateLobby, text: "+ Новое лобби" })),
    mine.length
      ? el("div", { class: "grid" }, mine.map(l => lobbyTile(l, "mine")))
      : el("div", { class: "empty" },
          el("h3", { text: "Пока нет лобби" }),
          el("p", { text: "Создайте комнату для совместного просмотра и пригласите друзей." }),
          el("button", { class: "btn primary", onclick: openCreateLobby, text: "Создать лобби" }))));

  if (openFriends.length) {
    sections.push(el("section", { class: "section" },
      el("div", { class: "section-head" }, el("h2", { text: "Открытые лобби друзей" })),
      el("div", { class: "grid" }, openFriends.map(l => lobbyTile(l, "open")))));
  }

  return sections;
}

function lobbyTile(l, mode){
  const host = prof(l.host);
  const members = (l.memberIds || []).slice(0, 5).map(id => avatar(prof(id), "sm"));
  const badge = el("span", { class: "chip " + (l.visibility === "open" ? "open" : ""), text: l.visibility === "open" ? "Открытое" : "Закрытое" });

  let actions;
  if (mode === "invite") {
    actions = el("div", { class: "row-wrap" },
      el("button", { class: "btn primary sm", onclick: async () => {
        try { await B.joinLobby(l.id); snack("Вы вошли в лобби", "ok"); openLobby(l.id); }
        catch (x) { snack(x.message); }
      }, text: "Войти" }),
      el("button", { class: "btn soft sm", onclick: async () => {
        try { await B.declineInvite(l.id); snack("Приглашение отклонено"); }
        catch (x) { snack(x.message); }
      }, text: "Отклонить" }));
  } else if (mode === "open") {
    actions = el("button", { class: "btn primary sm", onclick: async () => {
      try { await B.joinLobby(l.id); snack("Вы вошли в лобби", "ok"); openLobby(l.id); }
      catch (x) { snack(x.message); }
    }, text: "Присоединиться" });
  } else {
    actions = el("div", { class: "row-wrap" },
      el("button", { class: "btn primary sm", onclick: () => openLobby(l.id), text: "Открыть" }),
      el("button", { class: "btn soft sm", onclick: () => openInviteModal(l), text: "Пригласить" }));
  }

  return el("article", { class: "tile" + (mode === "invite" ? " invite" : "") },
    el("div", { class: "row-between" }, el("h3", { text: l.name }), badge),
    el("p", { class: "hint", text: `Создатель: ${host.nick} · ${plural(l.memberIds.length, "участник", "участника", "участников")}` }),
    el("div", { class: "row-between" }, el("div", { class: "avas" }, members), actions));
}

function openCreateLobby(){
  const name = el("input", { class: "input", maxlength: "60", placeholder: "Например, Вечерний фильм" });
  let visibility = "open";
  const visSeg = el("div", { class: "seg" });
  const paintVis = () => visSeg.replaceChildren(
    el("button", { type: "button", "aria-pressed": String(visibility === "open"), onclick: () => { visibility = "open"; paintVis(); }, text: "Открытое" }),
    el("button", { type: "button", "aria-pressed": String(visibility === "private"), onclick: () => { visibility = "private"; paintVis(); }, text: "Закрытое" }));
  paintVis();

  const picked = new Set();
  const fIds = acceptedFriendIds();
  const friendsBox = fIds.length ? el("div", { class: "field" },
    el("span", { class: "label", text: "Пригласить друзей сразу" }),
    el("div", { class: "pick-list" }, fIds.map(id => {
      const p = prof(id);
      const cb = el("input", { type: "checkbox", onchange: () => cb.checked ? picked.add(id) : picked.delete(id) });
      return el("label", { class: "pick-row" }, el("span", { class: "row" }, avatar(p, "sm"), el("span", { text: p.nick })), cb);
    }))) : null;

  modal("Создать лобби", [
    field("Название", name),
    el("div", { class: "field" }, el("span", { class: "label", text: "Доступ" }), visSeg,
      el("p", { class: "hint", text: "Открытое видят друзья на главной; закрытое — только приглашённые." })),
    friendsBox,
  ].filter(Boolean), "Создать", async () => {
    const v = name.value.trim();
    if (!v) throw new Error("Введите название лобби.");
    const id = await B.createLobby({ name: v, visibility });
    for (const friendId of picked) await B.inviteToLobby(id, friendId);
    snack("Лобби создано", "ok");
    openLobby(id);
  });
  setTimeout(() => name.focus(), 50);
}

function openInviteModal(lobby){
  const already = new Set([...(lobby.memberIds || []), ...(lobby.invitedIds || [])]);
  const candidates = acceptedFriendIds().filter(id => !already.has(id));
  if (!candidates.length) {
    return snack("Все ваши друзья уже в лобби или приглашены (либо добавьте друзей во вкладке «Друзья»)");
  }
  const picked = new Set();
  modal("Пригласить друзей", [
    el("div", { class: "pick-list" }, candidates.map(id => {
      const p = prof(id);
      const cb = el("input", { type: "checkbox", onchange: () => cb.checked ? picked.add(id) : picked.delete(id) });
      return el("label", { class: "pick-row" }, el("span", { class: "row" }, avatar(p, "sm"), el("span", { text: p.nick })), cb);
    })),
  ], "Отправить приглашения", async () => {
    if (!picked.size) throw new Error("Выберите хотя бы одного друга.");
    for (const id of picked) await B.inviteToLobby(lobby.id, id);
    snack("Приглашения отправлены", "ok");
  });
}

/* ================= экран открытого лобби ================= */
function openLobby(id){
  if (S.unsubLobby) S.unsubLobby();
  S.view = "lobby";
  S.lobbyId = id;
  S.lobby = null;
  history.replaceState(null, "", "/?lobby=" + encodeURIComponent(id));
  renderLobby();
  S.unsubLobby = B.watchLobby(id, async l => {
    S.lobby = l;
    if (l) await warmProfiles([l.host, ...(l.memberIds || []), ...(l.invitedIds || [])]);
    if (S.view === "lobby") renderLobby();
  });
}

function renderLobby(){
  const l = S.lobby;
  if (!l) {
    return $("#app").replaceChildren(el("main", { class: "center" }, el("div", { class: "card" },
      el("h2", { text: "Загружаем лобби…" }),
      el("p", { class: "muted", text: "Если лобби удалено, вернитесь к списку." }),
      el("button", { class: "btn soft block", onclick: () => { S.tab = "lobbies"; renderApp(); }, text: "← К списку лобби" }))));
  }

  const me = S.user.uid;
  const isMember = l.memberIds.includes(me);
  const isHost = l.host === me;

  // если открыли чужое лобби по прямой ссылке — предлагаем войти
  if (!isMember) {
    return $("#app").replaceChildren(el("main", { class: "center" }, el("div", { class: "card" },
      el("span", { class: "chip " + (l.visibility === "open" ? "open" : ""), text: l.visibility === "open" ? "Открытое лобби" : "Закрытое лобби" }),
      el("h1", { text: l.name }),
      el("p", { class: "muted", text: `Создатель: ${prof(l.host).nick} · ${plural(l.memberIds.length, "участник", "участника", "участников")}` }),
      el("button", { class: "btn primary block", onclick: async () => {
        try { await B.joinLobby(l.id); snack("Вы вошли в лобби", "ok"); }
        catch (x) { snack(x.message); }
      }, text: "Войти в лобби" }),
      el("button", { class: "btn soft block", onclick: () => { S.tab = "lobbies"; renderApp(); }, text: "← Назад" }))));
  }

  const head = el("header", { class: "lobby-head" },
    el("div", { class: "row" },
      el("button", { class: "btn soft sm", onclick: () => { S.tab = "lobbies"; renderApp(); }, text: "← Лобби" }),
      el("h2", { text: l.name }),
      el("span", { class: "chip " + (l.visibility === "open" ? "open" : ""), text: l.visibility === "open" ? "Открытое" : "Закрытое" })),
    el("div", { class: "row-wrap" },
      el("button", { class: "btn soft sm", onclick: () => openInviteModal(l), text: "+ Пригласить" }),
      el("button", { class: "btn soft sm", onclick: async () => {
        const url = location.origin + "/?lobby=" + encodeURIComponent(l.id);
        await copyText(url);
        snack("Ссылка на лобби скопирована", "ok");
      }, text: "Скопировать ссылку" }),
      isHost
        ? el("button", { class: "btn danger sm", onclick: () => confirmDeleteLobby(l), text: "Удалить" })
        : el("button", { class: "btn danger sm", onclick: async () => {
            try { await B.leaveLobby(l.id); snack("Вы вышли из лобби"); S.tab = "lobbies"; renderApp(); }
            catch (x) { snack(x.message); }
          }, text: "Выйти" })));

  const stage = el("section", { class: "stage" }, el("div", { class: "stage-inner" },
    el("div", { class: "stage-icon", text: "🎬" }),
    el("h2", { text: "Сцена видео" }),
    el("p", { text: "Плееры (YouTube, Rutube, VK Видео, свой файл) и синхронизация появятся на днях 5–6, а чат — на дне 7." })));

  const membersPanel = el("aside", { class: "side-panel" },
    el("h3", { text: `Участники (${l.memberIds.length})` }),
    el("div", { class: "list" }, l.memberIds.map(id => {
      const p = prof(id);
      return el("div", { class: "member-row" },
        el("div", { class: "person-info" }, avatar(p, "sm"), el("span", { class: "person-name", text: p.nick })),
        id === l.host ? el("span", { class: "chip host", text: "Создатель" }) : null);
    })),
    l.invitedIds.length ? [
      el("h3", { text: `Приглашены (${l.invitedIds.length})` }),
      el("div", { class: "list" }, l.invitedIds.map(id => {
        const p = prof(id);
        return el("div", { class: "member-row" },
          el("div", { class: "person-info" }, avatar(p, "sm"), el("span", { class: "person-name muted", text: p.nick })),
          el("span", { class: "hint", text: "ожидает" }));
      })),
    ] : null);

  $("#app").replaceChildren(el("div", { class: "shell" }, head, el("main", { class: "lobby-body" }, stage, membersPanel)));
}

function confirmDeleteLobby(l){
  modal("Удалить лобби?", [
    el("p", { class: "muted", text: `Лобби «${l.name}» будет удалено для всех участников.` }),
  ], "Удалить", async () => {
    await B.deleteLobby(l.id);
    snack("Лобби удалено");
    S.tab = "lobbies";
    renderApp();
  }, true);
}

/* ================= вкладка «Друзья» ================= */
function viewFriends(){
  const input = el("input", { class: "input", placeholder: "Ник или 6-символьный код друга" });
  const results = el("div", { class: "list" });
  const searchBtn = el("button", { class: "btn primary", text: "Найти" });

  const renderResults = list => {
    if (!list.length) return results.replaceChildren(el("p", { class: "hint", text: "Никого не нашли. Проверьте ник или 6-символьный код." }));
    results.replaceChildren(...list.map(p => {
      const req = S.friendReqs.find(r => (r.members || []).includes(p.uid));
      let action;
      if (req && req.status === "accepted") {
        action = el("span", { class: "chip open", text: "В друзьях" });
      } else if (req && req.from === S.user.uid) {
        action = el("span", { class: "chip", text: "Заявка отправлена" });
      } else if (req && req.to === S.user.uid) {
        action = el("button", { class: "btn primary sm", onclick: async () => {
          try { await B.acceptFriend(p.uid); snack("Теперь вы друзья!", "ok"); } catch (x) { snack(x.message); }
        }, text: "Принять" });
      } else {
        action = el("button", { class: "btn primary sm", onclick: async e => {
          e.target.disabled = true;
          try { await B.requestFriend(p.uid); snack("Заявка отправлена", "ok"); }
          catch (x) { snack(x.message); e.target.disabled = false; }
        }, text: "Добавить" });
      }
      return el("div", { class: "person" },
        el("div", { class: "person-info" }, avatar(p), el("div", null, el("div", { class: "person-name", text: p.nick }), el("div", { class: "hint", text: "Код: " + (p.code || "—") }))),
        action);
    }));
  };

  const searchForm = el("form", { class: "row", onsubmit: async e => {
    e.preventDefault();
    const q = input.value.trim();
    if (!q) return results.replaceChildren();
    searchBtn.disabled = true;
    try { renderResults(await B.searchUsers(q)); }
    catch (x) { snack(x.message); }
    finally { searchBtn.disabled = false; }
  } }, input, searchBtn);

  const inc = incomingReqs(), out = outgoingReqs(), friends = acceptedFriendIds();
  const sections = [
    el("section", { class: "section" },
      el("div", { class: "section-head" },
        el("h2", { text: "Найти друга" }),
        el("button", { class: "code", type: "button", onclick: async () => { await copyText(S.profile.code); snack("Ваш код скопирован", "ok"); } },
          "Ваш код: ", el("b", { text: S.profile.code }))),
      searchForm,
      results),
  ];

  if (inc.length) {
    sections.push(el("section", { class: "section" },
      el("h2", { text: `Входящие заявки (${inc.length})` }),
      el("div", { class: "list" }, inc.map(r => {
        const p = prof(r.from);
        return el("div", { class: "person" },
          el("div", { class: "person-info" }, avatar(p), el("div", { class: "person-name", text: p.nick })),
          el("div", { class: "row-wrap" },
            el("button", { class: "btn primary sm", onclick: async () => {
              try { await B.acceptFriend(r.from); snack("Заявка принята!", "ok"); } catch (x) { snack(x.message); }
            }, text: "Принять" }),
            el("button", { class: "btn soft sm", onclick: async () => {
              try { await B.removeFriend(r.from); snack("Заявка отклонена"); } catch (x) { snack(x.message); }
            }, text: "Отклонить" })));
      }))));
  }

  if (out.length) {
    sections.push(el("section", { class: "section" },
      el("h2", { text: `Исходящие заявки (${out.length})` }),
      el("div", { class: "list" }, out.map(r => {
        const p = prof(r.to);
        return el("div", { class: "person" },
          el("div", { class: "person-info" }, avatar(p), el("div", null, el("div", { class: "person-name", text: p.nick }), el("div", { class: "hint", text: "Ждёт ответа" }))),
          el("button", { class: "btn soft sm", onclick: async () => {
            try { await B.removeFriend(r.to); snack("Заявка отменена"); } catch (x) { snack(x.message); }
          }, text: "Отменить" }));
      }))));
  }

  sections.push(el("section", { class: "section" },
    el("h2", { text: `Мои друзья (${friends.length})` }),
    friends.length
      ? el("div", { class: "list" }, friends.map(id => {
          const p = prof(id);
          return el("div", { class: "person" },
            el("div", { class: "person-info" }, avatar(p), el("div", null, el("div", { class: "person-name", text: p.nick }), el("div", { class: "hint", text: "Код: " + (p.code || "—") }))),
            el("button", { class: "btn danger sm", onclick: () => confirmRemoveFriend(p), text: "Удалить" }));
        }))
      : el("div", { class: "empty" },
          el("h3", { text: "Список друзей пуст" }),
          el("p", { text: "Найдите друга по нику или продиктуйте ему свой 6-символьный код." }))));

  return sections;
}

function confirmRemoveFriend(p){
  modal("Удалить из друзей?", [
    el("p", { class: "muted", text: `${p.nick} перестанет видеть ваши открытые лобби.` }),
  ], "Удалить", async () => {
    await B.removeFriend(p.uid);
    snack("Удалён из друзей");
  }, true);
}

/* ================= вкладка «Профиль» ================= */
function viewProfile(){
  const p = S.profile;
  return el("div", { class: "profile-wrap" }, el("div", { class: "card" },
    avatar(p, "lg"),
    el("h1", { text: p.nick }),
    el("p", { class: "muted", text: S.user.email }),
    el("button", { class: "code", type: "button", onclick: async () => { await copyText(p.code); snack("Код скопирован", "ok"); } },
      "Ваш код для друзей: ", el("b", { text: p.code })),
    el("button", { class: "btn soft block", onclick: () => renderOnboarding(p), text: "Изменить имя и значок" }),
    el("button", { class: "btn soft block", onclick: openChangePassword, text: "Сменить пароль" }),
    el("button", { class: "btn soft block", onclick: () => B.logout(), text: "Выйти" }),
    el("button", { class: "btn danger block", onclick: openDelete, text: "Удалить аккаунт" })));
}

/* ================= модальные окна ================= */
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
