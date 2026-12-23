/*
 * Kinnect — плееры (день 5).
 * У всех источников общий интерфейс: currentTime, duration, paused, ended, ready, rate, buffering,
 * play(), pause(), destroy() и события play / pause / seeked / loadedmetadata / error / ended / ratechange / buffering.
 * Благодаря этому логика синхронизации (день 6) одинаково работает с YouTube, Rutube, VK Видео, ссылками и файлами.
 */
import { el } from "./util.js";

const scriptCache = {};
export function loadScript(src){
  return scriptCache[src] || (scriptCache[src] = new Promise((res, rej) => {
    const s = el("script", { src, async: true });
    s.onload = res;
    s.onerror = () => { delete scriptCache[src]; rej(new Error("script")); };
    document.head.append(s);
  }));
}

/** Базовый класс для встроенных плееров (YouTube, Rutube, VK и сайтов) */
export class PlayerBase extends EventTarget {
  constructor(){
    super();
    this._t = 0;
    this._wall = 0;
    this._paused = true;
    this._ended = false;
    this._dur = 0;
    this._quietUntil = 0;
    this.ready = false;
    this.seeking = false;
    this.dead = false;
    this._rate = 1;
    this._buf = false;
  }
  fire(type, detail){ if (!this.dead) this.dispatchEvent(new CustomEvent(type, { detail })); }
  get paused(){ return this._paused; }
  get ended(){ return this._ended; }
  get duration(){ return this._dur; }
  get currentTime(){ return this._t + (this._paused ? 0 : (performance.now() - this._wall) / 1000 * this._rate); }
  get rate(){ return this._rate; }
  set rate(r){
    if (!(r > 0) || Math.abs(r - this._rate) < 0.01) return;
    this._t = this.currentTime; this._wall = performance.now(); this._rate = r;
    this.setRate && this.setRate(r);
  }
  get buffering(){ return this._buf; }
  _setRate(r){
    if (!(r > 0) || Math.abs(r - this._rate) < 0.01) return;
    this._t = this.currentTime; this._wall = performance.now(); this._rate = r;
    this.fire("ratechange");
  }
  _setBuf(on){ on = !!on; if (on !== this._buf) { this._buf = on; this.fire("buffering"); } }
  _end(){ this._setPlaying(false); if (!this._ended) { this._ended = true; this.fire("ended"); } }
  set currentTime(t){
    this._quietUntil = performance.now() + 1500;
    this._t = t; this._wall = performance.now(); this._ended = false;
    this.seekTo(t);
    setTimeout(() => this.fire("seeked"), 0);
  }
  /** Плеер сообщил реальное время — заодно ловим ручную перемотку внутри iframe */
  _report(t){
    const expected = this.currentTime;
    const jumped = Math.abs(t - expected) > (this._paused ? 0.6 : 1.8);
    this._t = t; this._wall = performance.now();
    if (jumped && performance.now() > this._quietUntil && this.ready) this.fire("seeked");
  }
  _setPlaying(on){
    if (on && this._paused) {
      this._paused = false; this._ended = false; this._wall = performance.now();
      this.fire("play");
      this._resolvePlay && this._resolvePlay();
    }
    if (!on && !this._paused) {
      this._t = this.currentTime; this._paused = true;
      this.fire("pause");
    }
  }
  play(){
    if (!this._paused) return Promise.resolve();
    return new Promise((res, rej) => {
      this._resolvePlay = () => { this._resolvePlay = null; clearTimeout(tm); res(); };
      const tm = setTimeout(() => { this._resolvePlay = null; rej(new Error("autoplay")); }, 3000);
      this.doPlay();
    });
  }
  destroy(){ this.dead = true; clearInterval(this._poll); }
}

