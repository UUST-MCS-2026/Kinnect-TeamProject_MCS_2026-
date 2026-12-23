/*
 * Kinnect — интерфейс (день 9).
 * Полноэкранный режим с чатом и всплывающими тостами, горячие клавиши (Пробел/K, стрелки, J/L, F, M, C, ?),
 * запоминание прогресса просмотра («Продолжить просмотр» и плашка «Продолжить с MM:SS?»),
 * а также исправления всех дефектов BUG-01..BUG-07 из отчёта дня 7.
 */
import { $, el, snack, copyText, plural, fmt, mb, rid, videoKey } from "./util.js";
import * as B from "./backend.js";
import { proxyBase } from "./proxy-config.js";
import {
  FilePlayer, YouTubePlayer, RutubePlayer, VKPlayer,
  SitePlayer, DesktopSitePlayer, ProxySitePlayer,
  nativeSiteSupported, desktopSiteSupported,
  parseLink, browserSupported, makeBrowser,
} from "./players.js";
import {
  jumboCount, stickerEl, stickerText, buildPicker, showReactionPop, closeReactionPop,
  findMentions, splitMentions, linkifyTimecodes,
} from "./chat-extras.js";

const EMOJI = ["🍿","🎬","🦉","🐙","🦊","🌙","🎧","🍕","🐈","🌵","🚀","🎈","🐼","🦄","🍉","⚡"];
const COLORS = ["#E8B23A","#E0483D","#1E9E6A","#3D6FB6","#8A55B0","#D9773A","#2AA5A0","#C2417F"];
const RATES = [0.5, 0.75, 1, 1.25, 1.5, 2];
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const DOMAIN_TYPOS = { "gmial.com": "gmail.com", "gmai.com": "gmail.com", "gamil.com": "gmail.com", "gmail.ru": "gmail.com",
  "yandx.ru": "yandex.ru", "yandex.ry": "yandex.ru", "mail.ry": "mail.ru", "mial.ru": "mail.ru" };
const proxyReady = () => !!(proxyBase && /^https?:\/\//i.test(proxyBase));
const canBrowse = () => browserSupported(proxyReady() ? proxyBase : "");

const S = {
  user: null, profile: null, clientId: rid(8), view: "", tab: "lobbies",
  friendReqs: [], lobbies: [], progress: new Map(), profiles: new Map(), localFiles: new Map(),
  lobbyId: null, lobby: null, unsubs: [],
  pendingLobbyId: new URLSearchParams(location.search).get("lobby") || "",
};

const L = {
  mounted: false, player: null, srcKey: null, videoEl: null, focusOnly: true,
  fullscreen: false, chatHidden: false, resumeShownFor: "", touchedAt: 0,
  peers: [], messages: [], sideTab: "chat", unread: 0, lastMsgId: "",
  replyTo: null, editingMsg: null, pickerOpen: false,
  unsubs: [], presenceTimer: 0, driftTimer: 0, uiTimer: 0, progTimer: 0, browser: null,
  lastRev: "", ignorePlay: false, ignorePause: false, ignoreSeek: false, ignoreRate: false, seekingUi: false,
};

B.init(onUser);
window.addEventListener("pagehide", () => { saveMyProgress(); if (S.lobbyId) B.clearPresence(S.lobbyId); });
document.addEventListener("visibilitychange", () => {
  if (S.view === "lobby" && S.lobbyId) { sendMyPresence(); if (document.hidden) saveMyProgress(); else applyState(false); }
});
document.addEventListener("fullscreenchange", () => {
  L.fullscreen = !!document.fullscreenElement;
  syncFullscreenClass();
});
document.addEventListener("keydown", onGlobalKey);

function stopRealtime(){ closeLobbyRuntime(); S.unsubs.forEach(f => f()); S.unsubs = []; S.friendReqs = []; S.lobbies = []; S.progress = new Map(); }

async function onUser(u){
  stopRealtime(); S.user = u;
  if (!u) return renderAuth("login");
  if (!u.emailVerified) return renderVerify();
  try { S.profile = await B.getProfile(u.uid, true); } catch (e) { return renderError(B.errorText(e)); }
  if (!S.profile) return renderOnboarding();
  S.profiles.set(u.uid, S.profile);
  startRealtime();
  if (S.pendingLobbyId) { const id = S.pendingLobbyId; S.pendingLobbyId = ""; return openLobby(id); }
  renderApp();
}

function startRealtime(){
  S.unsubs.push(
    B.watchFriendReqs(async list => { S.friendReqs = list; await warmProfiles(list.flatMap(r => r.members || [])); if (S.view === "app") renderApp(); }),
    B.watchLobbies(async list => { S.lobbies = list; await warmProfiles(list.flatMap(l => [l.host, ...(l.memberIds || [])])); if (S.view === "app") renderApp(); }),
    B.watchProgress(map => { S.progress = map; if (S.view === "app" && S.tab === "lobbies") renderApp(); }),
  );
}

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
const canControl = l => !!l && ((l.perms || "all") === "all" || l.host === S.user.uid);

function renderError(text){
  $("#app").replaceChildren(el("main", { class: "center" }, el("div", { class: "card" },
    el("h1", { text: "Не получилось загрузить данные" }), el("p", { class: "muted", text }),
    el("button", { class: "btn primary block", onclick: () => onUser(S.user), text: "Попробовать ещё раз" }))));
}
function avatar(p, size = ""){
  const cls = "ava" + (size ? " " + size : "");
  return p.photo ? el("img", { class: cls, src: p.photo, alt: "" })
    : el("span", { class: cls, style: "background:" + (p.color || "#5E7176"), text: p.emoji || "🎬" });
}

/* ================= вход, подтверждение, профиль ================= */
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
  const tabs = el("div", { class: "seg" },
    el("button", { type: "button", "aria-pressed": String(mode === "login"), onclick: () => renderAuth("login"), text: "Вход" }),
    el("button", { type: "button", "aria-pressed": String(mode === "register"), onclick: () => renderAuth("register"), text: "Регистрация" }));
  const email = el("input", { class: "input", type: "email", placeholder: "you@example.com", autocomplete: "email" });
  const typo = el("p", { class: "hint" }), err = el("p", { class: "err", role: "alert" });
  email.addEventListener("blur", () => {
    const [u, d] = email.value.trim().split("@"), fix = d && DOMAIN_TYPOS[d.toLowerCase()];
    typo.replaceChildren();
    if (fix) typo.append("Возможно, вы имели в виду ", el("button", { type: "button", class: "link", onclick: () => { email.value = u + "@" + fix; typo.replaceChildren(); }, text: u + "@" + fix }), "?");
  });
  if (mode === "reset") {
    const info = el("p", { class: "hint" }), btn = el("button", { class: "btn primary block", text: "Отправить ссылку" });
    return paintAuth("Восстановление пароля", "Пришлём на почту ссылку для нового пароля.", null,
      el("form", { onsubmit: async e => {
        e.preventDefault(); err.textContent = ""; info.textContent = "";
        if (!EMAIL_RE.test(email.value.trim())) return (err.textContent = "Проверьте адрес почты.");
        btn.disabled = true;
        try { await B.resetPassword(email.value.trim()); info.className = "hint good"; info.textContent = "Если аккаунт с этой почтой есть, мы отправили письмо. Проверьте «Спам»."; }
        catch (x) { err.textContent = x.message; }
        btn.disabled = false;
      } }, field("Почта", email), typo, err, info, btn, el("button", { type: "button", class: "link", onclick: () => renderAuth("login"), text: "← Вернуться ко входу" })), email);
  }
  const pw = pwField("Пароль", mode === "login" ? "current-password" : "new-password");
  const pw2 = mode === "register" ? pwField("Повторите пароль", "new-password") : null;
  const rules = mode === "register" ? el("ul", { class: "rules" }, el("li", { text: "от 8 символов" }), el("li", { text: "есть буквы" }), el("li", { text: "есть цифры" })) : null;
  const match = mode === "register" ? el("p", { class: "hint" }) : null;
  if (mode === "register") {
    const upd = () => {
      const c = pwChecks(pw.input.value);
      [c.len, c.letter, c.digit].forEach((ok, i) => rules.children[i].classList.toggle("ok", ok));
      const b = pw2.input.value; match.className = "hint" + (b ? (b === pw.input.value ? " good" : " bad") : "");
      match.textContent = b ? (b === pw.input.value ? "✓ Пароли совпадают" : "Пароли не совпадают") : "";
    };
    pw.input.addEventListener("input", upd); pw2.input.addEventListener("input", upd);
  }
  const btn = el("button", { class: "btn primary block", text: mode === "login" ? "Войти" : "Создать аккаунт" });
  const form = el("form", { onsubmit: async e => {
    e.preventDefault(); err.textContent = "";
    const mail = email.value.trim(); if (!EMAIL_RE.test(mail)) return (err.textContent = "Проверьте адрес почты.");
    if (mode === "register") {
      const c = pwChecks(pw.input.value);
      if (!(c.len && c.letter && c.digit)) return (err.textContent = "Пароль: не короче 8 символов, с буквами и цифрами.");
      if (pw.input.value !== pw2.input.value) return (err.textContent = "Пароли не совпадают.");
    } else if (!pw.input.value) return (err.textContent = "Введите пароль.");
    btn.disabled = true;
    try { await (mode === "login" ? B.login : B.register)(mail, pw.input.value); } catch (x) { err.textContent = x.message; btn.disabled = false; }
  } }, field("Почта", email), typo, field("Пароль", pw.node), rules, pw2 ? field("Повторите пароль", pw2.node) : null, match, err, btn,
    mode === "login" ? el("button", { type: "button", class: "link", onclick: () => renderAuth("reset"), text: "Забыли пароль?" }) : null);
  paintAuth(mode === "login" ? "С возвращением" : "Создать аккаунт", mode === "login" ? "Войдите, чтобы присоединиться к просмотру." : "Пришлём письмо для подтверждения почты.", tabs, form, email);
}

