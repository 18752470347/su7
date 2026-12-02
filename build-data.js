/**
 * 片单抓取 → data.json
 *
 * 数据分两部分：
 *   1. res  —— 影视资源站，条目自带 m3u8 直链，浏览器用 hls.js 直接播（主力）
 *   2. 各平台 —— 爱奇艺/腾讯/优酷/B站 的页面链接，仅作导航（播放需要解析接口）
 *
 * 运行：node build-data.js
 * GitHub Actions 每 6 小时自动跑一次。
 */
const fs = require("fs");

const UA_PC =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";
const UA_BOT = "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)";

async function req(url, headers = {}, ua = UA_PC, tries = 2) {
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(url, {
        headers: { "User-Agent": ua, "Accept-Language": "zh-CN,zh;q=0.9", ...headers },
        signal: AbortSignal.timeout(20000),
      });
      if (r.ok) return await r.text();
    } catch (e) {
      if (i === tries - 1) throw e;
    }
  }
  throw new Error("request failed: " + url);
}

const log = (...a) => console.log(...a);

const clean = (s) =>
  String(s || "")
    .replace(/<[^>]+>/g, "")
    .replace(/&quot;/g, '"').replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&#39;/g, "'")
    .replace(/\s+/g, " ").trim();

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* =========================================================
   一、影视资源站（自带 m3u8，浏览器可直接播）
   ========================================================= */
const RES_SITES = [
  { name: "rycj",    base: "https://cj.rycjapi.com/api.php/provide/vod/" },
  { name: "360zy",   base: "https://360zy.com/api.php/provide/vod/" },
  { name: "dyttzy",  base: "https://caiji.dyttzyapi.com/api.php/provide/vod/" },
  { name: "ffzy",    base: "https://api.ffzyapi.com/api.php/provide/vod/" },
  { name: "modu",    base: "https://caiji.moduapi.cc/api.php/provide/vod/" },
  { name: "ikun",    base: "https://ikunzyapi.com/api.php/provide/vod/" },
  { name: "bfzy",    base: "https://bfzyapi.com/api.php/provide/vod/" },
  { name: "apibdzy", base: "https://api.apibdzy.com/api.php/provide/vod/" },
  { name: "hongniu", base: "https://www.hongniuzy2.com/api.php/provide/vod/" },
];

/** 从苹果CMS 的 vod_play_url 里取第一个 m3u8 */
function pickM3u8(playUrl) {
  const parts = String(playUrl || "").split("#");
  for (const p of parts) {
    const u = (p.includes("$") ? p.split("$")[1] : p).trim();
    if (u && /^https?:\/\/.+\.m3u8/i.test(u)) return u;
  }
  return "";
}

/** 按 type_name 归类（这些站的 t 参数会被忽略，只能在本地分类） */
const RES_RULES = [
  ["anime", /动漫|动画/],
  ["show", /综艺/],
  ["tv", /剧/],
  ["movie", /电影|片$/],
];
function classify(typeName) {
  const s = String(typeName || "");
  if (/解说|预告|花絮/.test(s)) return "";
  for (const [cat, re] of RES_RULES) if (re.test(s)) return cat;
  return "";
}

/**
 * 验证 m3u8 能否在浏览器播：
 * 必须有 CORS 头，内容必须是 #EXTM3U
 */
async function verifyM3u8(url) {
  try {
    const r = await fetch(url, {
      headers: { "User-Agent": UA_PC, Origin: "https://github.io", Range: "bytes=0-600" },
      signal: AbortSignal.timeout(9000),
    });
    if (!r.headers.get("access-control-allow-origin")) return false;
    const t = (await r.text()).trim();
    return /^#EXTM3U/.test(t);
  } catch (e) {
    return false;
  }
}