/* ---------- 1. Свой файл, прямая ссылка (.mp4 / .webm) или поток HLS (.m3u8) ---------- */
export class FilePlayer extends EventTarget {
  constructor(video, src, hls){
    super();
    this.v = video;
    this.offs = [];
    for (const ev of ["play", "pause", "seeked", "loadedmetadata", "error", "ended", "ratechange"]) {
      const f = () => this.dispatchEvent(new Event(ev));
      video.addEventListener(ev, f);
      this.offs.push(() => video.removeEventListener(ev, f));
    }
    for (const [ev, on] of [["waiting", true], ["stalled", true], ["canplay", false], ["playing", false], ["pause", false]]) {
      const f = () => { if (this._buf !== on) { this._buf = on; this.dispatchEvent(new Event("buffering")); } };
      video.addEventListener(ev, f);
      this.offs.push(() => video.removeEventListener(ev, f));
    }
    video.hidden = false;
    if (hls && !video.canPlayType("application/vnd.apple.mpegurl")) {
      loadScript("https://cdn.jsdelivr.net/npm/hls.js@1.5.13/dist/hls.min.js").then(() => {
        if (this.dead) return;
        if (!window.Hls || !Hls.isSupported()) return this.dispatchEvent(new Event("error"));
        this.hls = new Hls();
        this.hls.on(Hls.Events.ERROR, (_, d) => { if (d.fatal) this.dispatchEvent(new Event("error")); });
        this.hls.loadSource(src);
        this.hls.attachMedia(video);
      }).catch(() => this.dispatchEvent(new Event("error")));
    } else {
      video.src = src;
    }
  }
  get currentTime(){ return this.v.currentTime; }
  set currentTime(t){ this.v.currentTime = t; }
  get duration(){ return this.v.duration || 0; }
  get paused(){ return this.v.paused; }
  get ended(){ return this.v.ended; }
  get ready(){ return this.v.readyState >= 1; }
  get seeking(){ return this.v.seeking; }
  get rate(){ return this.v.playbackRate || 1; }
  set rate(r){ if (r > 0) this.v.playbackRate = r; }
  get buffering(){ return !!this._buf && this.v.readyState < 3; }
  play(){ return this.v.play(); }
  pause(){ this.v.pause(); }
  destroy(){
    this.dead = true;
    this.offs.forEach(f => f());
    if (this.hls) this.hls.destroy();
    this.v.pause();
    this.v.removeAttribute("src");
    this.v.load();
    this.v.hidden = true;
  }
}

/* ---------- 2. YouTube через официальный IFrame API ---------- */
export class YouTubePlayer extends PlayerBase {
  constructor(box, info){
    super();
    const host = el("div");
    box.replaceChildren(host);
    const ready = window.YT && YT.Player ? Promise.resolve() : new Promise((res, rej) => {
      const prev = window.onYouTubeIframeAPIReady;
      window.onYouTubeIframeAPIReady = () => { prev && prev(); res(); };
      loadScript("https://www.youtube.com/iframe_api").catch(rej);
    });
    ready.then(() => {
      if (this.dead) return;
      this.p = new YT.Player(host, {
        videoId: info.vid, width: "100%", height: "100%",
        playerVars: { playsinline: 1, rel: 0, fs: 1, modestbranding: 1, origin: location.origin, start: 0 },
        events: {
          onReady: () => { this.ready = true; this._dur = this.p.getDuration() || 0; this.fire("loadedmetadata"); },
          onStateChange: e => {
            if (e.data === 1) { this._setPlaying(true); this._setBuf(false); }
            else if (e.data === 2) { this._setPlaying(false); this._setBuf(false); }
            else if (e.data === 0) this._end();
            else if (e.data === 3) this._setBuf(true);
            if (!this._dur) this._dur = this.p.getDuration() || 0;
          },
          onPlaybackRateChange: e => this._setRate(e.data),
          onError: e => this.fire("error", e.data === 101 || e.data === 150
            ? "Автор видео запретил показывать его на других сайтах."
            : "YouTube не смог воспроизвести это видео."),
        },
      });
      this._poll = setInterval(() => { if (this.ready && this.p.getCurrentTime) this._report(this.p.getCurrentTime()); }, 500);
    }).catch(() => this.fire("error", "Не удалось загрузить плеер YouTube. Проверьте интернет."));
  }
  doPlay(){ this.p && this.p.playVideo(); }
  pause(){ this.p && this.p.pauseVideo(); }
  seekTo(t){ this.p && this.p.seekTo(t, true); }
  setRate(r){ try { this.p && this.p.setPlaybackRate(r); } catch {} }
  destroy(){ super.destroy(); try { this.p && this.p.destroy(); } catch {} }
}