function paintAuth(title, sub, tabs, form, focus){
  $("#app").replaceChildren(el("div", { class: "auth" },
    el("section", { class: "auth-art" }, el("div", { class: "brand", text: "Kinnect" }),
      el("div", null, el("h1", { text: "Смотрите фильмы и сериалы вместе с друзьями" }),
        el("ul", null,
          el("li", { text: "Общая пауза и перемотка — на одной секунде у всех" }),
          el("li", { text: "YouTube, Rutube, VK Видео, любые сайты и свои файлы" }),
          el("li", { text: "Чат рядом с плеером, стикеры, реакции, таймкоды и прогресс" }))),
      el("p", { class: "small", text: "Работает в браузере, на Android и на компьютере" })),
    el("main", { class: "auth-side" }, el("div", { class: "card" },
      el("div", { class: "brand mobile", text: "Kinnect" }), tabs, el("h2", { text: title }), el("p", { class: "muted", text: sub }), form))));
  focus && focus.focus();
}

function renderVerify(){
  S.view = "verify";
  const status = el("p", { class: "hint" }), check = el("button", { class: "btn primary block", text: "Я подтвердил почту" }), resend = el("button", { class: "btn soft block", text: "Отправить письмо ещё раз" });
  const tick = async silent => {
    check.disabled = true;
    try { const u = await B.refreshUser(); if (u && u.emailVerified) return onUser(u); if (!silent) { status.className = "hint bad"; status.textContent = "Почта пока не подтверждена."; } }
    catch (x) { if (!silent) { status.className = "hint bad"; status.textContent = x.message; } }
    check.disabled = false;
  };
  check.addEventListener("click", () => tick(false));
  resend.addEventListener("click", async () => {
    resend.disabled = true;
    try { await B.resendVerification(); snack("Письмо отправлено ещё раз", "ok"); } catch (x) { status.className = "hint bad"; status.textContent = x.message; }
    let sec = 60;
    const iv = setInterval(() => { if (S.view !== "verify") return clearInterval(iv); resend.textContent = --sec > 0 ? `Отправить ещё раз (${sec} с)` : "Отправить письмо ещё раз"; if (sec <= 0) { clearInterval(iv); resend.disabled = false; } }, 1000);
  });
  window.addEventListener("focus", () => { if (S.view === "verify") tick(true); });
  $("#app").replaceChildren(el("main", { class: "center" }, el("div", { class: "card" },
    el("div", { class: "envelope", text: "✉️" }), el("h1", { text: "Подтвердите почту" }),
    el("p", { class: "muted" }, "Мы отправили письмо на ", el("b", { text: S.user.email })),
    el("ol", { class: "steps" }, el("li", { text: "Откройте почту (проверьте «Спам»)." }), el("li", { text: "Нажмите на ссылку в письме." }), el("li", { text: "Вернитесь сюда и нажмите кнопку ниже." })),
    status, check, resend, el("button", { class: "link", onclick: () => B.logout(), text: "Выйти и указать другую почту" }))));
}

function pickers(st, onChange){
  const em = el("div", { class: "choices" }), cl = el("div", { class: "choices" });
  const paint = () => {
    em.replaceChildren(...EMOJI.map(e => el("button", { type: "button", class: "choice", "aria-pressed": String(st.emoji === e), onclick: () => { st.emoji = e; paint(); onChange(); }, text: e })));
    cl.replaceChildren(...COLORS.map(c => el("button", { type: "button", class: "choice swatch", style: "background:" + c, "aria-pressed": String(st.color === c), "aria-label": c, onclick: () => { st.color = c; paint(); onChange(); } })));
  };
  paint(); return [field("Значок", em), field("Цвет", cl)];
}

function renderOnboarding(existing){
  S.view = "onboarding";
  const st = existing ? { ...existing } : { nick: "", emoji: EMOJI[0], color: COLORS[0], photo: "" };
  const pv = el("div", { class: "preview" }), nick = el("input", { class: "input", value: st.nick, maxlength: "32", placeholder: "Как вас звать в лобби?" });
  const paintPv = () => pv.replaceChildren(avatar(st), el("div", null, el("b", { text: nick.value.trim() || "Ваше имя" }), el("div", { class: "hint", text: "Так вы выглядите в списке друзей и чате" })));
  nick.addEventListener("input", paintPv); paintPv();
  const err = el("p", { class: "err", role: "alert" }), btn = el("button", { class: "btn primary block", text: existing ? "Сохранить" : "Готово" });
  $("#app").replaceChildren(el("main", { class: "center" }, el("div", { class: "card left" },
    el("h1", { text: existing ? "Изменить профиль" : "Добро пожаловать в Kinnect" }), pv,
    el("form", { onsubmit: async e => {
      e.preventDefault(); err.textContent = ""; const v = nick.value.trim(); if (v.length < 2) return (err.textContent = "Имя должно быть не короче 2 символов.");
      btn.disabled = true;
      try { await B.saveProfile({ ...st, nick: v }, !!existing); S.profile = await B.getProfile(S.user.uid, true); S.profiles.set(S.user.uid, S.profile); if (existing) { snack("Профиль обновлён", "ok"); S.tab = "profile"; renderApp(); } else onUser(S.user); }
      catch (x) { err.textContent = x.message; btn.disabled = false; }
    } }, field("Имя", nick), ...pickers(st, paintPv), err, btn),
    existing ? el("button", { class: "link", onclick: () => { S.tab = "profile"; renderApp(); }, text: "← Назад" }) : null)));
}

/* ================= главная оболочка и «Продолжить просмотр» ================= */
function renderApp(){
  closeLobbyRuntime(); S.view = "app";
  if (location.search.includes("lobby=")) history.replaceState(null, "", "/");
  const reqCount = incomingReqs().length;
  const invCount = S.lobbies.filter(l => !(l.memberIds || []).includes(S.user.uid) && (l.invitedIds || []).includes(S.user.uid)).length;
  const navBtn = (id, label, icon, count) => el("button", { type: "button", "aria-current": S.tab === id ? "page" : null, onclick: () => { S.tab = id; renderApp(); } },
    icon ? el("span", { text: icon }) : null, el("span", { text: label }), count ? el("span", { class: "badge", text: String(count) }) : null);
  const topbar = el("header", { class: "topbar" },
    el("div", { class: "row" }, el("div", { class: "brand accent", text: "Kinnect" }),
      el("nav", { class: "nav" }, navBtn("lobbies", "Лобби", "", invCount), navBtn("friends", "Друзья", "", reqCount), navBtn("profile", "Профиль", "", 0))),
    el("button", { class: "btn primary sm", onclick: openCreateLobby, text: "+ Создать лобби" }));
  const bottomNav = el("nav", { class: "bottom-nav" }, navBtn("lobbies", "Лобби", "🎬", invCount), navBtn("friends", "Друзья", "👥", reqCount), navBtn("profile", "Профиль", "👤", 0));
  const body = S.tab === "lobbies" ? viewLobbies() : S.tab === "friends" ? viewFriends() : viewProfile();
  $("#app").replaceChildren(el("div", { class: "shell" }, topbar, el("main", { class: "page" }, body), bottomNav));
}

function viewLobbies(){
  const me = S.user.uid, friendsSet = new Set(acceptedFriendIds());
  const invites = S.lobbies.filter(l => !l.memberIds.includes(me) && l.invitedIds.includes(me));
  const mine = S.lobbies.filter(l => l.memberIds.includes(me));
  const openFriends = S.lobbies.filter(l => !l.memberIds.includes(me) && !l.invitedIds.includes(me) && l.visibility === "open" && friendsSet.has(l.host));
  const resume = [...S.progress.values()].filter(p => !p.hidden && !p.done && p.pos >= 15).sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 6);

  const sections = [];
  if (resume.length) {
    sections.push(el("section", { class: "section" },
      el("div", { class: "section-head" }, el("h2", { text: "Продолжить просмотр" })),
      el("div", { class: "grid" }, resume.map(item => {
        const pct = item.duration > 0 ? Math.min(100, Math.round(item.pos / item.duration * 100)) : 0;
        const hasLobby = item.lobbyId && S.lobbies.some(l => l.id === item.lobbyId);
        return el("article", { class: "tile" },
          el("div", { class: "row-between" }, el("h3", { text: item.title + (item.episode ? " · " + item.episode : "") }),
            el("button", { type: "button", class: "btn ghost sm", title: "Скрыть", onclick: () => B.hideProgress(item.key, true).catch(x => snack(x.message)), text: "✕" })),
          el("p", { class: "hint", text: `Остановились на ${fmt(item.pos)}${item.duration ? " из " + fmt(item.duration) : ""}` }),
          item.duration > 0 ? el("div", { class: "prog-bar" }, el("div", { class: "prog-fill", style: `width:${pct}%` })) : null,
          hasLobby ? el("button", { class: "btn soft sm", onclick: () => openLobby(item.lobbyId), text: "Открыть лобби" }) : null);
      }))));
  }
  if (invites.length) sections.push(el("section", { class: "section" }, el("div", { class: "section-head" }, el("h2", { text: `Приглашения (${invites.length})` })), el("div", { class: "grid" }, invites.map(l => lobbyTile(l, "invite")))));
  sections.push(el("section", { class: "section" },
    el("div", { class: "section-head" }, el("h2", { text: "Мои лобби" }), el("button", { class: "btn soft sm", onclick: openCreateLobby, text: "+ Новое лобби" })),
    mine.length ? el("div", { class: "grid" }, mine.map(l => lobbyTile(l, "mine")))
      : el("div", { class: "empty" }, el("h3", { text: "Пока нет лобби" }), el("p", { text: "Создайте комнату для совместного просмотра и пригласите друзей." }), el("button", { class: "btn primary", onclick: openCreateLobby, text: "Создать лобби" }))));
  if (openFriends.length) sections.push(el("section", { class: "section" }, el("div", { class: "section-head" }, el("h2", { text: "Открытые лобби друзей" })), el("div", { class: "grid" }, openFriends.map(l => lobbyTile(l, "open")))));
  return sections;
}

