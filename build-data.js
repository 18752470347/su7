/**
 * 构建期数据抓取：把各平台真实片单抓成静态 JSON，供 index.html 内嵌。
 * 运行：node build-data.js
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
  throw new Error("请求失败: " + url);
}

const log = (...a) => console.log(...a);
const clean = (s) =>
  String(s || "").replace(/<[^>]+>/g, "").replace(/&quot;/g, '"').replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&#39;/g, "'").replace(/\s+/g, " ").trim();

/* =========================================================
   1. 腾讯：频道页内联数据（cid + smallCoverPic + JSON-LD 片名）
      注：cover 页是 SPA 壳，抓它拿不到标题，只能解析频道页本身
   ========================================================= */
const TX_BAD = new Set(["腾讯视频", "电影", "电视剧", "综艺", "动漫", "少儿", "纪录片", "首页", "会员", "频道", "更多"]);

async function tencent(channel) {
  const html = await req("https://v.qq.com/channel/" + channel, { Referer: "https://v.qq.com/" }, UA_BOT);
  const out = [];
  const seen = new Set();

  // JSON-LD 里的真片名（cid -> name）
  const names = {};
  for (const m of html.matchAll(
    /"@type"\s*:\s*"Movie"[^{}]{0,400}?"name"\s*:\s*"([^"]{2,50})"[^{}]{0,400}?"url"\s*:\s*"https:\/\/v\.qq\.com\/x\/cover\/(mzc[0-9a-z]{8,16})\.html"/g
  )) {
    const nm = clean(m[1]);
    if (nm && !TX_BAD.has(nm)) names[m[2]] = nm;
  }

  // 逐个 cid 锚点取封面与标题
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
      d: "腾讯视频",
    });
  }

  // 兜底：只有 JSON-LD 名字的也能出条目
  for (const cid in names) {
    if (seen.has(cid) || out.length >= 30) continue;
    seen.add(cid);
    out.push({ t: names[cid].slice(0, 42), u: "https://v.qq.com/x/cover/" + cid + ".html", i: "", d: "腾讯视频" });
  }
  return out;
}

/* =========================================================
   2. 爱奇艺：搜索接口（有 pageUrl，直接可用）
   ========================================================= */
async function iqiyi(keyword) {
  const txt = await req(
    "https://mesh.if.iqiyi.com/portal/lw/search/homePageV3?key=" + encodeURIComponent(keyword),
    { Referer: "https://so.iqiyi.com/" }
  );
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
        const ch = clean(a.channel || "");
        out.push({
          t, u,
          i: a.imgH || a.img || "",
          d: ch + (a.year ? " · " + a.year : ""),
          _ch: /电影/.test(ch) ? "movie" : /电视剧|剧/.test(ch) ? "tv" : /综艺/.test(ch) ? "show" : /动漫|动画/.test(ch) ? "anime" : "",
        });
      }
    }
    for (const k of Object.keys(o)) if (typeof o[k] === "object") walk(o[k], d + 1);
  };
  walk(j);
  return out;
}

/* =========================================================
   3. 优酷：搜索接口（videoId → /v_show/id_xxx.html）
   ========================================================= */
