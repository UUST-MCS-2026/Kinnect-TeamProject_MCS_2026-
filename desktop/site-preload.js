/* СОЗДАНО АВТОМАТИЧЕСКИ из shared/site-core.js (python3 tools/build-site-scripts.py). Не правьте вручную. */
(function () {
  if (window.__lozhaSync) return;
  window.__lozhaSync = true;
  var ipc = require("electron").ipcRenderer;
  var T = {
    send: function (o) { try { ipc.send("lozha-site", JSON.stringify(o)); } catch (e) {} },
    onCmd: function (fn) {
      ipc.on("lozha-cmd", function (_e, data) { var m; try { m = JSON.parse(data); } catch (x) { return; } fn(m); });
    }
  };
/* ===== Ложа: общее ядро для сайтов во встроенном браузере =====
   Подставляется в Android-приложение, программу для компьютера и прокси (см. tools/build-site-scripts.py).
   Перед ядром объявляется переменная T — «канал связи» с Ложей:
     T.send(объект)      — отправить событие в Ложу
     T.onCmd(функция)    — получать команды из Ложи ({cmd: "play" | "pause" | "seek" | "rate" | "focus", ...})
     T.wantsDom          — (только прокси) сообщить Ложе, что страница показана
   Что делает ядро:
     1) находит на странице главное видео (в том числе во вложенных кадрах и в shadow DOM);
     2) сообщает Ложе о запуске, паузе, перемотке, времени и конце видео, принимает команды;
     3) показывает ТОЛЬКО плеер: растягивает его на всё окно, остальную страницу прячет. */
var isTop = window === window.top;
var video = null;           // видео, которое синхронизируется с Ложей
// режим «только плеер»; во встроенном браузере Ложи (прокси задаёт LZB=1) страница показывается целиком
var focusOn = !(typeof LZB !== "undefined" && LZB);
var focusTarget = null;     // что растянуто на всё окно (видео или кадр с видео)
var childFrames = [];       // кадры <iframe>, в которых нашли видео: {el, seen}
var touched = [];           // элементы, у которых мы меняли стиль (чтобы вернуть как было)
var keepSet = [];           // соседи плеера, которые остаются на месте (кнопки управления поверх видео)
var hooked = typeof WeakSet === "function" ? new WeakSet() : null;
var MIN_AREA = 4000;        // видео меньше этого размера (счётчики, значки) не считаем плеером
var SKIP_TAG = /^(SCRIPT|STYLE|LINK|META|TEMPLATE|NOSCRIPT|HEAD|TITLE|BASE)$/;

function send(o) { try { T.send(o); } catch (e) {} }
function area(el) { var r = el.getBoundingClientRect(); return Math.max(0, r.width) * Math.max(0, r.height); }
function vid(v) { return v.__lzid || (v.__lzid = Math.random().toString(36).slice(2)); }

/* ---------- поиск видео ---------- */
var startedAt = Date.now();
var knownRoots = [];                 // теневые корни, пойманные в момент создания (в том числе закрытые)
var shadowRoots = [], lastShadowScan = 0;
try {
  var origAttach = Element.prototype.attachShadow;
  if (origAttach && !origAttach.__lz) {
    Element.prototype.attachShadow = function (init) {
      var r = origAttach.call(this, init);
      try { knownRoots.push(r); } catch (e) {}
      return r;
    };
    Element.prototype.attachShadow.__lz = 1;
  }
} catch (e) {}
// запасной обход страницы: в первые 8 секунд — каждые 0,6 с, потом раз в 3 секунды (полный обход дорог)
function scanShadows(root, out, depth) {
  var all = root.querySelectorAll ? root.querySelectorAll("*") : [];
  for (var j = 0; j < all.length && j < 8000; j++) {
    var sr = all[j].shadowRoot;
    if (sr) { out.push(sr); if (depth < 3) scanShadows(sr, out, depth + 1); }
  }
  return out;
}
function collect() {
  var now = Date.now();
  if (now - lastShadowScan > (now - startedAt < 8000 ? 600 : 3000)) { lastShadowScan = now; shadowRoots = scanShadows(document, [], 0); }
  var out = Array.prototype.slice.call(document.querySelectorAll("video"));
  var roots = knownRoots.concat(shadowRoots), seen = typeof Set === "function" ? new Set() : null;
  knownRoots = knownRoots.filter(function (r) { return !r.host || r.host.isConnected; });
  for (var i = 0; i < roots.length; i++) {
    if (seen) { if (seen.has(roots[i])) continue; seen.add(roots[i]); }
    var l = roots[i].querySelectorAll ? roots[i].querySelectorAll("video") : [];
    for (var k = 0; k < l.length; k++) out.push(l[k]);
  }
  return out;
}
// фоновое видео сайта (зациклено, без звука, без кнопок) плеером не считаем, пока есть другие
function isBackground(v) { return v.loop && v.muted && !v.controls; }
function pickVideo() {
  var vs = collect(), best = null, ba = 0, bg = null, bga = 0, live = null, la = 0;
  for (var i = 0; i < vs.length; i++) {
    var a = area(vs[i]);
    if (isBackground(vs[i])) { if (a > bga) { bga = a; bg = vs[i]; } continue; }
    if (a > ba || (a === ba && vs[i].currentTime > 0)) { best = vs[i]; ba = a; }
    if (!vs[i].paused && !vs[i].ended && a > MIN_AREA && a > la) { live = vs[i]; la = a; }
  }
  // то, что сейчас играет, важнее застывшей заставки, даже если она крупнее
  return live || best || bg;
}

/* ---------- события видео → Ложа ---------- */
function post(ev) {
  if (!video) return;
  // rate — скорость воспроизведения; buf — видео ждёт данных (подгружается), хотя должно играть
  send({ ev: ev, vid: vid(video), t: video.currentTime || 0, d: isFinite(video.duration) ? video.duration : 0,
         paused: video.paused || video.ended, area: area(video), rate: video.playbackRate || 1,
         buf: !video.ended && video.readyState < 3 && !!(video.currentSrc || video.src) });
}
function hook(v) {
  if (video === v) return;
  video = v;
  if (!hooked || !hooked.has(v)) {
    if (hooked) hooked.add(v);
    ["play", "pause", "loadedmetadata", "durationchange", "seeked", "ended", "ratechange", "waiting", "canplay"].forEach(function (n) {
      v.addEventListener(n, function () { if (video === v) post(n); });
    });
  }
  post("ready");
}
// видео ловим в момент появления (события медиа не всплывают, но видны на стадии перехвата)
["loadedmetadata", "play", "playing"].forEach(function (n) {
  document.addEventListener(n, function (e) {
    var v = e.target;
    if (!v || v.tagName !== "VIDEO" || isBackground(v)) return;
    if (area(v) > MIN_AREA && (!video || area(v) >= area(video))) { hook(v); return; }
    // Запустилось видео, которое спрятали мы сами (сайт открыл настоящий плеер в отдельном окне поверх страницы,
    // а на месте осталась заставка): снимаем наши стили, и плеер выбирается заново уже по этому видео
    // Окно сайта появляется не сразу, поэтому до 1,5 с страницу не трогаем и держимся за это видео.
    if (n !== "loadedmetadata" && v !== video && plan && hiddenByUs(v)) {
      restoreAll(); plan = null; focusTarget = null;
      prefer = v; preferUntil = Date.now() + 8000; holdUntil = Date.now() + 1500;
    }
  }, true);
});
var prefer = null, preferUntil = 0, holdUntil = 0;
function hiddenByUs(el) {
  for (var n = el, i = 0; n && i < 60; n = up(n), i++) if (n.__lzHidden) return true;
  return false;
}

/* ---------- команды Ложи → видео ---------- */
T.onCmd(function (c) {
  if (!c) return;
  if (c.cmd === "focus") { setFocus(!!c.on, true); return; }
  if (!video) return;
  if (c.cmd === "play") {
    // У заставки нет видеофайла (сайт загружает плеер по нажатию): нажимаем кнопку запуска самого сайта в центре плеера
    if (!video.currentSrc && video.readyState === 0) {
      var vr = video.getBoundingClientRect(), hit = document.elementFromPoint(vr.left + vr.width / 2, vr.top + vr.height / 2);
      if (hit && hit !== video) { try { hit.click(); } catch (x) {} return; }
    }
    var p = video.play();
    if (p && p.catch) p.catch(function () { send({ ev: "blocked" }); });
  } else if (c.cmd === "pause") {
    video.pause();
  } else if (c.cmd === "seek" && typeof c.t === "number") {
    try { video.currentTime = Math.max(0, c.t); } catch (x) {}
  } else if (c.cmd === "rate" && typeof c.r === "number") {
    try { video.playbackRate = Math.min(4, Math.max(0.25, c.r)); } catch (x) {}
  }
});

/* ---------- режим «только плеер» ---------- */
function up(n) {
  if (!n) return null;
  if (n.parentElement) return n.parentElement;
  var p = n.parentNode;
  return p && p.host ? p.host : null;
}
function touch(el) {
  if (el.__lz) return;
  el.__lz = 1; el.__lzOrig = el.getAttribute("style"); touched.push(el);
}
function st(el, props) {
  touch(el);
  for (var k in props) el.style.setProperty(k, props[k], "important");
}
function restoreAll() {
  for (var i = 0; i < touched.length; i++) {
    var el = touched[i];
    if (el.__lzOrig === null) el.removeAttribute("style"); else el.setAttribute("style", el.__lzOrig);
    delete el.__lz; delete el.__lzOrig; delete el.__lzHidden;
  }
  touched = []; keepSet = [];
}
function inside(r, tr) {   // сосед лежит внутри области плеера (кнопки управления, субтитры) — его оставляем
  var a = r.width * r.height;
  if (a <= 0) return false;
  var ix = Math.max(0, Math.min(r.right, tr.right + 4) - Math.max(r.left, tr.left - 4));
  var iy = Math.max(0, Math.min(r.bottom, tr.bottom + 4) - Math.max(r.top, tr.top - 4));
  return ix * iy >= 0.7 * a;
}

var ROOT = { position: "fixed", top: "0", left: "0", right: "0", bottom: "0", width: "100%", height: "100%",
  "max-width": "none", "max-height": "none", "min-width": "0", "min-height": "0", margin: "0", padding: "0",
  border: "0", transform: "none", "z-index": "2147483647", background: "#000", overflow: "hidden",
  opacity: "1", visibility: "visible", "float": "none" };
var FILL = { position: "absolute", top: "0", left: "0", width: "100%", height: "100%",
  "max-width": "none", "max-height": "none", "min-width": "0", "min-height": "0", margin: "0", padding: "0",
  border: "0", transform: "none", "float": "none" };
var ANC = { transform: "none", filter: "none", perspective: "none", contain: "none", "will-change": "auto",
  overflow: "visible", "clip-path": "none", "backdrop-filter": "none", margin: "0", padding: "0", border: "0" };
var PAGE = { overflow: "hidden", background: "#000", margin: "0", padding: "0", width: "100%", height: "100%" };

var plan = null;   // {target, root, fill[], anc[], page[]}

// кнопки управления плеером: пуск, пауза, полоса перемотки, громкость, полный экран
var CTL = 'button,input[type="range"],[role="slider"],[role="button"],[class*="control" i],[class*="progress" i],[class*="seek" i],[class*="volume" i],[class*="fullscreen" i],[aria-label*="play" i],[aria-label*="pause" i]';
// в блоке есть кнопки управления, которых нет во вложенном блоке inner
function ctlOutside(el, inner) {
  var l;
  try { l = el.querySelectorAll(CTL); } catch (e) { return false; }
  for (var i = 0; i < l.length && i < 400; i++) if (!inner.contains(l[i])) return true;
  return false;
}
function hasCtl(el) {
  if (!el || el.nodeType !== 1) return false;
  try { return el.matches(CTL) || !!el.querySelector(CTL); } catch (e) { return false; }
}

function isolate(target, keepRoot) {
  restoreAll();
  var tr = target.getBoundingClientRect();
  var chain = [target], n = up(target);
  while (n) { chain.push(n); n = up(n); }
  var bodyIdx = chain.length - 1;
  for (var i = 0; i < chain.length; i++) if (chain[i] === document.body) { bodyIdx = i; break; }
  // Сайт заменил видео внутри уже выбранного плеера (например, заставку — настоящим плеером). Раскладка сейчас
  // подогнана сайтом под растянутое окно, по ней корень вышел бы на всю страницу: оставляем прежний корень,
  // а всё, что лежит внутри него, считаем частью плеера.
  var ri = keepRoot ? chain.indexOf(keepRoot) : -1;
  if (ri > 0 && ri < bodyIdx) {
    for (var kk = 0; kk < ri; kk++) {
      var pp = chain[kk].parentNode;
      for (var cc = 0; pp && pp.children && cc < pp.children.length; cc++) if (pp.children[cc] !== chain[kk]) keepSet.push({ el: pp.children[cc], level: kk });
    }
    return plant(target, chain, bodyIdx, ri, false);
  }
  // запоминаем, кого из соседей оставить (пока страница ещё в исходном виде)
  for (var k = 0; k < bodyIdx; k++) {
    var par = chain[k].parentNode;
    if (!par || !par.children) continue;
    for (var c = 0; c < par.children.length; c++) {
      var s = par.children[c];
      if (s === chain[k] || SKIP_TAG.test(s.tagName)) continue;
      if (inside(s.getBoundingClientRect(), tr)) keepSet.push({ el: s, level: k });
    }
  }
  // корень плеера: поднимаемся, пока обёртка не сильно больше видео или внутри неё есть кнопки управления
  var ta = area(target), rootIdx = 0;
  for (var j = 1; j < bodyIdx; j++) {
    var hasKept = false;
    for (var q = 0; q < keepSet.length; q++) if (keepSet[q].level === j - 1) { hasKept = true; break; }
    if (area(chain[j]) <= ta * 1.6 + 2500 || hasKept) rootIdx = j; else break;
  }
  // кнопки управления лежат рядом с видео, но не поверх него (полоса под видео, панель, которая появляется
  // по касанию): корнем делаем блок, где они есть, если он не намного больше видео
  for (var j2 = rootIdx + 1; j2 < bodyIdx; j2++) {
    if (area(chain[j2]) > ta * 2.6 + 20000) break;
    if (ctlOutside(chain[j2], chain[j2 - 1])) rootIdx = j2;
  }
  var rootIsBody = false;
  if (rootIdx === bodyIdx - 1) {
    // видео лежит прямо в body, и рядом с ним есть кнопки управления: плеером делаем всю страницу
    for (var z = 0; z < keepSet.length; z++) if (keepSet[z].level === rootIdx) { rootIsBody = true; break; }
  }
  plant(target, chain, bodyIdx, rootIdx, rootIsBody);
}
// растянуть корень плеера на всё окно и спрятать остальное (корень уже выбран)
function plant(target, chain, bodyIdx, rootIdx, rootIsBody) {
  var fill = [];
  var rootEl = rootIsBody ? document.body : chain[rootIdx];
  var lastFill = rootIsBody ? bodyIdx : rootIdx;
  for (var f = 1; f < lastFill; f++) fill.push(chain[f]);
  var anc = [];
  for (var a = (rootIsBody ? bodyIdx + 1 : rootIdx + 1); a < chain.length; a++) anc.push(chain[a]);
  var page = [];
  if (document.documentElement) page.push(document.documentElement);
  if (document.body && !rootIsBody) page.push(document.body);
  plan = { target: target, root: rootEl, fill: fill, anc: anc, page: page, chain: chain, bodyIdx: bodyIdx, rootIsBody: rootIsBody,
    rootIdx: rootIsBody ? bodyIdx - 1 : rootIdx, lift: liftControls(chain, rootIsBody ? bodyIdx : rootIdx) };
  reassert();
}

// Внутри корня видео и его обёртки растягиваются (position: absolute) и закрыли бы кнопки плеера:
// панель, которая стояла под видео, ставим поверх его нижнего края, а наложенные кнопки — поверх видео
function liftControls(chain, rootIdx) {
  var out = [];
  for (var k = 0; k < rootIdx && k < chain.length; k++) {
    var par = chain[k].parentNode;
    if (!par || !par.children) continue;
    for (var c = 0; c < par.children.length; c++) {
      var s = par.children[c];
      if (s === chain[k] || SKIP_TAG.test(s.tagName)) continue;
      var cs;
      try { cs = getComputedStyle(s); } catch (e) { continue; }
      if (cs.position === "static" || cs.position === "relative" || cs.position === "sticky") {
        if (hasCtl(s)) out.push({ el: s, css: { position: "absolute", left: "0", right: "0", bottom: "0", top: "auto", width: "auto", "z-index": "2147483646", transform: "none" } });
      } else if (cs.zIndex === "auto") out.push({ el: s, css: { "z-index": "1" } });
    }
  }
  return out;
}

function reassert() {
  if (!plan) return;
  var p = plan, i;
  for (i = 0; i < p.anc.length; i++) if (p.anc[i] !== document.documentElement) st(p.anc[i], ANC);
  for (i = 0; i < p.page.length; i++) st(p.page[i], PAGE);
  st(p.root, ROOT);
  for (i = 0; i < p.fill.length; i++) st(p.fill[i], FILL);
  if (p.target !== p.root) st(p.target, FILL);
  if (p.target.tagName === "VIDEO") st(p.target, { "object-fit": "contain", background: "#000" });
  // прячем всё лишнее рядом с плеером и с его родителями: шапку, рекламу, комментарии, всплывающие окна
  for (i = 0; i < p.lift.length; i++) st(p.lift[i].el, p.lift[i].css);
  // внутри корня плеера ничего не прячем: там кнопки управления, в том числе те, что появляются по касанию
  for (var k = p.rootIdx; k < p.bodyIdx; k++) {
    var node = p.chain[k], par = node.parentNode;
    if (!par || !par.children) continue;
    for (var c = 0; c < par.children.length; c++) {
      var s = par.children[c];
      if (s === node || SKIP_TAG.test(s.tagName)) continue;
      var kept = false;
      for (var q = 0; q < keepSet.length; q++) if (keepSet[q].el === s) { kept = true; break; }
      if (kept) continue;
      st(s, { display: "none" }); s.__lzHidden = 1;
    }
  }
}

/* ---------- какой элемент растягивать ---------- */
function candidates() {
  var list = [], now = Date.now(), a;
  if (video && (a = area(video)) > MIN_AREA) list.push({ el: video, a: a });
  childFrames = childFrames.filter(function (c) { return now - c.seen < 3500 && c.el.isConnected; });
  for (var i = 0; i < childFrames.length; i++) {
    a = area(childFrames[i].el);
    if (a > MIN_AREA) list.push({ el: childFrames[i].el, a: a });
  }
  return list;
}
function chooseTarget() {
  var l = candidates(), best = null, cur = null, i;
  for (i = 0; i < l.length; i++) {
    if (!best || l[i].a > best.a) best = l[i];
    if (l[i].el === focusTarget) cur = l[i];
  }
  if (!best) return null;
  if (cur && best.a <= cur.a * 1.2) return cur.el;   // не прыгаем туда-сюда
  return best.el;
}
function iframeOf(win) {
  var fr = document.querySelectorAll("iframe");
  for (var i = 0; i < fr.length; i++) { try { if (fr[i].contentWindow === win) return fr[i]; } catch (e) {} }
  return null;
}
function setFocus(on, relay) {
  focusOn = !!on;
  if (!focusOn) { focusTarget = null; plan = null; restoreAll(); }
  // выключение/включение должно дойти и до кадров выше (шапка и реклама внешней страницы)
  if (relay && !isTop) { try { parent.postMessage({ __lozhaFocus: focusOn ? 1 : 0 }, "*"); } catch (e) {} }
}
addEventListener("message", function (e) {
  var m = e.data;
  if (!m || typeof m !== "object") return;
  if (m.__lozhaChild) {
    var f = iframeOf(e.source);
    if (!f) return;
    for (var i = 0; i < childFrames.length; i++) if (childFrames[i].el === f) { childFrames[i].seen = Date.now(); return; }
    childFrames.push({ el: f, seen: Date.now() });
  } else if (m.__lozhaFocus !== undefined) {
    setFocus(!!m.__lozhaFocus, true);
  }
});

/* ---------- основной цикл ---------- */
var dirty = false, lastReassert = 0, mq = 0;
// Корень плеера считается по раскладке страницы. Пока HTML ещё скачивается, на странице только её начало
// (например, видео есть, а описания под ним ещё нет), и корень выбирался слишком большим — тогда куски страницы
// оказывались поверх видео. Поэтому плеер растягиваем, только когда страница прочитана целиком (DOMContentLoaded);
// до этого её и так закрывает заставка «Загружаем плеер…».
var stat = window.__lozhaStat = { ticks: 0, ms: 0 };   // сколько времени скрипт занимает на странице (для диагностики)
function tick() {
  var t0 = performance.now();
  var now = Date.now();
  if (prefer && (now > preferUntil || !prefer.isConnected)) prefer = null;
  var v = prefer && area(prefer) > MIN_AREA ? prefer : pickVideo();
  if (v && area(v) > MIN_AREA) hook(v);
  if (video) post("time");
  var tgt = focusOn && document.readyState !== "loading" && now >= holdUntil ? chooseTarget() : null;
  if (tgt !== focusTarget) {
    focusTarget = tgt;
    var oldRoot = plan && plan.root !== document.body && plan.root.contains && plan.root.contains(tgt) ? plan.root : null;
    if (tgt) { isolate(tgt, oldRoot); lastReassert = now; dirty = false; } else { plan = null; restoreAll(); }
  } else if (tgt && (dirty || now - lastReassert > 2000)) {
    reassert(); lastReassert = Date.now(); dirty = false;
  }
  sendInfo();
  // вложенный кадр сообщает внешней странице «здесь плеер», чтобы она спрятала всё остальное вокруг кадра
  if (!isTop && (video || childFrames.length)) { try { parent.postMessage({ __lozhaChild: 1 }, "*"); } catch (e) {} }
  stat.ticks++; stat.ms += performance.now() - t0;
}
setInterval(tick, 300);
// всплывающие окна и реклама, появившиеся позже, прячем быстро, но изменения внутри плеера и в уже скрытых блоках не трогаем
function relevant(rec) {
  if (!rec.addedNodes || !rec.addedNodes.length) return false;
  var t = rec.target;
  if (plan && plan.root && plan.root.contains && plan.root.contains(t)) return false;
  for (var n = t, i = 0; n && n !== document.body && i < 40; n = n.parentNode, i++) if (n.__lzHidden) return false;
  return true;
}
function watchChanges() {
  var rootEl = document.documentElement;
  // скрипт стартует раньше страницы: пока корня нет, ждём (иначе наблюдатель молча не запустится)
  if (!rootEl) { setTimeout(watchChanges, 30); return; }
  try {
    new MutationObserver(function (recs) {
      if (!plan) return;
      var hit = false;
      for (var i = 0; i < recs.length && !hit; i++) hit = relevant(recs[i]);
      if (!hit || mq) return;
      dirty = true;
      mq = setTimeout(function () { mq = 0; if (plan) { reassert(); lastReassert = Date.now(); dirty = false; } }, 150);
    }).observe(rootEl, { childList: true, subtree: true });
  } catch (e) {}
}
watchChanges();

// Если на странице нет ни видео, ни крупных кадров, значит, плеер появится только по нажатию:
// сообщаем Ложе, чтобы она не держала заставку, а показала страницу
function idleCheck() {
  if (video || collect().length) return;
  var fr = document.querySelectorAll("iframe");
  for (var i = 0; i < fr.length; i++) if (area(fr[i]) > MIN_AREA) return;
  send({ ev: "idle" });
}
function scheduleIdle() { setTimeout(idleCheck, 450); }
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", scheduleIdle); else scheduleIdle();
// что видно на странице: видео, кадры, запросы с ошибкой и медленные запросы (для «Диагностики плеера»)
var errLog = [];
addEventListener("error", function (e) {
  var t = e.target;
  if (t && t !== window && t.tagName && errLog.length < 40) errLog.push({ k: t.tagName.toLowerCase(), u: String(t.currentSrc || t.src || t.href || "").slice(0, 200) });
}, true);
var lastInfo = 0, lastInfoKey = "";
function sendInfo() {
  var now = Date.now();
  if (now - lastInfo < 2000) return;
  if (video && now - startedAt > 30000) return;      // видео давно найдено — достаточно
  lastInfo = now;
  try {
    var vids = collect().slice(0, 6).map(function (v) {
      var r = v.getBoundingClientRect();
      return { w: Math.round(r.width), h: Math.round(r.height), rs: v.readyState, ns: v.networkState, err: v.error ? v.error.code : 0, src: String(v.currentSrc || v.src || "").slice(0, 160) };
    });
    var frs = [].slice.call(document.querySelectorAll("iframe"), 0, 8).map(function (f) {
      var r = f.getBoundingClientRect();
      return { w: Math.round(r.width), h: Math.round(r.height), src: String(f.src || "").slice(0, 160) };
    });
    var bad = [], slow = [], rs = performance.getEntriesByType("resource");
    for (var i = 0; i < rs.length; i++) {
      var en = rs[i];
      if (en.responseStatus >= 400) bad.push({ u: en.name.slice(0, 160), s: en.responseStatus });
      var ttfb = en.responseStart - en.requestStart;
      if (ttfb > 800) slow.push({ u: en.name.slice(0, 160), t: Math.round(ttfb) });
    }
    slow.sort(function (a, b) { return b.t - a.t; });
    var info = { ev: "info", vids: vids, frames: frs, bad: bad.slice(-10), slow: slow.slice(0, 5), errs: errLog.slice(-10) };
    var key = JSON.stringify([info.vids, info.frames, info.bad, info.slow, info.errs]);
    if (key !== lastInfoKey) { lastInfoKey = key; send(info); }
  } catch (e) {}
}
// сколько заняла загрузка самой страницы (для «Диагностики плеера»)
var mainFrame = isTop || (T.wantsDom && window.parent === window.top);
function sendPerf() {
  try {
    var n = performance.getEntriesByType("navigation")[0];
    if (!n) return;
    send({ ev: "perf", main: mainFrame, ttfb: Math.round(n.responseStart), dcl: Math.round(n.domContentLoadedEventEnd), load: Math.round(n.loadEventEnd),
      st: (n.serverTiming || []).map(function (x) { return { n: x.name, d: Math.round(x.duration), s: x.description }; }) });
  } catch (e) {}
}
if (mainFrame) {
  if (document.readyState === "complete") setTimeout(sendPerf, 200); else addEventListener("load", function () { setTimeout(sendPerf, 200); });
}

if (T.wantsDom) {
  var domSent = function () { send({ ev: "dom" }); };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", domSent); else domSent();
}

// встроенный браузер (прокси): сообщаем Ложе настоящий адрес и заголовок страницы, чтобы показать их в адресной строке.
// В приложениях это делает сам WebView, там ядро в браузер не встраивается.
if (T.wantsDom && mainFrame && !focusOn) {
  var realUrl = function () {
    try {
      var q = new URLSearchParams(location.search).get("url");
      if (q) return q + location.hash;
      if (typeof P !== "undefined") return new URL(location.pathname + location.search + location.hash, P).href;   // сайт сменил адрес сам (history.pushState)
    } catch (e) {}
    return location.href;
  };
  var lastNav = "";
  var navCheck = function () {
    var u = realUrl(), t = document.title || "";
    if (u + "|" + t === lastNav) return;
    lastNav = u + "|" + t;
    send({ ev: "nav", url: u, title: t });
  };
  navCheck();
  setInterval(navCheck, 500);
}

})();