function lobbyTile(l, mode){
  const host = prof(l.host), members = (l.memberIds || []).slice(0, 5).map(id => avatar(prof(id), "sm"));
  const live = l.state && l.state.playing && l.video;
  const badge = el("span", { class: "chip " + (live || l.visibility === "open" ? "open" : ""), text: live ? "▶ Идёт просмотр" : l.visibility === "open" ? "Открытое" : "Закрытое" });
  const nowWatching = l.video ? `Смотрят: ${l.video.title}${l.video.episode ? " · " + l.video.episode : ""}` : `Создатель: ${host.nick}`;
  let actions;
  if (mode === "invite") actions = el("div", { class: "row-wrap" },
    el("button", { class: "btn primary sm", onclick: async () => { try { await B.joinLobby(l.id); snack("Вы вошли в лобби", "ok"); openLobby(l.id); } catch (x) { snack(x.message); } }, text: "Войти" }),
    el("button", { class: "btn soft sm", onclick: async () => { try { await B.declineInvite(l.id); snack("Приглашение отклонено"); } catch (x) { snack(x.message); } }, text: "Отклонить" }));
  else if (mode === "open") actions = el("button", { class: "btn primary sm", onclick: async () => { try { await B.joinLobby(l.id); snack("Вы вошли в лобби", "ok"); openLobby(l.id); } catch (x) { snack(x.message); } }, text: "Присоединиться" });
  else actions = el("div", { class: "row-wrap" }, el("button", { class: "btn primary sm", onclick: () => openLobby(l.id), text: "Открыть" }), el("button", { class: "btn soft sm", onclick: () => openInviteModal(l), text: "Пригласить" }));
  return el("article", { class: "tile" + (mode === "invite" ? " invite" : "") },
    el("div", { class: "row-between" }, el("h3", { text: l.name }), badge),
    el("p", { class: "hint", text: `${nowWatching} · ${plural(l.memberIds.length, "участник", "участника", "участников")}` }),
    el("div", { class: "row-between" }, el("div", { class: "avas" }, members), actions));
}

function openCreateLobby(){
  const name = el("input", { class: "input", maxlength: "60", placeholder: "Например, Вечерний фильм" });
  let visibility = "open"; const visSeg = el("div", { class: "seg" });
  const paintVis = () => visSeg.replaceChildren(
    el("button", { type: "button", "aria-pressed": String(visibility === "open"), onclick: () => { visibility = "open"; paintVis(); }, text: "Открытое" }),
    el("button", { type: "button", "aria-pressed": String(visibility === "private"), onclick: () => { visibility = "private"; paintVis(); }, text: "Закрытое" }));
  paintVis();
  const picked = new Set(), fIds = acceptedFriendIds();
  const friendsBox = fIds.length ? el("div", { class: "field" }, el("span", { class: "label", text: "Пригласить друзей сразу" }),
    el("div", { class: "pick-list" }, fIds.map(id => {
      const p = prof(id), cb = el("input", { type: "checkbox", onchange: () => cb.checked ? picked.add(id) : picked.delete(id) });
      return el("label", { class: "pick-row" }, el("span", { class: "row" }, avatar(p, "sm"), el("span", { text: p.nick })), cb);
    }))) : null;
  modal("Создать лобби", [field("Название", name), el("div", { class: "field" }, el("span", { class: "label", text: "Доступ" }), visSeg), friendsBox].filter(Boolean),
    "Создать", async () => {
      const v = name.value.trim(); if (!v) throw new Error("Введите название лобби.");
      const id = await B.createLobby({ name: v, visibility });
      for (const friendId of picked) await B.inviteToLobby(id, friendId);
      snack("Лобби создано", "ok"); openLobby(id);
    });
  setTimeout(() => name.focus(), 50);
}

function openInviteModal(lobby){
  const already = new Set([...(lobby.memberIds || []), ...(lobby.invitedIds || [])]);
  const candidates = acceptedFriendIds().filter(id => !already.has(id));
  if (!candidates.length) return snack("Все ваши друзья уже в лобби или приглашены");
  const picked = new Set();
  modal("Пригласить друзей", [el("div", { class: "pick-list" }, candidates.map(id => {
    const p = prof(id), cb = el("input", { type: "checkbox", onchange: () => cb.checked ? picked.add(id) : picked.delete(id) });
    return el("label", { class: "pick-row" }, el("span", { class: "row" }, avatar(p, "sm"), el("span", { text: p.nick })), cb);
  }))], "Отправить приглашения", async () => {
    if (!picked.size) throw new Error("Выберите хотя бы одного друга.");
    for (const id of picked) await B.inviteToLobby(lobby.id, id);
    snack("Приглашения отправлены", "ok");
  });
}

/* ================= полноэкранный режим, тосты и горячие клавиши ================= */
function syncFullscreenClass(){
  const sh = $("#lobbyShell");
  if (!sh) return;
  sh.classList.toggle("lobby-fs", L.fullscreen);
  sh.classList.toggle("chat-hidden", L.fullscreen && L.chatHidden);
  const fsBtn = $("#fsBtn");
  if (fsBtn) fsBtn.textContent = L.fullscreen ? "🗗 Выйти" : "⛶ Весь экран";
  const chatToggle = $("#fsChatBtn");
  if (chatToggle) chatToggle.hidden = !L.fullscreen;
}

function toggleFullscreen(){
  if (L.player && L.player.fullscreen) {
    L.fullscreen = !L.fullscreen;
    L.player.fullscreen(L.fullscreen);
    syncFullscreenClass();
    return;
  }
  const sh = $("#lobbyShell");
  if (!sh) return;
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  else sh.requestFullscreen ? sh.requestFullscreen().catch(() => { L.fullscreen = !L.fullscreen; syncFullscreenClass(); }) : (L.fullscreen = !L.fullscreen, syncFullscreenClass());
}

function pushFsToast(who, text){
  if (!L.fullscreen) return;
  if (L.player && L.player.toast) return L.player.toast(who, text);
  if (!L.chatHidden) return;
  const box = $("#fsToasts"); if (!box) return;
  const t = el("div", { class: "fs-toast" }, el("b", { text: who + ": " }), text);
  box.append(t);
  setTimeout(() => t.remove(), 4500);
}

/** Глобальные горячие клавиши в лобби (BUG-05) — не перехватываются при наборе в полях ввода */
function onGlobalKey(e){
  if (S.view !== "lobby" || !L.mounted || L.browser || document.querySelector("dialog[open]")) return;
  const tag = (e.target && e.target.tagName) || "";
  if (/^(INPUT|TEXTAREA|SELECT)$/.test(tag) || (e.target && e.target.isContentEditable)) return;
  if (e.ctrlKey || e.metaKey || e.altKey) return;

  const p = L.player;
  const k = e.key.toLowerCase();
  if (e.code === "Space" || k === "k" || k === "л") {
    if (!p || !p.ready) return;
    e.preventDefault();
    if (p.paused) { L.ignorePlay = true; Promise.resolve(p.play()).catch(() => {}); pushMyState("play", { playing: true }); }
    else { L.ignorePause = true; p.pause(); pushMyState("pause", { playing: false }); }
  } else if (e.key === "ArrowLeft" || k === "j" || k === "о") {
    if (!p || !p.ready) return;
    e.preventDefault();
    const step = e.key === "ArrowLeft" ? (e.shiftKey ? 15 : 5) : 10;
    seekAllTo(Math.max(0, (p.currentTime || 0) - step));
  } else if (e.key === "ArrowRight" || k === "l" || k === "д") {
    if (!p || !p.ready) return;
    e.preventDefault();
    const step = e.key === "ArrowRight" ? (e.shiftKey ? 15 : 5) : 10;
    const max = p.duration || 1e9;
    seekAllTo(Math.min(max, (p.currentTime || 0) + step));
  } else if (k === "f" || k === "а") {
    e.preventDefault(); toggleFullscreen();
  } else if (k === "c" || k === "с") {
    if (L.fullscreen) { e.preventDefault(); L.chatHidden = !L.chatHidden; syncFullscreenClass(); }
  } else if (k === "m" || k === "ь") {
    if (L.videoEl && !L.videoEl.hidden) { e.preventDefault(); L.videoEl.muted = !L.videoEl.muted; snack(L.videoEl.muted ? "Звук выключен" : "Звук включён"); }
  } else if (e.key === "?") {
    e.preventDefault(); openShortcutsModal();
  }
}

function openShortcutsModal(){
  const items = [
    ["Пробел / K", "Пуск / пауза у всех"],
    ["← / →", "Перемотка на ±5 с (с Shift — ±15 с)"],
    ["J / L", "Перемотка на ±10 с"],
    ["F", "Полноэкранный режим"],
    ["C", "Показать / скрыть чат в полном экране"],
    ["M", "Выключить / включить звук"],
    ["?", "Открыть эту подсказку"],
  ];
  modal("Горячие клавиши", [
    el("div", { class: "keys-table" }, items.map(([k, d]) =>
      el("div", { class: "keys-row" }, el("span", { text: d }), el("kbd", { text: k })))),
  ], "Понятно", async () => {});
}

/* ================= сохранение прогресса просмотра (BUG-06) ================= */
function saveMyProgress(){
  const l = S.lobby, p = L.player;
  if (!l || !l.video || !l.video.key || !p || !p.ready) return;
  const pos = Math.floor(p.currentTime || 0);
  if (pos < 10) return;
  const dur = Math.floor(p.duration || l.video.duration || 0);
  const done = dur > 120 && dur - pos < 60;
  B.saveProgress(l.video.key, { pos, duration: dur, title: l.video.title, episode: l.video.episode || "", done, lobbyId: l.id });
}

function maybeOfferResume(){
  const l = S.lobby, p = L.player;
  if (!l || !l.video || !l.video.key || !p || !p.ready || !canControl(l)) return;
  if (L.resumeShownFor === l.video.key) return;
  const saved = S.progress.get(l.video.key);
  if (!saved || saved.done || saved.pos < 20) return;
  if ((p.currentTime || 0) > 20) return;
  L.resumeShownFor = l.video.key;
  showPill(`Вы остановились на ${fmt(saved.pos)}.`, `Продолжить с ${fmt(saved.pos)}`, () => seekAllTo(saved.pos));
}

