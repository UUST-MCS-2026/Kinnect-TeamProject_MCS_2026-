/*
 * Kinnect ↔ Firebase: аккаунты и профили.
 * Вход — Firebase Authentication (почта + пароль, письмо для подтверждения почты).
 * Профили — Cloud Firestore, коллекция users. Доступ ограничивают правила firestore.rules.
 */
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import {
  getAuth, onAuthStateChanged, createUserWithEmailAndPassword, signInWithEmailAndPassword, signOut,
  sendEmailVerification, sendPasswordResetEmail, reload, EmailAuthProvider, reauthenticateWithCredential,
  updatePassword, deleteUser,
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import {
  getFirestore, doc, getDoc, setDoc, updateDoc, deleteDoc, serverTimestamp,
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import { firebaseConfig } from "./firebase-config.js";

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
auth.languageCode = "ru"; // письма Firebase придут на русском
const db = getFirestore(app);

const uid = () => auth.currentUser && auth.currentUser.uid;

/* ---------- ошибки Firebase → понятный русский текст ---------- */
const ERRORS = {
  "auth/email-already-in-use": "Аккаунт с этой почтой уже есть. Войдите или восстановите пароль.",
  "auth/invalid-email": "Похоже, в адресе почты опечатка.",
  "auth/weak-password": "Слишком простой пароль.",
  "auth/invalid-credential": "Неверная почта или пароль.",
  "auth/wrong-password": "Неверная почта или пароль.",
  "auth/user-not-found": "Неверная почта или пароль.",
  "auth/too-many-requests": "Слишком много попыток. Подождите несколько минут.",
  "auth/network-request-failed": "Нет связи с интернетом.",
  "auth/requires-recent-login": "Для этого действия нужно заново ввести пароль.",
  "permission-denied": "Нет доступа. Подтвердите почту или войдите заново.",
  "unavailable": "Нет связи с базой данных. Проверьте интернет.",
};
export const errorText = e => (e && ERRORS[e.code]) || "Что-то пошло не так. Попробуйте ещё раз.";
/** Обёртка: любая ошибка превращается в Error с русским текстом */
const wrap = fn => async (...a) => {
  try { return await fn(...a); }
  catch (e) { throw Object.assign(new Error(errorText(e)), { code: e.code }); }
};

/* ---------- аккаунт ---------- */
const pub = u => u ? { uid: u.uid, email: u.email, emailVerified: u.emailVerified } : null;

/** onUser вызывается при входе, выходе и запуске (null — никто не вошёл) */
export function init(onUser){ onAuthStateChanged(auth, u => onUser(pub(u))); }

export const register = wrap(async (email, password) => {
  const c = await createUserWithEmailAndPassword(auth, email, password);
  await sendEmailVerification(c.user, { url: location.origin + "/" });
  return pub(c.user);
});
export const login = wrap(async (email, password) => pub((await signInWithEmailAndPassword(auth, email, password)).user));
export const logout = wrap(() => signOut(auth));
export const resendVerification = wrap(() => sendEmailVerification(auth.currentUser, { url: location.origin + "/" }));
export const resetPassword = wrap(email => sendPasswordResetEmail(auth, email));

/** Перечитать, подтверждена ли почта. После подтверждения обновляем токен —
    иначе правила базы ещё не увидят email_verified и откажут в доступе. */
export const refreshUser = wrap(async () => {
  if (!auth.currentUser) return null;
  await reload(auth.currentUser);
  if (auth.currentUser.emailVerified) await auth.currentUser.getIdToken(true);
  return pub(auth.currentUser);
});

/** Смена пароля: Firebase требует заново подтвердить старый */
export const changePassword = wrap(async (oldPassword, newPassword) => {
  const u = auth.currentUser;
  await reauthenticateWithCredential(u, EmailAuthProvider.credential(u.email, oldPassword));
  await updatePassword(u, newPassword);
});

/* ---------- профиль: users/{uid} ---------- */
export async function getProfile(id = uid()){
  const s = await getDoc(doc(db, "users", id));
  return s.exists() ? { uid: s.id, ...s.data() } : null;
}

/** Короткий код для поиска друга: 6 символов без похожих букв и цифр (0/O, 1/I) */
function newCode(){
  const abc = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  return Array.from(crypto.getRandomValues(new Uint8Array(6)), b => abc[b % abc.length]).join("");
}

/** Создать профиль (existing = false) или обновить свой */
export const saveProfile = wrap(async (data, existing) => {
  const body = { nick: data.nick, nickLower: data.nick.toLowerCase(), emoji: data.emoji, color: data.color, photo: data.photo || "" };
  if (existing) await updateDoc(doc(db, "users", uid()), body);
  else await setDoc(doc(db, "users", uid()), { ...body, code: newCode(), createdAt: serverTimestamp() });
});

/* ---------- удаление аккаунта (требование магазинов приложений) ---------- */
export const deleteAccount = wrap(async password => {
  const u = auth.currentUser;
  await reauthenticateWithCredential(u, EmailAuthProvider.credential(u.email, password));
  await deleteDoc(doc(db, "users", u.uid));
  await deleteUser(u);
});