/* ---------- 3. Rutube через postMessage API встроенного плеера ---------- */
export class RutubePlayer extends PlayerBase {
  constructor(box, info){
    super();
    this.f = el("iframe", {
      src: "https://rutube.ru/play/embed/" + info.vid + (info.p ? "?p=" + encodeURIComponent(info.p) : ""),
      allow: "autoplay; fullscreen; encrypted-media; picture-in-picture; clipboard-write",
      allowfullscreen: true,
      title: "Rutube",
    });
    box.replaceChildren(this.f);
    this.onMsg = e => {
      if (e.source !== this.f.contentWindow) return;
      let m = e.data;
      if (typeof m === "string") { try { m = JSON.parse(m); } catch { return; } }
      if (!m || !m.type) return;
      const d = m.data || {};
      if (!this.ready && /player:(ready|init|durationChange|changeState)/.test(m.type)) {
        this.ready = true;
        setTimeout(() => this.fire("loadedmetadata"), 0);
      }
      if (m.type === "player:changeState") {
        if (d.state === "playing") this._setPlaying(true);
        else if (d.state === "paused" || d.state === "stopped") this._setPlaying(false);
        else if (d.state === "ended") this._end();
      } else if (m.type === "player:currentTime" && typeof d.time === "number") this._report(d.time);
      else if (m.type === "player:durationChange" && d.duration) this._dur = d.duration;
      else if (m.type === "player:error") this.fire("error", "Rutube не смог воспроизвести это видео.");
    };
    window.addEventListener("message", this.onMsg);
  }
  send(type, data = {}){ try { this.f.contentWindow.postMessage(JSON.stringify({ type, data }), "*"); } catch {} }
  doPlay(){ this.send("player:play"); }
  pause(){ this.send("player:pause"); }
  seekTo(t){ this.send("player:setCurrentTime", { time: t }); }
  destroy(){ super.destroy(); window.removeEventListener("message", this.onMsg); }
}

/* ---------- 4. VK Видео через JS API видеоплеера ВКонтакте ---------- */
export class VKPlayer extends PlayerBase {
  constructor(box, info){
    super();
    this.f = el("iframe", {
      src: "https://vk.com/video_ext.php?oid=" + info.oid + "&id=" + info.id + (info.hash ? "&hash=" + info.hash : "") + "&js_api=1",
      allow: "autoplay; fullscreen; encrypted-media; picture-in-picture",
      allowfullscreen: true,
      title: "VK Видео",
    });
    box.replaceChildren(this.f);
    loadScript("https://vk.com/js/api/videoplayer.js").then(() => {
      if (this.dead) return;
      this.p = VK.VideoPlayer(this.f);
      this.p.on("inited", () => { this.ready = true; try { this._dur = this.p.getDuration(); } catch {} this.fire("loadedmetadata"); });
      this.p.on("started", () => this._setPlaying(true));
      this.p.on("resumed", () => this._setPlaying(true));
      this.p.on("paused", () => this._setPlaying(false));
      this.p.on("ended", () => this._end());
      this.p.on("timeupdate", d => { if (d && typeof d.time === "number") this._report(d.time); });
      this.p.on("error", () => this.fire("error", "VK Видео не смогло воспроизвести это видео. Возможно, оно закрыто настройками приватности."));
    }).catch(() => this.fire("error", "Не удалось загрузить плеер VK. Проверьте интернет."));
  }
  doPlay(){ try { this.p && this.p.play(); } catch {} }
  pause(){ try { this.p && this.p.pause(); } catch {} }
  seekTo(t){ try { this.p && this.p.seek(t); } catch {} }
  destroy(){ super.destroy(); try { this.p && this.p.destroy && this.p.destroy(); } catch {} }
}