/** 限并发验证，保持原顺序 */
async function verifyAll(items, limit = 12) {
  const good = [];
  let i = 0;
  async function worker() {
    while (i < items.length) {
      const it = items[i++];
      if (await verifyM3u8(it.u)) good.push(it);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  const order = new Map(items.map((x, n) => [x, n]));
  good.sort((a, b) => order.get(a) - order.get(b));
  return good;
}

async function fetchResources() {
  const buckets = { movie: [], tv: [], show: [], anime: [] };
  const seen = new Set();
  const CAND = 90;   // 每类先攒候选，验证后再筛
  let moviesEmpty = 0;

  for (const site of RES_SITES) {
    let got = 0, pages = 0;
    for (let pg = 1; pg <= 25; pg++) {
      let j;
      try {
        j = JSON.parse(await req(
          site.base + "?ac=detail&pg=" + pg,
          { Accept: "application/json,text/plain,*/*" }, UA_PC, 1));
      } catch (e) { break; }

      const list = j.list || [];
      if (!list.length) break;
      pages++;

      for (const it of list) {
        const p = pickM3u8(it.vod_play_url);
        if (!p) continue;
        const cat = classify(it.type_name);
        if (!cat) continue;
        const name = clean(it.vod_name).slice(0, 40);
        if (!name || seen.has(name)) continue;
        if (buckets[cat].length >= CAND) continue;
        seen.add(name);
        got++;
        buckets[cat].push({
          t: name,
          u: p,
          i: it.vod_pic || "",
          r: clean(it.vod_remarks || "").slice(0, 16),
          y: String(it.vod_year || "").slice(0, 4),
          g: clean(it.type_name || "").slice(0, 8),
          from: site.name,
        });
      }
      await sleep(110);

      // 只有电影还没攒够，其他三类满了也没用，继续翻是为了找电影
      const needMore = Object.values(buckets).some((b) => b.length < CAND);
      if (!needMore) break;
    }

    log("  " + site.name.padEnd(9) + " " + pages + " 页 → 新增 " + got + " | 累计 " +
      Object.entries(buckets).map(([k, v]) => k + "=" + v.length).join(" "));

    if (Object.values(buckets).every((b) => b.length >= CAND)) {
      log("  候选已满，提前停止");
      break;
    }
    // 连续两个站都没补到电影，就别再往下耗时间了
    if (buckets.movie.length === moviesEmpty && buckets.movie.length < 30) {
      moviesEmpty = buckets.movie.length;
    } else {
      moviesEmpty = buckets.movie.length;
    }
  }

  log("  验证 m3u8 可播性...");
  const out = {};
  for (const cat of Object.keys(buckets)) {
    const good = await verifyAll(buckets[cat], 12);
    out[cat] = good.slice(0, 40);
    log("    " + cat + ": 候选 " + buckets[cat].length + " → 可播 " + good.length + " → 保留 " + out[cat].length);
  }
  return out;
}

/* =========================================================
   二、各平台页面链接（导航用）
   ========================================================= */
const KEYWORDS = {
  movie: ["电影", "热播电影", "院线电影", "高分电影"],
  tv: ["电视剧", "热播电视剧", "国产剧", "美剧"],
  show: ["综艺", "热播综艺", "真人秀"],
  anime: ["动漫", "国漫", "动画电影"],
};

/* ---------- B站 PGC 影视榜 ---------- */
async function bili(seasonType) {
  const txt = await req(
    "https://api.bilibili.com/pgc/season/rank/web/list?season_type=" + seasonType + "&day=3",
    { Referer: "https://www.bilibili.com/" });
  const j = JSON.parse(txt);
  const list = (j && j.result && j.result.list) || (j && j.data && j.data.list) || [];
  return list
    .filter((v) => v.title && (v.url || v.season_id))
    .map((v) => ({
      t: clean(v.title).slice(0, 40),
      u: v.url && /^https?:/.test(v.url) ? v.url : "https://www.bilibili.com/bangumi/play/ss" + v.season_id,
      i: (v.cover || v.pic || "").replace(/^http:/, "https:"),
    }));
}

/* ---------- 腾讯频道页 ---------- */
const TX_BAD = new Set(["腾讯视频", "电影", "电视剧", "综艺", "动漫", "少儿", "纪录片", "首页", "会员", "频道", "更多"]);

async function tencent(channel) {
  const html = await req("https://v.qq.com/channel/" + channel, { Referer: "https://v.qq.com/" }, UA_BOT);
  const out = [];
  const seen = new Set();

  const names = {};
  for (const m of html.matchAll(
    /"@type"\s*:\s*"Movie"[^{}]{0,400}?"name"\s*:\s*"([^"]{2,50})"[^{}]{0,400}?"url"\s*:\s*"https:\/\/v\.qq\.com\/x\/cover\/(mzc[0-9a-z]{8,16})\.html"/g
  )) {
    const nm = clean(m[1]);
    if (nm && !TX_BAD.has(nm)) names[m[2]] = nm;
  }

  const reCid = /cid:"(mzc[0-9a-z]{8,16})"/g;
  let m;
  while ((m = reCid.exec(html)) && out.length < 30) {
    const cid = m[1];
    if (seen.has(cid)) continue;
    const win = html.slice(m.index, m.index + 900).split("},{")[0];
    const pic = (win.match(/smallCoverPic:"([^"]+)"/) || win.match(/coverPic:"([^"]+)"/) || [])[1] || "";
    const t1 = (win.match(/title:"([^"]{2,50})"/) || [])[1] || "";
    const t2 = (win.match(/subTitle:"([^"]{2,60})"/) || [])[1] || "";
    const name = names[cid] || clean(t1) || clean(t2) || "";
    if (!name || TX_BAD.has(name)) continue;
    seen.add(cid);
    out.push({
      t: name.slice(0, 42),
      u: "https://v.qq.com/x/cover/" + cid + ".html",
      i: pic.replace(/^http:/, "https:"),
    });
  }
  for (const cid in names) {
    if (seen.has(cid) || out.length >= 30) continue;
    seen.add(cid);
    out.push({ t: names[cid].slice(0, 42), u: "https://v.qq.com/x/cover/" + cid + ".html", i: "" });
  }
  return out;
}