/* ================= синхронизация ================= */
function expected(st){ return !st ? 0 : Math.max(0, (st.pos || 0) + (st.playing && st.at ? (B.serverNow() - st.at) / 1000 * (st.rate || 1) : 0)); }
function showPill(text, btnText, onBtn){
  const pill = $("#pill"); if (!pill) return;
  pill.hidden = false;
  pill.replaceChildren(el("span", { text }),
    btnText ? el("button", { type: "button", class: "btn primary sm", onclick: () => { pill.hidden = true; onBtn && onBtn(); }, text: btnText }) : null,
    el("button", { type: "button", class: "btn ghost sm", style: "color:#fff", onclick: () => { pill.hidden = true; }, text: "✕" }));
}
function hidePill(){ const pill = $("#pill"); if (pill) pill.hidden = true; }

function applyState(force = false){
  const l = S.lobby, p = L.player;
  if (!l || !l.state || !p || !p.ready || !l.state.at) return;
  const st = l.state, rate = st.rate || 1;
  if (typeof p.rate === "number" && Math.abs(p.rate - rate) > 0.01) { if (p instanceof FilePlayer) L.ignoreRate = true; p.rate = rate; }
  let target = expected(st);
  if (p.duration > 0) target = Math.min(target, Math.max(0, p.duration - 0.5));
  if (Math.abs((p.currentTime || 0) - target) > (force ? 0.5 : 1.2)) { L.ignoreSeek = true; p.currentTime = target; }
  if (st.playing && p.paused) {
    L.ignorePlay = true;
    Promise.resolve(p.play()).then(hidePill).catch(() => {
      L.ignorePlay = false;
      showPill("Браузер заблокировал автозапуск видео.", "Смотреть вместе", () => { L.ignorePlay = true; Promise.resolve(p.play()).catch(() => {}); applyState(true); });
    });
  } else if (!st.playing && !p.paused) { L.ignorePause = true; p.pause(); hidePill(); }
  paintSyncUi();
}

async function pushMyState(kind, custom = {}){
  const l = S.lobby, p = L.player;
  if (!l || !p || !p.ready) return;
  if (!canControl(l)) { snack(`Управляет только создатель — ${prof(l.host).nick}`); applyState(true); return; }
  const playing = custom.playing !== undefined ? !!custom.playing : !p.paused;
  const pos = custom.pos !== undefined ? custom.pos : (p.currentTime || 0);
  const rate = custom.rate !== undefined ? custom.rate : (p.rate || 1);
  const rev = S.clientId + "-" + Date.now();
  L.lastRev = rev;
  l.state = { playing, pos, rate, at: B.serverNow(), by: S.clientId, uid: S.user.uid, kind, rev };
  paintSyncUi();
  if (!playing) saveMyProgress();
  try { await B.pushState(l.id, { playing, pos, rate, clientId: S.clientId, kind, rev }); sendMyPresence(); } catch (x) { snack(x.message); }
}

function seekAllTo(sec){
  const l = S.lobby, p = L.player;
  if (!l || !p || !p.ready) return snack("Сначала запустите видео");
  if (!canControl(l)) return snack(`Перематывать может только создатель — ${prof(l.host).nick}`);
  L.ignoreSeek = true; p.currentTime = sec; pushMyState("seek", { pos: sec });
}

/* ================= лобби, плееры и чат ================= */
const srcKeyOf = v => !v ? "none" : v.kind + "|" + (v.url || v.key || v.fileName || "");

function setPlayer(p){
  if (L.player) { saveMyProgress(); try { L.player.destroy(); } catch {} }
  L.player = p; L.focusOnly = true;
  L.ignorePlay = L.ignorePause = L.ignoreSeek = L.ignoreRate = false;
  if (!p) return;
  p.addEventListener("loadedmetadata", () => {
    const l = S.lobby;
    if (l && l.video && p.duration > 0 && !l.video.duration) B.setDuration(l.id, p.duration).catch(() => {});
    applyState(true); sendMyPresence(); maybeOfferResume();
  });
  p.addEventListener("play", () => { if (L.ignorePlay) { L.ignorePlay = false; return; } pushMyState("play", { playing: true }); });
  p.addEventListener("pause", () => { if (L.ignorePause) { L.ignorePause = false; return; } if (!p.ended) pushMyState("pause", { playing: false }); });
  p.addEventListener("seeked", () => { if (L.ignoreSeek) { L.ignoreSeek = false; return; } pushMyState("seek", { pos: p.currentTime }); });
  p.addEventListener("ratechange", () => { if (L.ignoreRate) { L.ignoreRate = false; return; } pushMyState("rate", { rate: p.rate }); });
  p.addEventListener("fs-exit", () => { L.fullscreen = false; syncFullscreenClass(); });
  p.addEventListener("novideo", () => showPill("На странице пока не видно видео — нажмите на плеер на сайте, и Kinnect подхватит синхронизацию."));
  p.addEventListener("error", e => showPlayerError(e.detail));
}

function closeBrowser(){ if (!L.browser) return; const b = L.browser; L.browser = null; b.engine.destroy(); b.view.remove(); if (S.view === "lobby") { L.srcKey = null; updateLobby(); } }
function closePicker(){ const p = $("#pickerPop"); if (p) { p.hidden = true; p.replaceChildren(); } L.pickerOpen = false; }

function closeLobbyRuntime(){
  saveMyProgress();
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  if (L.browser) { const b = L.browser; L.browser = null; b.engine.destroy(); b.view.remove(); }
  closeReactionPop(); closePicker();
  clearInterval(L.presenceTimer); L.presenceTimer = 0;
  clearInterval(L.driftTimer); L.driftTimer = 0;
  clearInterval(L.uiTimer); L.uiTimer = 0;
  clearInterval(L.progTimer); L.progTimer = 0;
  // BUG-07: освобождаем все временные blob: URL файлов этого лобби
  if (S.lobbyId) {
    const prefix = S.lobbyId + "|";
    for (const [k, v] of S.localFiles) if (k.startsWith(prefix)) { URL.revokeObjectURL(v.url); S.localFiles.delete(k); }
    B.clearPresence(S.lobbyId);
  }
  L.unsubs.forEach(f => f()); L.unsubs = [];
  setPlayer(null);
  L.mounted = false; L.srcKey = null; L.videoEl = null; L.peers = []; L.messages = [];
  L.fullscreen = false; L.chatHidden = false; L.resumeShownFor = ""; L.unread = 0; L.lastMsgId = "";
  L.replyTo = null; L.editingMsg = null; L.lastRev = "";
  S.lobby = null; S.lobbyId = null;
}

function sendMyPresence(){
  if (!S.lobbyId || !S.lobby || !S.lobby.memberIds.includes(S.user.uid)) return;
  const p = L.player;
  B.setPresence(S.lobbyId, { t: p && p.ready ? p.currentTime : 0, playing: !!(p && p.ready && !p.paused), buf: !!(p && p.buffering), away: document.hidden });
  if (B.serverNow() - (S.lobby.activeAt || 0) > B.LOBBY_TOUCH_MS && Date.now() - L.touchedAt > 60000) {
    L.touchedAt = Date.now(); B.touchLobby(S.lobbyId);
  }
}

function openLobby(id){
  closeLobbyRuntime(); S.view = "lobby"; S.lobbyId = id;
  history.replaceState(null, "", "/?lobby=" + encodeURIComponent(id));
  renderLobbyLoading();
  L.unsubs.push(B.watchLobby(id, async l => {
    S.lobby = l;
    if (l) await warmProfiles([l.host, ...(l.memberIds || []), ...(l.invitedIds || []), l.state && l.state.uid].filter(Boolean));
    if (S.view === "lobby") updateLobby();
  }));
}

function startLobbyStreams(id){
  if (L.presenceTimer) return;
  L.unsubs.push(
    B.watchPresence(id, async peers => { L.peers = peers; await warmProfiles(peers.map(p => p.userId)); if (S.view === "lobby" && L.mounted) renderSide(); }),
    B.watchMessages(id, async msgs => {
      const prevLast = L.lastMsgId;
      const last = msgs[msgs.length - 1];
      if (prevLast && last && last.id !== prevLast) {
        if (L.sideTab !== "chat") L.unread++;
        if (last.by !== S.user.uid) pushFsToast(prof(last.by).nick, last.kind === "sticker" ? stickerText(last.text) : last.text);
      }
      L.lastMsgId = last ? last.id : "";
      L.messages = msgs;
      await warmProfiles(msgs.flatMap(m => [m.by, m.replyTo && m.replyTo.by, ...Object.keys(m.r || {})]).filter(Boolean));
      if (S.view === "lobby" && L.mounted) renderSide();
    }),
  );
  sendMyPresence();
  L.presenceTimer = setInterval(sendMyPresence, 30000);
  L.progTimer = setInterval(saveMyProgress, 15000);
  L.driftTimer = setInterval(() => {
    const l = S.lobby, p = L.player;
    if (!l || !l.state || !p || !p.ready || L.seekingUi) return;
    if (l.state.playing && !p.paused && Math.abs(p.currentTime - expected(l.state)) > 1.5) applyState(false);
  }, 2000);
  L.uiTimer = setInterval(paintSyncUi, 500);
}

function renderLobbyLoading(){
  $("#app").replaceChildren(el("main", { class: "center" }, el("div", { class: "card" },
    el("h2", { text: "Загружаем лобби…" }), el("p", { class: "muted", text: "Если лобби удалено, вернитесь к списку." }),
    el("button", { class: "btn soft block", onclick: () => { S.tab = "lobbies"; renderApp(); }, text: "← К списку лобби" }))));
}