/* ---------- разбор ссылки из браузера ---------- */
export function parseLink(raw){
  let u;
  try { u = new URL(String(raw).trim()); } catch { return null; }
  if (!/^https?:$/.test(u.protocol)) return null;
  const h = u.hostname.replace(/^(www|m|music)\./, "");
  if (h === "youtu.be") return { provider: "youtube", vid: u.pathname.slice(1, 12), label: "YouTube" };
  if (h === "youtube.com" || h === "youtube-nocookie.com") {
    const vid = u.searchParams.get("v") || ((/\/(embed|shorts|live|v)\/([\w-]{11})/.exec(u.pathname) || [])[2]);
    return vid ? { provider: "youtube", vid, label: "YouTube" } : { provider: "unsupported", label: "YouTube", why: "Это не ссылка на конкретное видео." };
  }
  if (h === "rutube.ru") {
    const m = /\/(?:video|play\/embed|video\/private|shorts)\/([a-f0-9]{32}|\d+)/.exec(u.pathname);
    return m ? { provider: "rutube", vid: m[1], p: u.searchParams.get("p") || "", label: "Rutube" } : { provider: "unsupported", label: "Rutube", why: "Это не ссылка на конкретное видео." };
  }
  if (/^(vk\.com|vk\.ru|vkvideo\.ru|vk\.video)$/.test(h)) {
    if (u.pathname === "/video_ext.php") return { provider: "vk", oid: u.searchParams.get("oid"), id: u.searchParams.get("id"), hash: u.searchParams.get("hash") || "", label: "VK Видео" };
    const m = /video(-?\d+)_(\d+)/.exec(u.pathname + " " + (u.searchParams.get("z") || ""));
    return m ? { provider: "vk", oid: m[1], id: m[2], hash: "", label: "VK Видео" } : { provider: "unsupported", label: "VK", why: "Это не ссылка на конкретное видео." };
  }
  if (/\.m3u8$/i.test(u.pathname)) return { provider: "hls", url: u.href, label: "Видеопоток (HLS)" };
  if (/\.(mp4|m4v|webm|ogv|ogg|mov|mp3|m4a)$/i.test(u.pathname)) return { provider: "direct", url: u.href, label: "Прямая ссылка на файл" };
  return { provider: "direct", url: u.href, label: h, guess: true };
}

/* ---------- встроенный браузер в Android (для поиска ссылки на видео) ---------- */
class BrowserBase extends EventTarget {
  constructor(){ super(); this.url = ""; this.title = ""; this.back = false; this.fwd = false; this.dead = false; }
  nav(d){ if (this.dead) return; Object.assign(this, d); this.dispatchEvent(new CustomEvent("nav", { detail: d })); }
  destroy(){ this.dead = true; }
}

const androidBrowse = () => !!(window.lozhaNative && typeof window.lozhaNative.postMessage === "function" && window.LozhaAndroid && window.LozhaAndroid.canBrowse && window.LozhaAndroid.canBrowse());
export const browserSupported = () => androidBrowse();
export function makeBrowser(box, url){
  return androidBrowse() ? new AndroidBrowser(box, url) : null;
}

class AndroidBrowser extends BrowserBase {
  constructor(box, url){
    super();
    this.native = window.lozhaNative;
    this.box = box;
    this.onMsg = e => {
      let m; try { m = JSON.parse(e.data); } catch { return; }
      if (!m || m.type !== "browse:event") return;
      if (m.ev === "close") this.dispatchEvent(new Event("close"));
      else this.nav({ url: m.url || "", title: m.title || "", back: !!m.back, fwd: !!m.fwd, loading: !!m.loading });
    };
    this.native.addEventListener("message", this.onMsg);
    this.post({ type: "browse:open", url });
    this.track = () => { cancelAnimationFrame(this.raf); this.raf = requestAnimationFrame(() => this.sendRect()); };
    window.addEventListener("resize", this.track);
    this.ro = new ResizeObserver(this.track);
    this.ro.observe(box);
    this.iv = setInterval(() => this.sendRect(), 600);
    this.sendRect();
  }
  post(o){ try { this.native.postMessage(JSON.stringify(o)); } catch {} }
  sendRect(){
    if (this.dead) return;
    const r = this.box.getBoundingClientRect();
    const covered = !!document.querySelector("dialog[open]") || !document.body.contains(this.box) || document.hidden;
    const msg = { type: "browse:rect", x: Math.round(r.left * 2) / 2, y: Math.round(r.top * 2) / 2, w: Math.round(r.width * 2) / 2, h: Math.round(r.height * 2) / 2, visible: !covered && r.width > 0 && r.height > 0 };
    const key = JSON.stringify(msg), now = performance.now();
    if (key === this.lastRect && now - (this.lastRectAt || 0) < 2500) return;
    this.lastRect = key; this.lastRectAt = now;
    this.post(msg);
  }
  go(n){ this.post({ type: "browse:go", n }); }
  reload(){ this.post({ type: "browse:go", n: 0 }); }
  load(url){ this.post({ type: "browse:open", url }); }
  destroy(){
    super.destroy();
    clearInterval(this.iv); cancelAnimationFrame(this.raf);
    window.removeEventListener("resize", this.track);
    this.ro.disconnect();
    this.native.removeEventListener("message", this.onMsg);
    this.post({ type: "browse:close" });
  }
}