/* ---------- 爱奇艺搜索 ---------- */
async function iqiyi(keyword) {
  const txt = await req(
    "https://mesh.if.iqiyi.com/portal/lw/search/homePageV3?key=" + encodeURIComponent(keyword),
    { Referer: "https://so.iqiyi.com/" });
  const j = JSON.parse(txt);
  const out = [];
  const seen = new Set();
  const walk = (o, d = 0) => {
    if (!o || d > 9) return;
    if (Array.isArray(o)) return o.forEach((v) => walk(v, d + 1));
    if (typeof o !== "object") return;
    const a = o.albumInfo || (o.pageUrl && o.title ? o : null);
    if (a && a.title && a.pageUrl && /iqiyi\.com/.test(a.pageUrl)) {
      const t = clean(a.title);
      const u = a.pageUrl.split("?")[0];
      if (t && !seen.has(u)) {
        seen.add(u);
        out.push({
          t: t.slice(0, 40), u,
          i: a.imgH || a.img || "",
          _ch: /电影/.test(a.channel || "") ? "movie"
            : /电视剧|剧/.test(a.channel || "") ? "tv"
            : /综艺/.test(a.channel || "") ? "show"
            : /动漫|动画/.test(a.channel || "") ? "anime" : "",
        });
      }
    }
    for (const k of Object.keys(o)) if (o[k] && typeof o[k] === "object") walk(o[k], d + 1);
  };
  walk(j);
  return out;
}