function mountLobby(){
  L.mounted = true;
  const videoEl = el("video", { controls: true, playsinline: true, hidden: true });
  L.videoEl = videoEl;

  const playBtn = el("button", { type: "button", class: "btn primary sm", id: "playBtn", text: "▶ Пуск", onclick: () => {
    const p = L.player; if (!p || !p.ready) return;
    if (p.paused) { L.ignorePlay = true; Promise.resolve(p.play()).catch(() => {}); pushMyState("play", { playing: true }); }
    else { L.ignorePause = true; p.pause(); pushMyState("pause", { playing: false }); }
  } });
  const seek = el("input", { type: "range", class: "seek", id: "seek", min: "0", max: "100", value: "0", step: "1" });
  seek.addEventListener("pointerdown", () => { L.seekingUi = true; });
  seek.addEventListener("input", () => { const t = $("#timeTxt"); if (t && L.player) t.textContent = `${fmt(seek.value)} / ${fmt(L.player.duration || S.lobby?.video?.duration || 0)}`; });
  seek.addEventListener("change", () => { L.seekingUi = false; const p = L.player; if (!p || !p.ready) return; const pos = Number(seek.value); L.ignoreSeek = true; p.currentTime = pos; pushMyState("seek", { pos }); });
  const rateSel = el("select", { class: "select", id: "rateSel", onchange: () => {
    const p = L.player; if (!p || !p.ready) return;
    const rate = Number(rateSel.value); if (p instanceof FilePlayer) L.ignoreRate = true; p.rate = rate; pushMyState("rate", { rate });
  } }, RATES.map(r => el("option", { value: String(r), text: r + "×", selected: r === 1 })));
  const resyncBtn = el("button", { type: "button", class: "btn soft sm", text: "⟳", title: "Синхронизировать время", onclick: () => { applyState(true); snack("Время выровнено", "ok"); } });
  const fsBtn = el("button", { type: "button", class: "btn soft sm", id: "fsBtn", text: "⛶ Весь экран", onclick: toggleFullscreen });
  const fsChatBtn = el("button", { type: "button", class: "btn soft sm", id: "fsChatBtn", hidden: true, text: "💬 Чат", onclick: () => { L.chatHidden = !L.chatHidden; syncFullscreenClass(); } });
  const keysBtn = el("button", { type: "button", class: "btn ghost sm", title: "Горячие клавиши (?)", text: "⌨", onclick: openShortcutsModal });

  const syncBar = el("div", { class: "sync-bar", id: "syncBar" },
    el("div", { class: "sync-controls" }, playBtn, el("div", { class: "seek-wrap" }, seek, el("span", { class: "time-txt", id: "timeTxt", text: "0:00 / 0:00" })), rateSel, resyncBtn, fsBtn, fsChatBtn, keysBtn),
    el("div", { class: "sync-status", id: "syncStatus" }));

  const sideTabs = el("div", { class: "seg", id: "sideTabs" });
  const sideScroll = el("div", { class: "side-scroll", id: "sideScroll" });
  sideScroll.addEventListener("click", e => { const tcBtn = e.target.closest("button.tc[data-tc]"); if (tcBtn) { e.stopPropagation(); seekAllTo(Number(tcBtn.dataset.tc)); } });
  const chatBanner = el("div", { id: "chatBanner", hidden: true });
  const chatInput = el("input", { class: "input", id: "chatInput", maxlength: "500", placeholder: "Написать в чат… (12:34 или @Ник)" });
  const chatForm = el("form", { class: "chat-form", id: "chatForm", onsubmit: async e => {
    e.preventDefault(); const text = chatInput.value.trim(); if (!text || !S.lobby) return;
    const mentions = findMentions(text, (S.lobby.memberIds || []).map(prof));
    chatInput.value = "";
    try {
      if (L.editingMsg) { const id = L.editingMsg.id; L.editingMsg = null; renderChatBanner(); await B.editMessage(S.lobby.id, id, text, mentions); }
      else { const replyTo = L.replyTo; L.replyTo = null; renderChatBanner(); const vt = L.player && L.player.ready ? L.player.currentTime : 0; await B.sendMessage(S.lobby.id, { text, vt, kind: "text", mentions, replyTo }); }
    } catch (x) { snack(x.message); }
  } },
    el("button", { type: "button", class: "btn soft sm", title: "Смайлы и стикеры", onclick: () => togglePicker("insert"), text: "😊" }),
    el("button", { type: "button", class: "btn soft sm", title: "Вставить текущий таймкод", onclick: () => { const t = L.player && L.player.ready ? fmt(L.player.currentTime) : "0:00"; chatInput.value = (chatInput.value ? chatInput.value + " " : "") + t + " "; chatInput.focus(); }, text: "⏱" }),
    chatInput, el("button", { type: "submit", class: "btn primary sm", text: "➤" }));
  const pickerPop = el("div", { class: "picker-pop", id: "pickerPop", hidden: true });

  $("#app").replaceChildren(el("div", { class: "shell", id: "lobbyShell" },
    el("header", { class: "lobby-head", id: "lobbyHead" }),
    el("main", { class: "lobby-body" },
      el("div", { class: "stage-col" },
        el("section", { class: "stage", id: "stage" }, videoEl, el("div", { id: "embed", hidden: true }),
          el("div", { class: "pill", id: "pill", hidden: true }),
          el("div", { class: "fs-toasts", id: "fsToasts" }),
          el("div", { class: "stage-over", id: "over" })),
        syncBar, el("div", { class: "video-bar", id: "videoBar" })),
      el("aside", { class: "side-panel", id: "sidePanel" }, sideTabs, sideScroll, chatBanner, chatForm, pickerPop))));
}

function togglePicker(mode, reactMsgId){
  const pop = $("#pickerPop"); if (!pop) return;
  if (L.pickerOpen && mode === "insert") return closePicker();
  L.pickerOpen = true; pop.hidden = false;
  pop.replaceChildren(buildPicker({
    mode,
    onEmoji: async e => {
      if (mode === "react" && reactMsgId) { closePicker(); try { await B.reactMessage(S.lobby.id, reactMsgId, e); } catch (x) { snack(x.message); } }
      else { const inp = $("#chatInput"); if (inp) { inp.value += e; inp.focus(); } }
    },
    onSticker: async id => {
      closePicker(); if (!S.lobby) return;
      const replyTo = L.replyTo; L.replyTo = null; renderChatBanner();
      const vt = L.player && L.player.ready ? L.player.currentTime : 0;
      try { await B.sendMessage(S.lobby.id, { text: id, vt, kind: "sticker", replyTo }); } catch (x) { snack(x.message); }
    },
    onClose: closePicker,
  }));
}

function renderChatBanner(){
  const b = $("#chatBanner"); if (!b) return;
  if (L.editingMsg) {
    b.hidden = false; b.className = "chat-banner";
    b.replaceChildren(el("span", { text: "Правка сообщения" }), el("button", { type: "button", class: "btn ghost sm", onclick: () => { L.editingMsg = null; $("#chatInput").value = ""; renderChatBanner(); }, text: "✕" }));
  } else if (L.replyTo) {
    b.hidden = false; b.className = "chat-banner";
    const preview = L.replyTo.kind === "sticker" ? stickerText(L.replyTo.text) : L.replyTo.text;
    b.replaceChildren(el("span", { text: `Ответ ${prof(L.replyTo.by).nick}: ${preview.slice(0, 40)}` }), el("button", { type: "button", class: "btn ghost sm", onclick: () => { L.replyTo = null; renderChatBanner(); }, text: "✕" }));
  } else { b.hidden = true; b.replaceChildren(); }
}

function renderSide(){
  const l = S.lobby; if (!l || !L.mounted) return;
  const peerMap = new Map(L.peers.map(p => [p.userId, p])), onlineCount = l.memberIds.filter(id => peerMap.has(id)).length;
  $("#sideTabs").replaceChildren(
    el("button", { type: "button", "aria-pressed": String(L.sideTab === "chat"), onclick: () => { L.sideTab = "chat"; L.unread = 0; renderSide(); } }, "Чат", L.unread ? el("span", { class: "badge", text: String(L.unread) }) : null),
    el("button", { type: "button", "aria-pressed": String(L.sideTab === "members"), onclick: () => { L.sideTab = "members"; closePicker(); renderSide(); } }, `Участники (${onlineCount}/${l.memberIds.length})`));

  const scroll = $("#sideScroll"), form = $("#chatForm"), banner = $("#chatBanner");
  if (L.sideTab === "members") {
    form.hidden = true; banner.hidden = true;
    scroll.replaceChildren(el("div", { class: "list" }, l.memberIds.map(id => {
      const p = prof(id), pr = peerMap.get(id);
      const ava = el("span", { class: "ava-wrap" }, avatar(p, "sm"), pr ? el("span", { class: "online-dot" + (pr.away ? " away" : "") }) : null);
      const status = pr ? (pr.buf ? "⏳ подгружает…" : pr.playing ? "▶ " + fmt(pr.t) : pr.t > 0 ? "⏸ " + fmt(pr.t) : "в лобби") : "не в сети";
      return el("div", { class: "member-row" }, el("div", { class: "person-info" }, ava,
        el("div", { style: "min-width:0" }, el("div", { class: "person-name", text: p.nick + (id === S.user.uid ? " (вы)" : "") }), el("div", { class: "watcher-meta", text: status }))),
        id === l.host ? el("span", { class: "chip host", text: "Создатель" }) : null);
    })), l.invitedIds.length ? [el("h3", { style: "margin-top:8px", text: `Приглашены (${l.invitedIds.length})` }), el("div", { class: "list" }, l.invitedIds.map(id => {
      const p = prof(id);
      return el("div", { class: "member-row" }, el("div", { class: "person-info" }, avatar(p, "sm"), el("span", { class: "person-name muted", text: p.nick })), el("span", { class: "hint", text: "ожидает" }));
    }))] : null);
    return;
  }

  form.hidden = false; renderChatBanner();
  // BUG-01: автопрокрутка вниз только если пользователь уже был у нижнего края ленты
  const nearBottom = scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight < 80;
  const me = S.user.uid, maxDur = (L.player && L.player.duration) || (l.video && l.video.duration) || 0, nicks = (l.memberIds || []).map(id => prof(id).nick);
  if (!L.messages.length) return scroll.replaceChildren(el("div", { class: "empty", style: "margin:auto 0" }, el("p", { text: "Чат пуст. Напишите сообщение, стикер или таймкод 12:34." })));

  scroll.replaceChildren(...L.messages.map(m => {
    const author = prof(m.by), mine = m.by === me, timeStr = m.ts ? new Date(m.ts).toLocaleTimeString("ru", { hour: "2-digit", minute: "2-digit" }) : "", myReact = (m.r && m.r[me]) || "";
    const openMenu = anchor => {
      const actions = [{ label: "Ответить", run: () => { L.editingMsg = null; L.replyTo = { id: m.id, by: m.by, kind: m.kind, text: m.text }; renderChatBanner(); $("#chatInput").focus(); } }];
      if (mine && m.kind !== "sticker") actions.push({ label: "Изменить", run: () => { L.replyTo = null; L.editingMsg = m; renderChatBanner(); const i = $("#chatInput"); i.value = m.text; i.focus(); } });
      if (mine || l.host === me) actions.push({ label: "Удалить", danger: true, run: () => B.deleteMessage(l.id, m.id).catch(x => snack(x.message)) });
      showReactionPop({ host: document.body, anchor, current: myReact, onPick: e => B.reactMessage(l.id, m.id, myReact === e ? null : e).catch(x => snack(x.message)), onMore: () => togglePicker("react", m.id), actions });
    };
    let content;
    if (m.kind === "sticker") { content = stickerEl(m.text); content.addEventListener("click", () => openMenu(content)); }
    else if (jumboCount(m.text) && !m.replyTo) { content = el("div", { class: "jumbo", text: m.text }); content.addEventListener("click", () => openMenu(content)); }
    else {
      const pieces = splitMentions(m.text, nicks, part => linkifyTimecodes(part, maxDur, fmt));
      content = el("div", { class: "msg-bubble" }, m.replyTo ? el("div", { class: "msg-reply", text: `${prof(m.replyTo.by).nick}: ${m.replyTo.kind === "sticker" ? stickerText(m.replyTo.text) : m.replyTo.text}` }) : null, ...pieces);
      content.addEventListener("click", e => { if (!e.target.closest("button.tc")) openMenu(content); });
    }
    const counts = new Map(); for (const em of Object.values(m.r || {})) counts.set(em, (counts.get(em) || 0) + 1);
    const reacts = counts.size ? el("div", { class: "msg-reacts" }, [...counts.entries()].map(([em, cnt]) =>
      el("button", { type: "button", class: "react-chip" + (myReact === em ? " on" : ""), onclick: () => B.reactMessage(l.id, m.id, myReact === em ? null : em).catch(x => snack(x.message)), text: `${em} ${cnt}` }))) : null;
    return el("div", { class: "msg" + (mine ? " mine" : "") }, avatar(author, "xs"),
      el("div", { class: "msg-col" },
        el("div", { class: "msg-meta" }, el("b", { text: author.nick }), m.vt ? el("button", { type: "button", class: "tc", "data-tc": String(m.vt), text: fmt(m.vt) }) : null, el("span", { text: timeStr + (m.editedAt ? " · изм." : "") })),
        content, reacts));
  }));
  if (nearBottom) scroll.scrollTop = scroll.scrollHeight;
}