async function youku(keyword) {
  const txt = await req(
    "https://search.youku.com/api/search?keyword=" + encodeURIComponent(keyword) + "&page=1",
    { Referer: "https://so.youku.com/" }
  );
  const j = JSON.parse(txt);
  const out = [];
  const seen = new Set();
  const walk = (o, d = 0) => {
    if (!o || d > 9) return;
    if (Array.isArray(o)) return o.forEach((v) => walk(v, d + 1));
    if (typeof o !== "object") return;
    const vid = o.videoId;
    if (vid && typeof vid === "string" && /^[A-Za-z0-9=+/]{8,}$/.test(vid) && o.title) {
      const t = clean(o.displayName || o.title);
      const u = "https://v.youku.com/v_show/id_" + vid + ".html";
      if (t && !seen.has(u)) {
        seen.add(u);
        out.push({
          t, u,
          i: o.img || o.thumb || (o.imgUrl ? "https:" + String(o.imgUrl).replace(/^\/\//, "//") : ""),
          d: "优酷",
        });
      }
    }
    for (const k of Object.keys(o)) if (typeof o[k] === "object") walk(o[k], d + 1);
  };
  walk(j);
  return out;
}

/* =========================================================
   4. B站：PGC 影视榜（番剧/电影/纪录片/国创/电视剧/综艺）
      比 UGC 分区榜更准：拿到的是真影视正片
   ========================================================= */
async function bili(seasonType) {
  const txt = await req(
    "https://api.bilibili.com/pgc/season/rank/web/list?season_type=" + seasonType + "&day=3",
    { Referer: "https://www.bilibili.com/" }
  );
  const j = JSON.parse(txt);
  const list =
    (j && j.result && j.result.list) ||
    (j && j.data && j.data.list) ||
    [];
  return list
    .filter((v) => v.title && (v.url || v.season_id))
    .map((v) => ({
      t: clean(v.title).slice(0, 40),
      u: v.url && /^https?:/.test(v.url)
        ? v.url
        : "https://www.bilibili.com/bangumi/play/ss" + v.season_id,
      i: (v.cover || v.pic || "").replace(/^http:/, "https:"),
      d: "B站 · " + (v.badge || v.index_show || ""),
    }));
}

/* =========================================================
   5. 芒果：搜索接口（多次尝试，失败则跳过）
   ========================================================= */
async function mgtv(keyword) {
  const urls = [
    "https://mobileso.bz.mgtv.com/pc/search/v1?q=" + encodeURIComponent(keyword) + "&pn=1&pc=1&sort=crisp",
    "https://pcweb.api.mgtv.com/search?word=" + encodeURIComponent(keyword),
    "https://mobileso.bz.mgtv.com/pc/search/v1?allowedRC=1&q=" + encodeURIComponent(keyword) + "&pn=1&pc=1&_support=10000000",
  ];
  for (const u of urls) {
    try {
      const txt = await req(u, { Referer: "https://so.mgtv.com/", Cookie: "_support=10000000; allowedRC=1" });
      const j = JSON.parse(txt);
      const s = JSON.stringify(j);
      if (/"clipId"|"videoId"|listItems":\[\{/.test(s) && !/"totalHits":0/.test(s)) {
        const out = [];
        const seen = new Set();
        walkMgtv(j, out, seen);
        if (out.length) return out;
      }
    } catch (e) { /* 继续 */ }
  }
  return [];
}
function walkMgtv(o, out, seen, d = 0) {
  if (!o || d > 9) return;
  if (Array.isArray(o)) return o.forEach((v) => walkMgtv(v, out, seen, d + 1));
  if (typeof o !== "object") return;
  const clip = o.clipId || o.clip_id;
  const title = o.title || o.name;
  if (clip && title && o.url && /mgtv\.com/.test(String(o.url))) {
    const u = String(o.url).startsWith("http") ? o.url : "https:" + o.url;
    if (!seen.has(u)) {
      seen.add(u);
      out.push({ t: clean(title), u, i: o.img || o.image || o.pic || "", d: "芒果TV" });
    }
  }
  for (const k of Object.keys(o)) if (typeof o[k] === "object") walkMgtv(o[k], out, seen, d + 1);
}

/* =========================================================
   主流程
   ========================================================= */
const KEYWORDS = {
  movie: ["电影", "热播电影", "院线电影", "高分电影"],
  tv: ["电视剧", "热播电视剧", "国产剧", "美剧"],
  show: ["综艺", "热播综艺", "真人秀"],
  anime: ["动漫", "国漫", "动画电影"],
};

(async () => {
  const result = { tencent: {}, iqiyi: {}, youku: {}, bili: {}, mgtv: {}, builtAt: new Date().toISOString().slice(0, 16).replace("T", " ") };

  // ---------- 腾讯 ----------
  const tMap = { movie: "movie", tv: "tv", show: "variety", anime: "anime" };
  for (const [cat, ch] of Object.entries(tMap)) {
    try {
      let list = await tencent(ch);
      if (!list.length && ch === "anime") list = await tencent("cartoon");
      result.tencent[cat] = list.slice(0, 30);
      log(`腾讯 ${cat}: ${list.length} 条`);
    } catch (e) { log(`腾讯 ${cat} 失败: ${e.message}`); result.tencent[cat] = []; }
  }

  // ---------- 爱奇艺 ----------
  for (const cat of Object.keys(KEYWORDS)) {
    const bag = [];
    const seen = new Set();
    for (const kw of KEYWORDS[cat]) {
      try {
        const list = await iqiyi(kw);
        for (const it of list) {
          const okCat = it._ch === cat || (!it._ch && cat === "movie");
          if (okCat && !seen.has(it.u)) { seen.add(it.u); delete it._ch; bag.push(it); }
        }
      } catch (e) { log(`  爱奇艺[${kw}] ${e.message}`); }
      if (bag.length >= 20) break;
    }
    result.iqiyi[cat] = bag.slice(0, 30);
    log(`爱奇艺 ${cat}: ${bag.length} 条`);
  }

  // ---------- 优酷 ----------
  for (const cat of Object.keys(KEYWORDS)) {
    const bag = [];
    const seen = new Set();
    for (const kw of KEYWORDS[cat]) {
      try {
        const list = await youku(kw);
        for (const it of list) if (!seen.has(it.u)) { seen.add(it.u); bag.push(it); }
      } catch (e) { log(`  优酷[${kw}] ${e.message}`); }
      if (bag.length >= 20) break;
    }
    result.youku[cat] = bag.slice(0, 30);
    log(`优酷 ${cat}: ${bag.length} 条`);
  }

  // ---------- B站（PGC 影视榜：1番剧 2电影 3纪录片 4国创 5电视剧 7综艺） ----------
  const bMap = { movie: [2], tv: [5], show: [7], anime: [1, 4] };
  for (const [cat, types] of Object.entries(bMap)) {
    const bag = [];
    const seen = new Set();
    for (const st of types) {
      try {
        const list = await bili(st);
        for (const it of list) if (!seen.has(it.u)) { seen.add(it.u); bag.push(it); }
      } catch (e) { log(`  B站[season_type=${st}] ${e.message}`); }
    }
    result.bili[cat] = bag.slice(0, 30);
    log(`B站 ${cat}: ${bag.length} 条`);
  }

  // ---------- 芒果 ----------
  for (const cat of Object.keys(KEYWORDS)) {
    const bag = [];
    const seen = new Set();
    for (const kw of KEYWORDS[cat]) {
      try {
        const list = await mgtv(kw);
        for (const it of list) if (!seen.has(it.u)) { seen.add(it.u); bag.push(it); }
      } catch (e) { /* ignore */ }
    }
    result.mgtv[cat] = bag.slice(0, 30);
    log(`芒果 ${cat}: ${bag.length} 条`);
  }

  // 统计
  const count = (o) => Object.values(o).reduce((a, b) => a + (Array.isArray(b) ? b.length : 0), 0);
  log("\n=== 汇总 ===");
  for (const k of ["tencent", "iqiyi", "youku", "bili", "mgtv"]) log(k, count(result[k]));

  fs.writeFileSync("data.json", JSON.stringify(result, null, 1), "utf8");
  log("\n已写入 data.json (" + (fs.statSync("data.json").size / 1024).toFixed(1) + " KB)");
})();
