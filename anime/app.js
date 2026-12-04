(() => {
  const $ = (s) => document.querySelector(s);
  const el = (tag, cls, txt) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (txt != null) n.textContent = txt;
    return n;
  };
  const PAGE = 24;
    const roadName = (r, i) => { const s = String((r && r.s) || "").trim(); return "线路 " + (/^[\x20-\x7e]{1,6}$/.test(s) ? i + 1 : (s || i + 1)); };
  const FAV_KEY = "yykf.fav";
  const POS_KEY = "yykf.pos";

  const state = { index: [], meta: null, tab: "hot", shown: PAGE, detail: new Map(), filters: { cls: "", year: "", st: "" } };
  const META_TEXT = { v: "" };

  const safeGet = (k, d) => {
    try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; }
  };
  const safeSet = (k, v) => {
    try { localStorage.setItem(k, JSON.stringify(v)); } catch {}
  };

  // 本地缓存：老 iPad 每次导航都重新下载+解压 188KB 索引很贵，命中缓存直接跳过网络
  const CACHE_PREFIX = "yykf.c2.";
  function cacheGet(key, ttlMs) {
    try {
      const o = JSON.parse(localStorage.getItem(CACHE_PREFIX + key));
      if (o && Date.now() - o.t < ttlMs) return o.v;
    } catch {}
    return undefined;
  }
  function cacheSet(key, v) {
    try { localStorage.setItem(CACHE_PREFIX + key, JSON.stringify({ t: Date.now(), v })); } catch {}
  }


  // 源站字段很脏：year 偶尔是「2000至90年代」这种范围串，area 实际是「十月」这种季节
  function fmtYear(y) {
    const t = String(y || "").trim();
    if (!t) return "";
    if (/^\d{4}$/.test(t)) return t;
    let m = t.match(/^(\d{4})至(\d{2})年代$/);
    if (m) return m[2] + "年代";
    m = t.match(/^(\d{4})\s*[-~至到]\s*(\d{4})$/);
    if (m) return m[1] + "-" + m[2];
    m = t.match(/^(\d{2})年代$/);
    if (m) return m[1] + "年代";
    if (/^\d{4}年?$/.test(t)) return t.replace(/年$/, "");
    return t.length > 8 ? t.slice(0, 8) : t;
  }

  const SEASON = { "一月": 1, "二月": 2, "三月": 3, "四月": 4, "五月": 5, "六月": 6, "七月": 7, "八月": 8, "九月": 9, "十月": 10, "十一月": 11, "十二月": 12 };
  function fmtSeason(a) {
    const t = String(a || "").trim();
    if (!t) return "";
    if (SEASON[t]) return SEASON[t] + "月档";
    if (/^\d{1,2}月$/.test(t)) return t;
    return "";
  }

  let toastTimer;
  function toast(msg) {
    const t = $("#toast");
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (t.hidden = true), 2200);
  }

  function show(id) {
    const cur = $("#playerView");
    if (cur && !cur.hidden && id !== "playerView") stopVideo();
    for (const v of document.querySelectorAll(".view")) v.hidden = v.id !== id;
  }

  // 退出播放页就停：暂停 + 断开连接（否则音频还在响、还继续吃 400MB 流量）
  function stopVideo() {
    const v = $("#video");
    if (!v) return;
    try {
      if (!v.paused) v.pause();
      const t = v.currentTime;
      const k = v.dataset.pos;
      if (k && t > 20) {
        const all = safeGet(POS_KEY, {});
        all[k] = t;
        safeSet(POS_KEY, all);
      }
    } catch {}
    v.oncanplay = null;
    v.onended = null;
    v.ontimeupdate = null;
    v.onloadedmetadata = null;
    try {
      v.removeAttribute("src");
      v.load();
    } catch {}
  }

  function fmt(n) { return n >= 10000 ? (n / 10000).toFixed(1) + "万" : String(n); }

  function favSet() {
    const a = safeGet(FAV_KEY, []);
    return new Set(Array.isArray(a) ? a : []);
  }

  function card(item) {
    const a = el("a", "card");
    a.href = "#/d/" + item.i;
    const img = el("img");
    img.src = item.p;
    img.alt = item.n;
    img.loading = "lazy";
    img.decoding = "async";
    img.referrerPolicy = "no-referrer";
    img.addEventListener("error", () => { img.style.opacity = ".25"; });
    const body = el("div", "c-body");
    const name = el("div", "c-name", item.n);
    const sub = el("div", "c-sub");
    const left = el("span", null, fmtYear(item.y) || "—");
    const right = el("span", "score", item.s || "");
    sub.append(left, right);
    body.append(name, sub);
    a.append(img, body);
    return a;
  }

  function renderGrid(box, items) {
    box.innerHTML = "";
    const frag = document.createDocumentFragment();
    items.forEach((it, i) => {
      const c = card(it);
      const img = c.querySelector("img");
      if (img) img.fetchPriority = i < 5 ? "high" : "low";
      frag.append(c);
    });
    box.append(frag);
  }

  function sortedForTab() {
    const idx = state.index.slice();
    if (state.tab === "new") {
      idx.sort((a, b) => String(b.y).localeCompare(String(a.y)) || String(a.n).localeCompare(String(b.n)));
    } else if (state.tab === "fav") {
      const favs = favSet();
      return idx.filter((x) => favs.has(String(x.i)));
    } else {
      idx.sort((a, b) => Number(b.s || 0) - Number(a.s || 0) || String(a.n).localeCompare(String(b.n)));
    }
    return idx;
  }

  // ---------- 分类 ----------
  const classesOf = (it) => String(it.k || "").split(/[,，、]/).map((x) => x.trim()).filter(Boolean);
  const isDone = (it) => /完结|已完|全集|完結|全\d+集/i.test(String(it.r || ""));

  function classCounts() {
    const m = new Map();
    for (const it of state.index) for (const c of classesOf(it)) m.set(c, (m.get(c) || 0) + 1);
    return [...m].sort((a, b) => b[1] - a[1]);
  }

  function yearList() {
    const m = new Map();
    for (const it of state.index) {
      const y = String(it.y || "");
      if (/^\d{4}$/.test(y)) m.set(y, (m.get(y) || 0) + 1);
    }
    return [...m].sort((a, b) => b[0].localeCompare(a[0])).slice(0, 12).map((x) => x[0]);
  }

  function applyFilters(list) {
    const f = state.filters;
    if (!f.cls && !f.year && !f.st) return list;
    return list.filter((it) => {
      if (f.cls && !classesOf(it).includes(f.cls)) return false;
      if (f.year && String(it.y) !== f.year) return false;
      if (f.st === "done" && !isDone(it)) return false;
      if (f.st === "air" && isDone(it)) return false;
      return true;
    });
  }

  function chipRow(label, opts, key) {
    const row = el("div", "frow");
    row.dataset.key = key;
    row.append(el("span", "flabel", label));
    for (const o of opts) {
      const b = el("button", "chip" + (o.val === state.filters[key] ? " on" : ""), o.text);
      b.dataset.val = o.val;
      b.onclick = () => {
        state.filters[key] = o.val === state.filters[key] ? "" : o.val;
        state.shown = PAGE;
        renderHome();
      };
      row.append(b);
    }
    return row;
  }

  function buildFilters(bar) {
    bar.innerHTML = "";
    if (!classCounts().length) {
      const tip = el("p", "empty", "类型数据还没加载好，下拉刷新一次试试");
      bar.append(tip);
    }
    const cls = classCounts().slice(0, 16).map((x) => ({ val: x[0], text: x[0] }));
    bar.append(chipRow("类型", [{ val: "", text: "全部" }, ...cls], "cls"));
    bar.append(chipRow("年份", [{ val: "", text: "全部" }, ...yearList().map((y) => ({ val: y, text: y }))], "year"));
    bar.append(chipRow("状态", [
      { val: "", text: "全部" },
      { val: "air", text: "连载中" },
      { val: "done", text: "已完结" },
    ], "st"));
  }

  function setMeta(text) {
    const line = $("#metaLine");
    if (!META_TEXT.v) META_TEXT.v = line.textContent;
    line.textContent = text || META_TEXT.v;
  }

  function renderHome() {
    show("homeView");
    const all = sortedForTab();
    const bar = $("#filterBar");
    bar.hidden = state.tab !== "cat";
    if (state.tab === "cat" && bar.dataset.built !== "1") {
      buildFilters(bar);
      bar.dataset.built = "1";
    }
    if (state.tab === "cat") {
      // 只刷新选中态，不重建 chips
      for (const b of bar.querySelectorAll(".frow")) {
        const key = b.dataset.key;
        for (const c of b.querySelectorAll(".chip")) c.classList.toggle("on", c.dataset.val === state.filters[key]);
      }
    }
    if (state.tab === "fav") {
      renderGrid($("#grid"), all);
      $("#moreWrap").hidden = true;
      if (!all.length) toast("还没有收藏，进详情页点「收藏」");
      return;
    }
    const list = state.tab === "cat" ? applyFilters(all) : all;
    setMeta(state.tab === "cat" ? `共 ${list.length} 部 · 更新于 ${(state.meta || {}).updated || ""}`.trim() : "");
    renderGrid($("#grid"), list.slice(0, state.shown));
    $("#moreWrap").hidden = list.length <= state.shown;
  }

  function doSearch(q) {
    const kw = q.trim().toLowerCase();
    if (!kw) return;
    const parts = kw.split(/\s+/).filter(Boolean);
    const hits = state.index.filter((it) => {
      const hay = (it.n + " " + (it.a || "") + " " + (it.y || "")).toLowerCase();
      return parts.every((p) => hay.includes(p));
    });
    show("searchView");
    $("#kw").textContent = q;
    renderGrid($("#searchGrid"), hits.slice(0, 200));
    $("#searchEmpty").hidden = hits.length > 0;
  }

  // 索引存成数组行（体积小、解析快），这里补回对象形状
  const IDX_KEYS = ["i", "n", "p", "y", "a", "s", "r", "e", "t", "k"];
  function normIndex(rows) {
    if (!Array.isArray(rows)) return [];
    return rows.map((r) => {
      if (!Array.isArray(r)) return r;
      const o = {};
      for (let k = 0; k < IDX_KEYS.length; k++) o[IDX_KEYS[k]] = r[k] == null ? "" : r[k];
      return o;
    });
  }

  // 老版本缓存里没有类型列（第 10 位），命中也不能用，否则分类页会是空的
  function indexUsable(v) {
    if (!Array.isArray(v) || !v.length) return false;
    const r = v[0];
    if (!Array.isArray(r)) return false;
    const withClass = v.filter((x) => Array.isArray(x) && x.length >= 10 && x[9]).length;
    return withClass >= v.length * 0.5;
  }

  async function fetchJson(url, cache = "force-cache", skipLocal = false) {
    const ttl = url.indexOf("index.json.gz") >= 0 ? 6 * 3600e3 : 30 * 864e5;
    const hit = skipLocal ? undefined : cacheGet(url, ttl);
    if (hit !== undefined) {
      if (url.indexOf("index.json.gz") < 0 || indexUsable(hit)) return hit;
    }
    const r = await fetch(url, { cache });
    if (!r.ok) throw new Error("HTTP " + r.status);
    if (url.endsWith(".gz")) {
      if (typeof DecompressionStream === "undefined") throw new Error("浏览器太旧，请升级 iOS");
      const text = await new Response(r.body.pipeThrough(new DecompressionStream("gzip"))).text();
      const data = JSON.parse(text);
      cacheSet(url, data);
      return data;
    }
    const data = await r.json();
    cacheSet(url, data);
    return data;
  }

  // 目录：本地缓存、SW 缓存、浏览器缓存三层都可能给旧版（没有类型列），发现就当没拿到重取
  async function loadIndex() {
    let data = await fetchJson("data/index.json.gz", "no-cache");
    if (indexUsable(data)) return data;
    try { localStorage.removeItem(CACHE_PREFIX + "data/index.json.gz"); } catch {}
    data = await fetchJson("data/index.json.gz", "reload", true);
    return data;
  }

  async function getDetail(id) {
    if (state.detail.has(id)) return state.detail.get(id);
    const d = await fetchJson("data/d/" + id + ".json.gz");
    state.detail.set(id, d);
    return d;
  }

  async function renderDetail(id) {
    show("detailView");
    $("#dName").textContent = "加载中";
    let d;
    try {
      d = await getDetail(id);
    } catch (e) {
      $("#dName").textContent = "加载失败";
      toast("详情加载失败，刷新试试");
      return;
    }
    $("#dName").textContent = d.n;
    $("#dTitle").textContent = d.n;
    $("#dPic").src = d.p;
    $("#dPic").alt = d.n;
    $("#dTags").textContent = [fmtYear(d.y), fmtSeason(d.a), d.s ? "评分 " + d.s : "", d.r].filter(Boolean).join(" · ");
    const clsBox = $("#dCls");
    clsBox.innerHTML = "";
    for (const c of classesOf({ k: d.k || (state.index.find((x) => String(x.i) === String(d.i)) || {}).k })) {
      const a = el("a", null, c);
      a.href = "#/c/" + encodeURIComponent(c);
      clsBox.append(a);
    }
    const desc = (d.c || "").trim();
    $("#dBlurb").textContent = (d.b || "") && !desc.startsWith((d.b || "").slice(0, 12)) ? d.b : "";
    $("#dDesc").textContent = (d.c || "").trim();
    const favBtn = $("#favBtn");
    const syncFav = () => {
      const favs = favSet();
      favBtn.textContent = favs.has(String(d.i)) ? "已收藏" : "收藏";
    };
    syncFav();
    favBtn.onclick = () => {
      const favs = favSet();
      if (favs.has(String(d.i))) favs.delete(String(d.i));
      else favs.add(String(d.i));
      safeSet(FAV_KEY, [...favs]);
      syncFav();
      toast(favs.has(String(d.i)) ? "收藏了" : "取消了");
    };
    $("#playFirst").onclick = () => play(d, 0, 0);

    const roads = $("#dRoads");
    roads.innerHTML = "";
    d.g.forEach((road, ri) => {
      roads.append(el("h3", null, roadName(road, ri)));
      const wrap = el("div", "eps");
      road.e.forEach((ep, ei) => {
        const b = el("button", "ep", ep.n || String(ei + 1));
        b.onclick = () => play(d, ri, ei);
        wrap.append(b);
      });
      roads.append(wrap);
    });
  }

  function posKey(id, road, ep) { return id + "|" + road + "|" + ep; }

  async function play(d, ri, ei) {
    show("playerView");
    const road = d.g[ri] || d.g[0];
    const ep = road.e[ei] || road.e[0];
    const v = $("#video");
    if (v.src) { try { v.pause(); } catch {} }
    $("#epLabel").textContent = `${d.n} · ${roadName(road, ri)} · 第 ${ep.n || ei + 1} 集`;
    v.preload = "metadata";
    v.poster = d.p || "";
    v.src = ep.u;
    const k = posKey(d.i, ri, ei);
    v.dataset.pos = k;
    const positions = safeGet(POS_KEY, {});
    const saved = Number(positions[k] || 0);
    v.onloadedmetadata = () => {
      if (saved > 20 && saved < (v.duration || 0) - 15) {
        try { v.currentTime = saved; } catch {}
        toast("已接着上次看到的位置");
      }
    };
    v.oncanplay = () => {
      v.oncanplay = null;
      v.play().catch(() => {});
    };
    let last = 0;
    v.ontimeupdate = () => {
      const now = Date.now();
      if (now - last < 5000) return;
      last = now;
      const all = safeGet(POS_KEY, {});
      all[k] = v.currentTime;
      safeSet(POS_KEY, all);
    };
    const go = (delta) => {
      let nr = ri, ne = ei + delta;
      if (ne >= road.e.length) { nr = ri + 1; ne = 0; }
      if (ne < 0) { nr = ri - 1; ne = nr >= 0 ? d.g[nr].e.length - 1 : 0; }
      if (nr < 0) nr = 0, ne = 0;
      if (nr < d.g.length) play(d, nr, ne);
      else toast("已经是最后一集了");
    };
    $("#nextEp").onclick = () => go(1);
    $("#prevEp").onclick = () => go(-1);

    const list = $("#playerEps");
    list.innerHTML = "";
    road.e.forEach((e, i) => {
      const b = el("button", "ep" + (i === ei ? " now" : ""), e.n || String(i + 1));
      b.onclick = () => play(d, ri, i);
      list.append(b);
    });
    v.onended = () => go(1);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function syncTabs() {
    for (const x of document.querySelectorAll(".tab")) x.classList.toggle("active", x.dataset.tab === state.tab);
  }

  function openClass(cls) {
    state.tab = "cat";
    state.filters = { cls, year: "", st: "" };
    state.shown = PAGE;
    syncTabs();
    renderHome();
  }

  function route() {
    const h = location.hash.replace(/^#\/?/, "");
    const [, kind, a, b] = h.match(/^(?:(s|d|p|c)\/(.*)$)?/) || [];
    if (!kind) {
      renderHome();
      return;
    }
    if (kind === "s") { doSearch(decodeURIComponent(a || "")); $("#q").value = decodeURIComponent(a || ""); return; }
    if (kind === "c") { openClass(decodeURIComponent(a || "")); return; }
    if (kind === "d") { renderDetail(a); return; }
    if (kind === "p") {
      const [id, ri] = a.split(".");
      getDetail(id).then((d) => play(d, Number(ri) || 0, 0)).catch(() => toast("打不开这一集"));
    }
  }

  async function boot() {
    try {
      const [idx, meta] = await Promise.all([
        loadIndex(),
        fetch("data/meta.json", { cache: "no-cache" }).then((r) => r.json()).catch(() => null),
      ]);
      state.index = normIndex(idx);
      state.meta = meta;
      if (meta) $("#metaLine").textContent = `共 ${meta.count} 部 · 更新于 ${meta.updated}`;
    } catch (e) {
      toast("目录加载失败，请刷新");
      return;
    }
    $("#searchForm").onsubmit = (ev) => {
      ev.preventDefault();
      const q = $("#q").value.trim();
      if (q) location.hash = "#/s/" + encodeURIComponent(q);
    };
    $("#tabs").onclick = (ev) => {
      const t = ev.target.closest(".tab");
      if (!t) return;
      state.tab = t.dataset.tab;
      state.shown = PAGE;
      syncTabs();
      renderHome();
    };
    $("#moreBtn").onclick = () => {
      state.shown += PAGE * 2;
      renderHome();
    };
    window.addEventListener("hashchange", route);
    route();
  }

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) stopVideo();
  });
  window.addEventListener("pagehide", stopVideo);

  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
  boot();
})();