function paintSyncUi(){
  if (!L.mounted || !S.lobby) return;
  const l = S.lobby, p = L.player, st = l.state || {};
  const btn = $("#playBtn"), seek = $("#seek"), txt = $("#timeTxt"), rateSel = $("#rateSel"), status = $("#syncStatus");
  if (!btn) return;
  const ready = !!(p && p.ready), ctrl = canControl(l);
  btn.disabled = !ready || !ctrl; seek.disabled = !ready || !ctrl; rateSel.disabled = !ready || !ctrl;
  btn.textContent = (ready ? !p.paused : st.playing) ? "⏸ Пауза" : "▶ Пуск";
  const dur = (ready && p.duration) || (l.video && l.video.duration) || 0, cur = ready ? p.currentTime : expected(st);
  if (!L.seekingUi) { seek.max = String(Math.max(1, Math.floor(dur || cur || 100))); seek.value = String(Math.floor(cur || 0)); txt.textContent = `${fmt(cur)} / ${dur ? fmt(dur) : "—:—"}`; }
  rateSel.value = String(st.rate || 1);
  const labels = { play: "запустил", pause: "поставил на паузу", seek: "перемотал", rate: "изменил скорость" };
  const who = st.uid ? prof(st.uid).nick : "";
  const msg = st.kind && who ? `${who} ${labels[st.kind] || "обновил"} · ${fmt(st.pos)}` : (st.playing ? "Синхронизация активна" : "На паузе");
  const drift = ready && st.at ? Math.abs((p.currentTime || 0) - expected(st)) : 0;
  status.replaceChildren(el("span", { text: msg }), el("span", { text: ready ? (drift < 0.8 ? "✓ Синхронно" : `Отклонение ${drift.toFixed(1)} с`) : "Ожидание плеера" }));
}

function updateLobby(){
  const l = S.lobby;
  if (!l) { L.mounted = false; return renderLobbyLoading(); }
  if (!l.memberIds.includes(S.user.uid)) {
    L.mounted = false; setPlayer(null);
    return $("#app").replaceChildren(el("main", { class: "center" }, el("div", { class: "card" },
      el("span", { class: "chip " + (l.visibility === "open" ? "open" : ""), text: l.visibility === "open" ? "Открытое лобби" : "Закрытое лобби" }),
      el("h1", { text: l.name }), el("p", { class: "muted", text: `Создатель: ${prof(l.host).nick} · ${plural(l.memberIds.length, "участник", "участника", "участников")}` }),
      el("button", { class: "btn primary block", onclick: async () => { try { await B.joinLobby(l.id); snack("Вы вошли в лобби", "ok"); } catch (x) { snack(x.message); } }, text: "Войти в лобби" }),
      el("button", { class: "btn soft block", onclick: () => { S.tab = "lobbies"; renderApp(); }, text: "← Назад" }))));
  }
  if (!L.mounted) mountLobby();
  startLobbyStreams(l.id);
  renderLobbyHead(l);
  renderVideoBar(l);
  renderSide();
  updateSource(l);
  if (l.state && l.state.rev && l.state.rev !== L.lastRev) { L.lastRev = l.state.rev; if (l.state.by !== S.clientId) applyState(false); }
  paintSyncUi();
}

function renderLobbyHead(l){
  const isHost = l.host === S.user.uid;
  $("#lobbyHead").replaceChildren(
    el("div", { class: "row" },
      el("button", { class: "btn soft sm", onclick: () => { S.tab = "lobbies"; renderApp(); }, text: "← Лобби" }),
      el("h2", { text: l.name }),
      el("span", { class: "chip " + (l.visibility === "open" ? "open" : ""), text: l.visibility === "open" ? "Открытое" : "Закрытое" })),
    el("div", { class: "row-wrap" },
      canControl(l) ? el("button", { class: "btn primary sm", onclick: () => openVideoDialog(), text: "Выбрать видео" }) : null,
      canBrowse() && canControl(l) ? el("button", { class: "btn soft sm", onclick: () => openBrowser(), text: "🌐 Браузер" }) : null,
      isHost ? el("button", { class: "btn soft sm", onclick: async () => {
        const next = (l.perms || "all") === "all" ? "host" : "all";
        try { await B.patchLobby(l.id, { perms: next }); snack(next === "host" ? "Управляет только создатель" : "Управлять могут все", "ok"); } catch (x) { snack(x.message); }
      }, text: (l.perms || "all") === "host" ? "🔒 Только я" : "🔓 Управляют все" }) : null,
      el("button", { class: "btn soft sm", onclick: () => openInviteModal(l), text: "+ Пригласить" }),
      el("button", { class: "btn soft sm", onclick: async () => { await copyText(location.origin + "/?lobby=" + encodeURIComponent(l.id)); snack("Ссылка скопирована", "ok"); }, text: "Ссылка" }),
      isHost ? el("button", { class: "btn danger sm", onclick: () => confirmDeleteLobby(l), text: "Удалить" })
        : el("button", { class: "btn danger sm", onclick: async () => { try { await B.clearPresence(l.id); await B.leaveLobby(l.id); snack("Вы вышли из лобби"); S.tab = "lobbies"; renderApp(); } catch (x) { snack(x.message); } }, text: "Выйти" })));
}

function renderVideoBar(l){
  const v = l.video, bar = $("#videoBar");
  if (!v) {
    bar.replaceChildren(el("div", { class: "video-meta" }, el("span", { class: "video-title", text: "Видео не выбрано" }),
      el("span", { class: "hint", text: "YouTube, Rutube, VK Видео, любые сайты (режим «только плеер») и свои файлы" })),
      canControl(l) ? el("button", { class: "btn primary sm", onclick: () => openVideoDialog(), text: "Выбрать видео" }) : null);
    return;
  }
  let sourceLabel = "Ссылка";
  if (v.kind === "local") sourceLabel = "Свой файл";
  else if (v.kind === "web") { try { sourceLabel = "Сайт целиком · " + new URL(v.url).hostname; } catch { sourceLabel = "Сайт целиком"; } }
  else sourceLabel = parseLink(v.url)?.label || "Ссылка";

  bar.replaceChildren(
    el("div", { class: "video-meta" },
      el("span", { class: "video-title", text: v.title + (v.episode ? " · " + v.episode : "") }),
      el("span", { class: "hint", text: `${sourceLabel} · поставил ${prof(v.by).nick}${v.duration ? " · " + fmt(v.duration) : ""}` })),
    el("div", { class: "row-wrap" },
      v.kind === "web" && L.player && L.player.setFocus ? el("button", { type: "button", class: "btn soft sm", onclick: () => {
        L.focusOnly = !L.focusOnly; L.player.setFocus(L.focusOnly); renderVideoBar(S.lobby);
        snack(L.focusOnly ? "Режим «только плеер» включён" : "Показана вся страница сайта");
      }, text: L.focusOnly ? "🎯 Только плеер" : "📄 Вся страница" }) : null,
      v.kind === "web" && L.player && L.player.reload ? el("button", { type: "button", class: "btn soft sm", onclick: () => L.player.reload(), text: "⟳ Страница" }) : null,
      canControl(l) ? el("button", { class: "btn soft sm", onclick: () => openVideoDialog(), text: "Сменить видео" }) : null));
}

function showOver(...nodes){ const over = $("#over"); if (!over) return; over.hidden = false; over.replaceChildren(el("div", { class: "stage-inner" }, ...nodes)); }

async function switchToWeb(v){
  const l = S.lobby; if (!l || !canControl(l)) return;
  try { await B.setVideo(l.id, { ...v, kind: "web", duration: 0 }, S.clientId); snack("Открываем сайт целиком в окне плеера", "ok"); }
  catch (x) { snack(x.message); }
}