/* ---------- 优酷搜索 ---------- */
async function youku(keyword) {
  const txt = await req(
    "https://search.youku.com/api/search?keyword=" + encodeURIComponent(keyword) + "&page=1",
    { Referer: "https://so.youku.com/" });
  const j = JSON.parse(txt);
  const out = [];
  const seen = new Set();
  const walk = (o, d = 0) => {
    if (!o || d > 9) return;
    if (Array.isArray(o)) return o.forEach((v) => walk(v, d + 1));
    if (typeof o !== "object") return;
    if (o.videoId && typeof o.videoId === "string" && o.title) {
      const u = "https://v.youku.com/v_show/id_" + o.videoId + ".html";
      if (!seen.has(u)) {
        seen.add(u);
        out.push({ t: clean(o.title).slice(0, 42), u, i: o.img || o.thumb || "" });
      }
    }
    for (const k of Object.keys(o)) if (o[k] && typeof o[k] === "object") walk(o[k], d + 1);
  };
  walk(j);
  return out;
}

/* =========================================================
   主流程
   ========================================================= */
(async () => {
  const result = {
    builtAt: new Date().toISOString().slice(0, 16).replace("T", " "),
    res: {}, tencent: {}, iqiyi: {}, youku: {}, bili: {}, mgtv: {},
  };

  log("=== 资源站 ===");
  try {
    result.res = await fetchResources();
  } catch (e) {
    log("资源站抓取失败: " + e.message);
    result.res = { movie: [], tv: [], show: [], anime: [] };
  }

  log("=== B站 ===");
  const bMap = { movie: [2], tv: [5], show: [7], anime: [1, 4] };
  for (const [cat, types] of Object.entries(bMap)) {
    const bag = [], seen = new Set();
    for (const st of types) {
      try {
        const list = await bili(st);
        for (const it of list) if (!seen.has(it.u)) { seen.add(it.u); bag.push(it); }
      } catch (e) { log("  bili " + st + ": " + e.message); }
    }
    result.bili[cat] = bag.slice(0, 30);
    log("  bili " + cat + ": " + result.bili[cat].length);
  }

  log("=== 腾讯 ===");
  const tMap = { movie: "movie", tv: "tv", show: "variety", anime: "cartoon" };
  for (const [cat, ch] of Object.entries(tMap)) {
    try {
      const list = await tencent(ch);
      result.tencent[cat] = list.slice(0, 30);
      log("  tencent " + cat + ": " + result.tencent[cat].length);
    } catch (e) { log("  tencent " + cat + ": " + e.message); result.tencent[cat] = []; }
  }

  log("=== 爱奇艺 ===");
  for (const cat of Object.keys(KEYWORDS)) {
    const bag = [], seen = new Set();
    for (const kw of KEYWORDS[cat]) {
      try {
        const list = await iqiyi(kw);
        for (const it of list) {
          const okCat = it._ch === cat || (!it._ch && cat === "movie");
          if (okCat && !seen.has(it.u)) { seen.add(it.u); delete it._ch; bag.push(it); }
        }
      } catch (e) { /* ignore */ }
      if (bag.length >= 25) break;
    }
    result.iqiyi[cat] = bag.slice(0, 30);
    log("  iqiyi " + cat + ": " + result.iqiyi[cat].length);
  }

  log("=== 优酷 ===");
  for (const cat of Object.keys(KEYWORDS)) {
    const bag = [], seen = new Set();
    for (const kw of KEYWORDS[cat]) {
      try {
        const list = await youku(kw);
        for (const it of list) if (!seen.has(it.u)) { seen.add(it.u); bag.push(it); }
      } catch (e) { /* ignore */ }
      if (bag.length >= 25) break;
    }
    result.youku[cat] = bag.slice(0, 30);
    log("  youku " + cat + ": " + result.youku[cat].length);
  }

  const count = (o) => Object.values(o).reduce((a, b) => a + (Array.isArray(b) ? b.length : 0), 0);
  log("\n=== 汇总 ===");
  for (const k of ["res", "bili", "tencent", "iqiyi", "youku"]) log("  " + k + ": " + count(result[k]));

  fs.writeFileSync("data.json", JSON.stringify(result, null, 1), "utf8");
  log("\n已写入 data.json (" + (fs.statSync("data.json").size / 1024).toFixed(1) + " KB)");
})();