function showPlayerError(msg){
  const l = S.lobby; if (!l || !l.video) return;
  const v = l.video;
  showOver(el("div", { class: "stage-icon", text: "⚠️" }), el("h2", { text: "Видео не открылось" }),
    el("p", { text: msg || "Сайт запрещает обычное встраивание. Попробуйте открыть страницу целиком." }),
    el("div", { class: "row-wrap", style: "justify-content:center" },
      v.kind === "link" && canControl(l) ? el("button", { class: "btn primary", onclick: () => switchToWeb(v), text: "🌐 Открыть сайт целиком" }) : null,
      canControl(l) ? el("button", { class: "btn soft", onclick: () => openVideoDialog(), text: "Другое видео" }) : null));
}

function updateSource(l){
  if (L.browser) return;
  const v = l.video, over = $("#over"), embed = $("#embed");
  if (!v) {
    if (L.srcKey !== "none") { setPlayer(null); embed.replaceChildren(); embed.hidden = true; L.srcKey = "none"; }
    return showOver(el("div", { class: "stage-icon", text: "🎬" }), el("h2", { text: "На экране пока пусто" }),
      el("p", { text: "Вставьте ссылку на YouTube, Rutube, VK Видео, любой сайт с видео или выберите файл." }),
      canControl(l) ? el("div", { class: "row-wrap", style: "justify-content:center" },
        el("button", { class: "btn primary", onclick: () => openVideoDialog(), text: "Выбрать видео" }),
        canBrowse() ? el("button", { class: "btn soft", onclick: () => openBrowser(), text: "🌐 Найти в браузере" }) : null) : null);
  }
  const key = srcKeyOf(v);
  const start = make => { setPlayer(null); embed.replaceChildren(); L.srcKey = key; L.resumeShownFor = ""; L.lastRev = l.state && l.state.rev; setPlayer(make()); over.hidden = true; renderVideoBar(l); };

  if (v.kind === "web") {
    if (L.srcKey === key) return;
    let host = ""; try { host = new URL(v.url).hostname; } catch {}
    if (nativeSiteSupported()) { embed.hidden = false; embed.replaceChildren(el("div", { class: "web-wait" }, el("b", { text: host || "Загружаем сайт…" }))); start(() => new SitePlayer($("#stage"), v.url)); return; }
    if (desktopSiteSupported()) { embed.hidden = false; start(() => new DesktopSitePlayer(embed, v.url)); return; }
    if (proxyReady()) { embed.hidden = false; start(() => new ProxySitePlayer(embed, v.url, proxyBase)); return; }
    setPlayer(null); embed.replaceChildren(); embed.hidden = true; L.srcKey = key;
    return showOver(el("div", { class: "stage-icon", text: "🌐" }), el("h2", { text: "Сайт открывается через прокси или приложение" }),
      el("p", { text: "Укажите адрес Cloudflare Worker в public/proxy-config.js либо откройте Kinnect на Android / компьютере." }),
      el("a", { class: "btn primary", href: v.url, target: "_blank", rel: "noopener", text: "Открыть сайт отдельно" }));
  }

  if (v.kind === "link") {
    if (L.srcKey === key) return;
    const info = parseLink(v.url);
    if (!info || info.provider === "unsupported") { setPlayer(null); embed.replaceChildren(); embed.hidden = true; L.srcKey = key; return showPlayerError(info && info.why); }
    embed.hidden = !["youtube", "rutube", "vk"].includes(info.provider);
    if (info.provider === "youtube") start(() => new YouTubePlayer(embed, info));
    else if (info.provider === "rutube") start(() => new RutubePlayer(embed, info));
    else if (info.provider === "vk") start(() => new VKPlayer(embed, info));
    else start(() => new FilePlayer(L.videoEl, info.url, info.provider === "hls"));
    return;
  }

  embed.hidden = true;
  const own = S.localFiles.get(l.id + "|" + key);
  if (own) { if (L.srcKey !== key) start(() => new FilePlayer(L.videoEl, own.url)); else over.hidden = true; return; }
  if (L.srcKey !== "pick:" + key) { setPlayer(null); embed.replaceChildren(); L.srcKey = "pick:" + key; }
  showOver(el("div", { class: "stage-icon", text: "📁" }), el("h2", { text: "Откройте свою копию файла" }),
    el("p", { text: `Сейчас идёт «${v.title}»${v.episode ? ", " + v.episode : ""}. Выберите этот файл у себя — время синхронизируется само.` }),
    v.fileName ? el("p", { text: `Файл у ${prof(v.by).nick}: ${v.fileName}${v.size ? " · " + mb(v.size) : ""}` }) : null, filePicker(l));
}

function filePicker(l){
  const id = "pick-" + rid(4), inp = el("input", { type: "file", accept: "video/*,.mkv,.mp4,.webm,.mov,.m4v", class: "sr", id });
  inp.addEventListener("change", () => {
    const f = inp.files && inp.files[0]; if (!f) return;
    const key = srcKeyOf(l.video), old = S.localFiles.get(l.id + "|" + key); if (old) URL.revokeObjectURL(old.url);
    S.localFiles.set(l.id + "|" + key, { url: URL.createObjectURL(f), name: f.name, size: f.size });
    if (l.video.size && Math.abs(f.size - l.video.size) > 1048576) snack("Размер файла отличается — возможно, это другая версия.");
    L.srcKey = null; updateLobby();
  });
  return el("label", { class: "btn primary", for: id }, "Выбрать файл", inp);
}

function openVideoDialog(pre){
  const l = S.lobby;
  if (!l || !canControl(l)) return snack("В этом лобби видео выбирает только создатель");
  let mode = "link", webTouched = !!(pre && pre.url);
  const linkIn = el("input", { class: "input", type: "url", placeholder: "https://youtube.com/watch?v=… или любой сайт", value: pre?.url || "" });
  const detect = el("p", { class: "detect" });
  const webMode = el("input", { type: "checkbox", checked: !!(pre && pre.url) });
  webMode.addEventListener("change", () => { webTouched = true; onLink(); });
  const webRow = el("label", { class: "opt" }, webMode, el("span", null,
    el("b", { text: "Открыть сайт целиком в Kinnect (режим «только плеер»)" }),
    el("small", { text: nativeSiteSupported() || desktopSiteSupported()
      ? "Страница откроется во встроенном браузере, лишние элементы скроются, а пауза и перемотка станут общими."
      : proxyReady() ? "Страница откроется через прокси Cloudflare, а плеер растянется на всё окно." : "В браузере нужен прокси Cloudflare (public/proxy-config.js)." })));

  const fileIn = el("input", { class: "input", type: "file", accept: "video/*,.mkv,.mp4,.webm,.mov,.m4v" });
  const titleIn = el("input", { class: "input", maxlength: "80", placeholder: "Например, Интерстеллар", value: pre?.title || "" });
  const epIn = el("input", { class: "input", maxlength: "30", placeholder: "1 сезон, 2 серия" });
  const linkBox = el("div", { class: "field" }, field("Ссылка на видео или сайт", linkIn), detect, webRow);
  const fileBox = el("div", { class: "field", hidden: true }, field("Видеофайл на этом устройстве", fileIn),
    el("p", { class: "hint", text: "Файл никуда не загружается: друзья выберут у себя копию того же файла." }));
  const seg = el("div", { class: "seg" });
  const paintSeg = () => {
    seg.replaceChildren(
      el("button", { type: "button", "aria-pressed": String(mode === "link"), onclick: () => { mode = "link"; paintSeg(); }, text: "Ссылка / сайт" }),
      el("button", { type: "button", "aria-pressed": String(mode === "file"), onclick: () => { mode = "file"; paintSeg(); }, text: "Свой файл" }));
    linkBox.hidden = mode !== "link"; fileBox.hidden = mode !== "file";
  };
  paintSeg();
  function onLink(){
    const val = linkIn.value.trim(); detect.className = "detect";
    if (!val) { detect.textContent = "YouTube, Rutube, VK Видео, прямая ссылка или любой сайт с видео"; return; }
    const info = parseLink(val);
    if (!info) { detect.textContent = "Это не похоже на ссылку."; return; }
    if (!webTouched) webMode.checked = !!(info.guess || info.provider === "unsupported");
    if (webMode.checked) { let host = ""; try { host = new URL(val).hostname; } catch {} detect.className = "detect ok"; detect.textContent = `🌐 Сайт ${host} откроется целиком в режиме «только плеер»`; return; }
    if (info.provider === "unsupported") { detect.textContent = `${info.label}: ${info.why}`; return; }
    detect.className = "detect ok"; detect.textContent = "✓ Распознано: " + info.label;
  }
  linkIn.addEventListener("input", onLink); onLink();
  fileIn.addEventListener("change", () => { const f = fileIn.files[0]; if (f && !titleIn.value.trim()) titleIn.value = f.name.replace(/\.[^.]+$/, "").replace(/[._]+/g, " ").trim(); });

  modal("Что смотрим?", [seg, linkBox, fileBox, field("Название", titleIn), field("Серия (если есть)", epIn)], "Показать всем", async () => {
    const title = titleIn.value.trim(); if (!title) throw new Error("Укажите название видео.");
    let info;
    if (mode === "link") {
      const li = parseLink(linkIn.value); if (!li) throw new Error("Вставьте корректную ссылку.");
      if (!webMode.checked && li.provider === "unsupported") throw new Error("Вставьте ссылку на видео или включите «Открыть сайт целиком».");
      info = { title: title.slice(0, 80), episode: epIn.value.trim().slice(0, 30), kind: webMode.checked ? "web" : "link", url: linkIn.value.trim().slice(0, 2000), fileName: "", size: 0, duration: 0, by: S.user.uid };
    } else {
      const f = fileIn.files[0]; if (!f) throw new Error("Выберите видеофайл.");
      info = { title: title.slice(0, 80), episode: epIn.value.trim().slice(0, 30), kind: "local", url: "", fileName: f.name.slice(0, 200), size: f.size, duration: 0, by: S.user.uid };
      S.localFiles.set(l.id + "|" + srcKeyOf({ ...info, key: videoKey(info) }), { url: URL.createObjectURL(f), name: f.name, size: f.size });
    }
    info.key = videoKey(info);
    await B.setVideo(l.id, info, S.clientId);
    snack("Видео обновлено у всех", "ok");
  });
}

function openBrowser(startUrl = "https://rutube.ru"){
  if (!canBrowse()) return;
  if (L.browser) closeBrowser();
  setPlayer(null); L.srcKey = null;
  const back = el("button", { type: "button", class: "btn soft sm", disabled: true, text: "←" });
  const fwd = el("button", { type: "button", class: "btn soft sm", disabled: true, text: "→" });
  const rel = el("button", { type: "button", class: "btn soft sm", text: "⟳" });
  const addr = el("input", { class: "input", type: "url", value: startUrl });
  const pick = el("button", { type: "button", class: "btn primary sm", text: "Показать в лобби" });
  const close = el("button", { type: "button", class: "btn soft sm", onclick: closeBrowser, text: "✕" });
  const box = el("div", { class: "browser-box" });
  const view = el("div", { class: "browser-overlay" },
    el("form", { class: "browser-bar", onsubmit: e => { e.preventDefault(); const raw = addr.value.trim(); engine.load(/^https?:\/\//i.test(raw) ? raw : "https://" + raw); } }, back, fwd, rel, addr, pick, close), box);
  document.body.append(view);
  const engine = makeBrowser(box, startUrl, proxyReady() ? proxyBase : "");
  back.addEventListener("click", () => engine.go(-1));
  fwd.addEventListener("click", () => engine.go(1));
  rel.addEventListener("click", () => engine.reload());
  pick.addEventListener("click", () => { const url = engine.url || addr.value.trim(), title = engine.title || ""; closeBrowser(); openVideoDialog({ url, title }); });
  engine.addEventListener("nav", () => { addr.value = engine.url || addr.value; back.disabled = !engine.back; fwd.disabled = !engine.fwd; });
  engine.addEventListener("close", closeBrowser);
  L.browser = { view, engine };
}

function confirmDeleteLobby(l){
  modal("Удалить лобби?", [el("p", { class: "muted", text: `Лобби «${l.name}» и его чат будут удалены для всех участников.` })], "Удалить", async () => {
    await B.deleteLobby(l.id); snack("Лобби удалено"); S.tab = "lobbies"; renderApp();
  }, true);
}

/* ================= друзья и профиль ================= */
function viewFriends(){
  const me = S.user.uid, friends = acceptedFriendIds(), incoming = incomingReqs(), outgoing = outgoingReqs();
  const relation = new Map();
  S.friendReqs.forEach(r => { const other = friendPeer(r); if (!other) return; if (r.status === "accepted") relation.set(other, "friend"); else if (r.from === me) relation.set(other, "out"); else relation.set(other, "in"); });
  const searchIn = el("input", { class: "input", placeholder: "Введите ник или 6-значный код друга" }), searchBtn = el("button", { class: "btn primary", text: "Найти" }), resultsBox = el("div", { class: "list" });
  const searchForm = el("form", { onsubmit: async e => {
    e.preventDefault(); const q = searchIn.value.trim(); if (!q) return resultsBox.replaceChildren();
    searchBtn.disabled = true; resultsBox.replaceChildren(el("p", { class: "hint", text: "Ищем…" }));
    try {
      const found = await B.searchUsers(q); found.forEach(p => S.profiles.set(p.uid, p));
      if (!found.length) resultsBox.replaceChildren(el("p", { class: "hint", text: "Никого не нашли." }));
      else resultsBox.replaceChildren(...found.map(p => {
        const rel = relation.get(p.uid);
        let action;
        if (rel === "friend") action = el("span", { class: "chip open", text: "Уже в друзьях" });
        else if (rel === "out") action = el("span", { class: "chip", text: "Заявка отправлена" });
        else if (rel === "in") action = el("button", { class: "btn primary sm", onclick: async () => { try { await B.acceptFriend(p.uid); snack(`${p.nick} теперь в друзьях`, "ok"); } catch (x) { snack(x.message); } }, text: "Принять" });
        else action = el("button", { class: "btn primary sm", onclick: async ev => { ev.currentTarget.disabled = true; try { await B.requestFriend(p.uid); snack("Заявка отправлена", "ok"); } catch (x) { snack(x.message); ev.currentTarget.disabled = false; } }, text: "Добавить" });
        return el("div", { class: "person" }, el("div", { class: "person-info" }, avatar(p), el("div", null, el("div", { class: "person-name", text: p.nick }), el("div", { class: "hint", text: `Код: ${p.code}` }))), action);
      }));
    } catch (x) { resultsBox.replaceChildren(el("p", { class: "err", text: x.message })); }
    searchBtn.disabled = false;
  } }, el("div", { class: "row" }, searchIn, searchBtn));

  const sections = [el("section", { class: "section" }, el("div", { class: "section-head" }, el("h2", { text: "Найти друга" }),
    el("button", { class: "code", type: "button", onclick: async () => { await copyText(S.profile.code); snack("Ваш код скопирован", "ok"); } }, "Ваш код: ", el("b", { text: S.profile.code }))), searchForm, resultsBox)];
  if (incoming.length) sections.push(el("section", { class: "section" }, el("h2", { text: `Входящие заявки (${incoming.length})` }), el("div", { class: "list" }, incoming.map(r => {
    const p = prof(r.from); return el("div", { class: "person" }, el("div", { class: "person-info" }, avatar(p), el("span", { class: "person-name", text: p.nick })),
      el("div", { class: "row-wrap" }, el("button", { class: "btn primary sm", onclick: async () => { try { await B.acceptFriend(p.uid); snack(`${p.nick} теперь в друзьях`, "ok"); } catch (x) { snack(x.message); } }, text: "Принять" }),
        el("button", { class: "btn soft sm", onclick: async () => { try { await B.removeFriend(p.uid); snack("Заявка отклонена"); } catch (x) { snack(x.message); } }, text: "Отклонить" })));
  }))));
  if (outgoing.length) sections.push(el("section", { class: "section" }, el("h2", { text: `Отправленные заявки (${outgoing.length})` }), el("div", { class: "list" }, outgoing.map(r => {
    const p = prof(r.to); return el("div", { class: "person" }, el("div", { class: "person-info" }, avatar(p), el("span", { class: "person-name", text: p.nick })),
      el("button", { class: "btn soft sm", onclick: async () => { try { await B.removeFriend(p.uid); snack("Заявка отменена"); } catch (x) { snack(x.message); } }, text: "Отменить" }));
  }))));
  sections.push(el("section", { class: "section" }, el("h2", { text: `Мои друзья (${friends.length})` }),
    friends.length ? el("div", { class: "list" }, friends.map(id => {
      const p = prof(id); return el("div", { class: "person" }, el("div", { class: "person-info" }, avatar(p), el("div", null, el("div", { class: "person-name", text: p.nick }), el("div", { class: "hint", text: `Код: ${p.code}` }))),
        el("button", { class: "btn danger sm", onclick: () => confirmRemoveFriend(p), text: "Удалить" }));
    })) : el("div", { class: "empty" }, el("h3", { text: "Список друзей пуст" }), el("p", { text: "Найдите друзей по нику или отправьте им свой 6-значный код." }))));
  return sections;
}

function confirmRemoveFriend(p){ modal("Удалить из друзей?", [el("p", { class: "muted", text: `${p.nick} перестанет видеть ваши открытые лобби.` })], "Удалить", async () => { await B.removeFriend(p.uid); snack("Удалён из друзей"); }, true); }

function viewProfile(){
  const p = S.profile;
  return el("div", { class: "profile-wrap" }, el("div", { class: "card" },
    avatar(p, "lg"), el("h1", { text: p.nick }), el("p", { class: "muted", text: S.user.email }),
    el("button", { class: "code", type: "button", onclick: async () => { await copyText(p.code); snack("Код скопирован", "ok"); } }, "Ваш код для друзей: ", el("b", { text: p.code })),
    el("button", { class: "btn soft block", onclick: () => renderOnboarding(p), text: "Изменить имя и значок" }),
    el("button", { class: "btn soft block", onclick: openChangePassword, text: "Сменить пароль" }),
    el("button", { class: "btn soft block", onclick: () => B.logout(), text: "Выйти" }),
    el("button", { class: "btn danger block", onclick: openDelete, text: "Удалить аккаунт" })));
}

function modal(title, body, okText, onOk, danger){
  const err = el("p", { class: "err", role: "alert" }), ok = el("button", { class: "btn " + (danger ? "danger" : "primary"), text: okText });
  const dlg = el("dialog", { class: "dlg" }, el("h2", { text: title }), ...body, err,
    el("div", { class: "dlg-actions" }, el("button", { class: "btn ghost", onclick: () => dlg.close(), text: "Отмена" }), ok));
  ok.addEventListener("click", async () => { err.textContent = ""; ok.disabled = true; try { await onOk(); dlg.close(); } catch (x) { err.textContent = x.message; ok.disabled = false; } });
  dlg.addEventListener("close", () => dlg.remove());
  document.body.append(dlg); dlg.showModal();
}

function openChangePassword(){
  const oldPw = pwField("Текущий пароль", "current-password"), newPw = pwField("Новый пароль", "new-password");
  modal("Сменить пароль", [field("Текущий пароль", oldPw.node), field("Новый пароль", newPw.node), el("p", { class: "hint", text: "Не короче 8 символов, с буквами и цифрами." })], "Сменить", async () => {
    const c = pwChecks(newPw.input.value); if (!(c.len && c.letter && c.digit)) throw new Error("Новый пароль: не короче 8 символов, с буквами и цифрами.");
    await B.changePassword(oldPw.input.value, newPw.input.value); snack("Пароль изменён", "ok");
  });
}

function openDelete(){
  const pw = pwField("Пароль", "current-password");
  modal("Удалить аккаунт?", [el("p", { class: "muted", text: "Ваш профиль, созданные лобби, заявки в друзья и история прогресса удалятся навсегда. Это нельзя отменить." }),
    field("Введите пароль для подтверждения", pw.node)], "Удалить навсегда", async () => {
    await B.deleteAccount(pw.input.value); snack("Аккаунт и все данные удалены");
  }, true);
}
