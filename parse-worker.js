/**
 * 影视解析接口 · Cloudflare Worker
 * ---------------------------------------------------------------
 * 部署（免费，约 3 分钟）：
 *   1. https://dash.cloudflare.com → Workers & Pages → Create → Worker
 *   2. 把本文件全部内容粘进去 → Deploy
 *   3. 拿到 https://<你的子域>.workers.dev
 *   4. 在 index.html 的「设置 → 解析源」里填：
 *        https://<你的子域>.workers.dev/?url={url}
 *
 * 路由：
 *   GET /?url=<视频页>      → 播放页（自动解析 + 播放器）
 *   GET /api/parse?url=     → 纯 JSON：{ ok, title, videos:[{url,type,label}] }
 *   GET /proxy?url=&ref=    → 媒体代理（补 Referer，重写 m3u8 分片）
 *   GET /                   → 说明页
 */

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 " +
  "(KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET,OPTIONS",
  "Access-Control-Allow-Headers": "*",
  "Access-Control-Max-Age": "86400",
};

const MIME = {
  ".m3u8": "application/vnd.apple.mpegurl",
  ".ts": "video/mp2t",
  ".mp4": "video/mp4",
  ".m4s": "video/iso.segment",
  ".key": "application/octet-stream",
};

/* ===================== 基础工具 ===================== */

function json(obj, code = 200) {
  return new Response(JSON.stringify(obj, null, 2), {
    status: code,
    headers: { ...CORS, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });
}

function text2html(s) {
  return new Response(s, {
    headers: { ...CORS, "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
  });
}

/** 抓文本（自动处理重定向） */
async function getText(url, headers = {}, timeout = 12000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeout);
  try {
    const r = await fetch(url, {
      headers: {
        "User-Agent": UA,
        Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
        "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.8",
        "Cache-Control": "no-cache",
        "Upgrade-Insecure-Requests": "1",
        "Sec-Fetch-Dest": "document",
        "Sec-Fetch-Mode": "navigate",
        "Sec-Fetch-Site": "none",
        ...headers,
      },
      signal: ctrl.signal,
      redirect: "follow",
    });
    if (!r.ok) throw new Error("HTTP " + r.status);
    return await r.text();
  } finally {
    clearTimeout(t);
  }
}

async function getJSON(url, headers) {
  const txt = (await getText(url, { Accept: "application/json, text/plain, */*", ...headers })).trim();
  if (txt[0] === "{" || txt[0] === "[") return JSON.parse(txt);
  // 兼容 jsonp / 赋值表达式
  const m = /^[^({]*[({]([\s\S]*)[)}]\s*;?\s*$/.exec(txt);
  if (m) return JSON.parse(m[1]);
  return JSON.parse(txt);
}

function abs(href, base) {
  try { return new URL(href, base).toString(); } catch { return href; }
}

function clean(s) {
  return String(s || "")
    .replace(/<[^>]+>/g, "")
    .replace(/&quot;/g, '"').replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&#39;/g, "'")
    .replace(/\s+/g, " ").trim();
}

const QN = { 6:"240P",16:"360P",32:"480P",64:"720P",74:"720P60",80:"1080P",112:"1080P+",116:"1080P60",120:"4K",125:"HDR",126:"杜比",127:"8K" };
const qn = (n) => QN[n] || (n ? String(n) : "");

/* ===================== B站 ===================== */
async function parseBilibili(target) {
  const hdr = { Referer: "https://www.bilibili.com/", Origin: "https://www.bilibili.com" };
  const out = { ok: false, platform: "哔哩哔哩", videos: [], referer: "https://www.bilibili.com/" };

  // 1) 普通稿件 BV/av
  const bv = /(BV[0-9A-Za-z]{10})/.exec(target);
  const av = /\/av(\d+)/i.exec(target);
  let q = "";
  if (bv) q = "bvid=" + bv[1];
  else if (av) q = "aid=" + av[1];

  // 2) 番剧/影视 ss/ep
  const ss = /\/ss(\d+)/.exec(target);
  const ep = /\/ep(\d+)/.exec(target);

  if (!q && (ss || ep)) {
    const sUrl = ss
      ? "https://api.bilibili.com/pgc/view/web/season?season_id=" + ss[1]
      : "https://api.bilibili.com/pgc/view/web/season?ep_id=" + ep[1];
    const s = await getJSON(sUrl, hdr);
    const eps = (s && s.result && s.result.episodes) || [];
    if (!eps.length) throw new Error("番剧接口没有返回剧集");

    out.title = clean((s.result.season_title || s.result.title || "") + " " + (eps[0].title || "")).trim();

    // 番剧/影视用 pgc 播放接口，未登录也能拿到试看片段
    const epId = eps[0].id;
    for (const fnval of [0, 16]) {
      try {
        const p = await getJSON(
          `https://api.bilibili.com/pgc/player/web/playurl?ep_id=${epId}&qn=80&fnval=${fnval}&fourk=1`, hdr);
        const d = (p && (p.result || p.data)) || {};
        if (d.durl && d.durl.length) {
          d.durl.forEach((x, i) => out.videos.push({
            url: x.url, type: "mp4",
            label: (eps.length > 1 ? "第1话 " : "") + "MP4 线路 " + (i + 1),
            quality: qn(d.quality),
          }));
          break;
        }
        if (d.dash && d.dash.video && d.dash.video.length) {
          const vs = d.dash.video.slice().sort((a, b) => b.id - a.id);
          const as = (d.dash.audio || []).slice().sort((a, b) => b.id - a.id);
          out.videos.push({
            url: vs[0].baseUrl || vs[0].base_url,
            type: "mp4", label: "DASH 视频轨", quality: qn(vs[0].id),
            dash: true, audio: as[0] ? (as[0].baseUrl || as[0].base_url) : null,
          });
          break;
        }
      } catch (e) { /* 换下一个 fnval */ }
    }

    if (!out.videos.length) {
      out.videos.push({
        url: eps[0].link || target, type: "page",
        label: "打开剧集页", note: "没能拿到播放地址，可能已下架",
      });
    }
    out.ok = true;
    out.note = /会员|大会员/.test(eps[0].badge || "") ? "该集需要大会员，这里给的是试看片段" : "";
    return out;
  }

  if (!q) throw new Error("没找到 BV 号 / av 号 / 番剧 ID");

  const view = await getJSON("https://api.bilibili.com/x/web-interface/view?" + q, hdr);
  if (view.code !== 0) throw new Error("B站 view: " + view.message);
  out.title = view.data.title;
  const cid = view.data.cid;

  // 先要 MP4 合并流（最省事）
  try {
    const p = await getJSON(
      `https://api.bilibili.com/x/player/playurl?${q}&cid=${cid}&qn=80&fnval=0&fnver=0&fourk=0`, hdr);
    if (p.code === 0 && p.data && p.data.durl && p.data.durl.length) {
      out.videos = p.data.durl.map((d, i) => ({
        url: d.url, type: "mp4", label: `MP4 线路 ${i + 1}`, quality: qn(p.data.quality),
      }));
    }
  } catch (e) { /* 继续试 dash */ }

  // 退回 DASH
  if (!out.videos.length) {
    const d = await getJSON(
      `https://api.bilibili.com/x/player/playurl?${q}&cid=${cid}&qn=120&fnval=16&fnver=0&fourk=1`, hdr);
    if (d.code !== 0 || !d.data) throw new Error("B站 playurl: " + (d.message || "无数据"));
    const dd = d.data;
    if (dd.dash) {
      const vs = (dd.dash.video || []).slice().sort((a, b) => b.id - a.id);
      const as = (dd.dash.audio || []).slice().sort((a, b) => b.id - a.id);
      if (vs[0]) {
        out.videos.push({
          url: vs[0].baseUrl || vs[0].base_url,
          type: "mp4", label: "DASH（音画分离）",
          quality: qn(vs[0].id),
          audio: as[0] ? (as[0].baseUrl || as[0].base_url) : null,
        });
      }
    } else if (dd.durl) {
      out.videos = dd.durl.map((x, i) => ({ url: x.url, type: "mp4", label: `线路 ${i + 1}`, quality: qn(dd.quality) }));
    }
  }

  out.ok = out.videos.length > 0;
  return out;
}

/* ===================== 腾讯视频 ===================== */
async function parseTencent(target) {
  const m =
    /\/([a-zA-Z0-9]{11,})\.html/.exec(target) ||
    /[?&]vid=([a-zA-Z0-9]{11,})/.exec(target);
  if (!m) throw new Error("没从链接里找到 vid");

  const vid = m[1];
  const txt = await getText(
    `https://vv.video.qq.com/getinfo?vids=${vid}&platform=101001&charge=0&otype=json&defn=shd&defnpayver=1`,
    { Referer: "https://v.qq.com/" });
  const data = JSON.parse(txt.replace(/^QZOutputJson=/, "").replace(/;?\s*$/, ""));
  const vi = data && data.vl && data.vl.vi && data.vl.vi[0];
  if (!vi) throw new Error("腾讯接口未返回视频（可能需要会员或已下架）");

  const videos = [];
  const ui = vi.ul && vi.ul.ui && vi.ul.ui[0];
  if (ui && vi.fn) {
    videos.push({
      url: `${ui.url}${vi.fn}?vkey=${vi.fvkey}&br=1000`,
      type: "mp4", label: "MP4 线路", quality: qn(vi.td),
    });
  }
  return {
    ok: videos.length > 0,
    title: clean(vi.ti || vid),
    platform: "腾讯视频",
    referer: "https://v.qq.com/",
    videos,
  };
}

/* ===================== 通用嗅探（苹果CMS / 裸直链） ===================== */
function jsUnescape(s) {
  return String(s)
    .replace(/%u([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/%([0-9a-fA-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
}

function extractObjectAfter(html, key) {
  const at = html.indexOf(key);
  if (at === -1) return null;
  const start = html.indexOf("{", at);
  if (start === -1) return null;
  let depth = 0, inStr = false, quote = "", esc = false;
  for (let i = start; i < html.length; i++) {
    const c = html[i];
    if (inStr) {
      if (esc) esc = false;
      else if (c === "\\") esc = true;
      else if (c === quote) inStr = false;
      continue;
    }
    if (c === '"' || c === "'") { inStr = true; quote = c; continue; }
    if (c === "{") depth++;
    else if (c === "}") { depth--; if (depth === 0) return html.slice(start, i + 1); }
  }
  return null;
}

async function parseGeneric(target) {
  const origin = new URL(target).origin;
  const html = await getText(target, { Referer: origin + "/", Accept: "text/html,application/xhtml+xml,*/*" });

  const videos = [];
  const seen = new Set();
  const push = (u, label) => {
    if (!u) return;
    u = abs(String(u).replace(/\\\//g, "/"), target);
    if (!/^https?:\/\//i.test(u) || seen.has(u)) return;
    seen.add(u);
    videos.push({ url: u, type: /\.m3u8/i.test(u) ? "m3u8" : "mp4", label: label || "页面直链" });
  };

  // 1) 苹果CMS / MacPlayer
  const mac = extractObjectAfter(html, "player_aaaa");
  if (mac) {
    try {
      const p = JSON.parse(mac);
      if (p && p.url) {
        let u = String(p.url);
        const enc = String(p.encrypt == null ? "0" : p.encrypt);
        if (enc === "1") u = jsUnescape(u);
        else if (enc === "2") {
          try { u = atob(jsUnescape(u)); } catch {}
        }
        push(u, "MacCMS 主线路");
      }
    } catch (e) {}
  }

  // 2) og:video
  for (const m of html.matchAll(/<meta[^>]+property=["']og:video(?::url)?["'][^>]+content=["']([^"']+)["']/gi)) {
    push(m[1], "og:video");
  }

  // 3) 裸直链
  for (const m of html.matchAll(/(https?:\/\/[^\s"'\\<>()]+?\.(?:m3u8|mp4)(?:\?[^\s"'\\<>()]*)?)/gi)) {
    push(m[1], "页面直链");
  }

  // 4) 配置字段
  for (const m of html.matchAll(/["'](?:url|playurl|playUrl|videoUrl|m3u8|file)["']\s*:\s*["'](https?:[^"']+)["']/gi)) {
    push(m[1].replace(/\\\//g, "/"), "配置字段");
  }

  return {
    ok: videos.length > 0,
    title: clean((/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html) || [, ""])[1]),
    platform: "通用嗅探",
    referer: target,
    videos: videos.slice(0, 8),
    note: videos.length ? "" : "页面里没有可识别的直链，可能依赖加密 XHR 或需要专用接口。",
  };
}

/* ===================== 解析入口 ===================== */
async function parse(target) {
  const u = new URL(target);

  if (/\.(m3u8|mp4|flv)(\?|$)/i.test(u.pathname)) {
    return {
      ok: true, title: u.pathname.split("/").pop() || "直链",
      platform: "直链", referer: u.origin + "/",
      videos: [{ url: target, type: /\.m3u8$/i.test(u.pathname) ? "m3u8" : "mp4", label: "原始直链" }],
    };
  }
  if (/bilibili\.com|b23\.tv/i.test(u.hostname)) return parseBilibili(target);
  if (/v\.qq\.com|m\.v\.qq\.com|video\.qq\.com/i.test(u.hostname)) return parseTencent(target);

  return parseGeneric(target);
}

/* ===================== 媒体代理（m3u8 重写） ===================== */
function proxyPath(mediaUrl, referer) {
  return `/proxy?url=${encodeURIComponent(mediaUrl)}&ref=${encodeURIComponent(referer || "")}`;
}

async function handleProxy(request, url) {
  const raw = url.searchParams.get("url");
  const ref = url.searchParams.get("ref") || "";
  if (!raw) return json({ ok: false, error: "缺少 url" }, 400);

  let media;
  try { media = new URL(raw); } catch { return json({ ok: false, error: "url 非法" }, 400); }

  const headers = { "User-Agent": UA, Accept: "*/*", "Accept-Encoding": "identity" };
  if (ref) {
    try { headers.Referer = ref; headers.Origin = new URL(ref).origin; } catch {}
  }
  // 透传 Range，视频才能拖动进度条
  const rng = request.headers.get("Range");
  if (rng) headers.Range = rng;

  const up = await fetch(media.toString(), { headers, redirect: "follow" });
  const ct = (up.headers.get("content-type") || "").toLowerCase();
  const isM3u8 = ct.includes("mpegurl") || /\.m3u8(\?|$)/i.test(media.pathname);

  if (isM3u8) {
    let body = await up.text();
    if (/^#EXTM3U/.test(body.trim())) {
      const base = media.toString();
      const refChild = ref || base;
      body = body.split(/\r?\n/).map((line) => {
        const s = line.trim();
        if (!s) return line;
        if (s[0] === "#") {
          return line.replace(/URI="([^"]+)"/g, (_, uri) => `URI="${proxyPath(abs(uri, base), refChild)}"`);
        }
        return proxyPath(abs(s, base), refChild);
      }).join("\n");
    }
    return new Response(body, {
      headers: { ...CORS, "Content-Type": "application/vnd.apple.mpegurl", "Cache-Control": "no-store" },
    });
  }

  const ext = media.pathname.slice(media.pathname.lastIndexOf(".")).toLowerCase();
  const out = {
    ...CORS,
    "Content-Type": MIME[ext] || up.headers.get("content-type") || "application/octet-stream",
    "Accept-Ranges": "bytes",
    "Cache-Control": "public, max-age=60",
  };
  const len = up.headers.get("content-length");
  const crl = up.headers.get("content-range");
  if (len) out["Content-Length"] = len;
  if (crl) out["Content-Range"] = crl;
  return new Response(up.body, { status: up.status, headers: out });
}

/* ===================== 播放页 ===================== */
const PLAYER_HTML = (target) => `<!DOCTYPE html>
<html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>解析播放</title>
<style>
*{box-sizing:border-box}
html,body{margin:0;height:100%;background:#0b0f18;color:#e8edf6;
  font-family:system-ui,-apple-system,"PingFang SC","Microsoft YaHei",sans-serif;overflow:hidden}
#v{width:100%;height:100%;background:#000;display:block}
#hud{position:absolute;left:0;right:0;top:0;padding:10px 14px;display:flex;gap:10px;align-items:center;
  background:linear-gradient(#000c,#0000);font-size:12.5px;z-index:5;transition:opacity .3s}
#hud.hide{opacity:0;pointer-events:none}
#hud .t{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:#cfd6e6}
#hud .q{font-size:11px;padding:2px 7px;border-radius:5px;background:#ffffff14;color:#8fd8ff}
#hud button{background:#ffffff14;border:1px solid #ffffff22;color:#e8edf6;border-radius:7px;
  padding:5px 10px;font-size:11.5px;cursor:pointer;font-family:inherit}
#msg{position:absolute;inset:0;display:grid;place-items:center;text-align:center;padding:26px;z-index:9;
  background:radial-gradient(circle at 50% 40%,#7c3aed22,#04050ad9 62%)}
#msg.hide{display:none}
#msg h3{margin:0 0 10px;font-size:15px}
#msg p{margin:0;font-size:12.5px;color:#8b95ab;line-height:1.8;max-width:520px}
.sp{width:46px;height:46px;margin:0 auto 16px;border-radius:50%;
  background:conic-gradient(from 0deg,transparent,#6ee7ff,#a78bfa,transparent 72%);
  mask:radial-gradient(farthest-side,transparent calc(100% - 5px),#000 calc(100% - 4px));
  -webkit-mask:radial-gradient(farthest-side,transparent calc(100% - 5px),#000 calc(100% - 4px));
  animation:r .85s linear infinite}
@keyframes r{to{transform:rotate(1turn)}}
code{color:#8fd8ff;font-family:ui-monospace,Consolas,monospace}
</style></head>
<body>
<video id="v" controls playsinline autoplay crossorigin="anonymous"></video>
<div id="hud">
  <span class="t" id="ttl">准备中…</span>
  <span class="q" id="ql"></span>
  <button id="btnLine" style="display:none">换线路</button>
  <button id="btnSrc">原页</button>
</div>
<div id="msg"><div><div class="sp"></div>
  <h3 id="mt">正在解析…</h3><p id="md">${String(target).replace(/[<&>"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;" }[c]))}</p>
</div></div>
<script>
var TARGET = ${JSON.stringify(target)};
var vid = document.getElementById("v"), msg = document.getElementById("msg");
var mt = document.getElementById("mt"), md = document.getElementById("md");
var ttl = document.getElementById("ttl"), ql = document.getElementById("ql");
var btnLine = document.getElementById("btnLine"), btnSrc = document.getElementById("btnSrc");
var lines = [], li = 0, audioEl = null;

function fail(t, d){ msg.className = ""; msg.querySelector(".sp").style.display = "none"; mt.textContent = t; md.innerHTML = d || ""; }
function ok(){ msg.className = "hide"; }
btnSrc.onclick = function(){ window.open(TARGET, "_blank"); };

function playIndex(i){
  li = (i + lines.length) % lines.length;
  var it = lines[li];
  if (!it) { fail("没有可用线路", "解析结果为空。"); return; }
  ttl.textContent = (window.__title || "视频") + " · " + (it.label || ("线路 " + (li + 1)));
  ql.textContent = it.quality || "";
  if (lines.length > 1) btnLine.style.display = "inline-block";
  btnLine.onclick = function(){ playIndex(li + 1); };

  if (it.dash && it.audio) {
    if (audioEl) { audioEl.pause(); audioEl = null; }
    vid.src = it.url;
    audioEl = new Audio(it.audio);
    audioEl.crossOrigin = "anonymous";
    var sync = function(){ try { audioEl.currentTime = vid.currentTime; } catch(e){} };
    vid.addEventListener("play", function(){ audioEl.play().catch(function(){}); sync(); });
    vid.addEventListener("pause", function(){ audioEl.pause(); });
    vid.addEventListener("seeking", sync);
    vid.addEventListener("timeupdate", function(){ if (Math.abs(audioEl.currentTime - vid.currentTime) > 0.35) sync(); });
    ok();
  } else if (it.type === "m3u8" || /\\.m3u8/i.test(it.url)) {
    if (vid.canPlayType("application/vnd.apple.mpegurl")) { vid.src = it.url; ok(); }
    else if (window.Hls && window.Hls.isSupported()) {
      var h = new window.Hls({ maxBufferLength: 30 });
      h.loadSource(it.url); h.attachMedia(vid);
      h.on(window.Hls.Events.MANIFEST_PARSED, function(){ vid.play().catch(function(){}); ok(); });
      h.on(window.Hls.Events.ERROR, function(_, d){ if (d && d.fatal) fail("播放失败", "HLS 错误：" + (d.details || "")); });
    } else { vid.src = it.url; ok(); }
  } else {
    vid.src = it.url; ok();
    vid.onerror = function(){ fail("播放失败", "媒体地址无法播放：" + it.url); };
  }
  vid.play().catch(function(){});
}

var hud = document.getElementById("hud"), hideT;
function poke(){ hud.className = ""; clearTimeout(hideT); hideT = setTimeout(function(){ hud.className = "hide"; }, 3200); }
document.addEventListener("mousemove", poke); poke();

function boot(){
  fetch("/api/parse?url=" + encodeURIComponent(TARGET))
    .then(function(r){ return r.json(); })
    .then(function(j){
      if (!j || !j.ok || !j.videos || !j.videos.length) {
        var host = "";
        try { host = new URL(TARGET).hostname; } catch (e) {}
        var tip = "";
        if (/iqiyi/.test(host)) {
          tip = "爱奇艺正片的播放地址由加密 XHR 下发，还带 vf 签名，服务端拿不到。";
        } else if (/qq\\.com/.test(host)) {
          tip = "腾讯视频的 getinfo 接口对会员片直接返回「暂不可观看」。";
        } else if (/youku/.test(host)) {
          tip = "优酷播放页是纯 JS 渲染，HTML 里不含任何 m3u8，需要 ykt 签名。";
        } else if (/mgtv/.test(host)) {
          tip = "芒果的播放接口需要签名校验。";
        }
        var reason = (j && (j.error || j.note)) ? (j.error || j.note) : "页面里没有可识别的直链。";
        fail("这个链接解析不了", reason + (tip ? "<br><br>" + tip : "") +
          "<br><br>可以点右上角「原页」直接去官方看，或换一个 B站 的片源试试。");
        return;
      }
      window.__title = j.title || "视频";
      document.title = j.title || "解析播放";
      lines = j.videos.map(function(v){
        return {
          url: v.type === "page" ? v.url
            : "/proxy?url=" + encodeURIComponent(v.url) + "&ref=" + encodeURIComponent(j.referer || TARGET),
          type: v.type, label: v.label, quality: v.quality, dash: !!v.dash,
          audio: v.audio ? ("/proxy?url=" + encodeURIComponent(v.audio) + "&ref=" + encodeURIComponent(j.referer || TARGET)) : null
        };
      });
      if (lines[0] && lines[0].type === "page") { window.location.href = lines[0].url; return; }
      playIndex(0);
    })
    .catch(function(e){ fail("解析请求失败", e.message); });
}

(function ensureHls(){
  if (vid.canPlayType("application/vnd.apple.mpegurl")) return boot();
  var cdns = [
    "https://cdn.bootcdn.net/ajax/libs/hls.js/1.5.13/hls.min.js",
    "https://cdn.staticfile.org/hls.js/1.5.13/hls.min.js",
    "https://unpkg.com/hls.js@1.5.13/dist/hls.min.js"
  ];
  var i = 0;
  (function next(){
    if (i >= cdns.length) return boot();
    var s = document.createElement("script");
    s.src = cdns[i++]; s.onload = boot; s.onerror = next;
    document.head.appendChild(s);
  })();
})();
</script>
</body></html>`;

const INDEX_HTML = `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>影视解析接口</title>
<style>body{margin:0;padding:32px 20px;font-family:system-ui,-apple-system,"PingFang SC",sans-serif;
background:#0f1420;color:#e8edf6;line-height:1.85}h1{font-size:19px;margin:0 0 6px}
p,li{font-size:13.5px;color:#9aa6bd}code{background:#ffffff12;padding:2px 6px;border-radius:5px;
color:#8fd8ff;font-size:12.5px;font-family:ui-monospace,Consolas,monospace}
pre{background:#ffffff0d;padding:12px 14px;border-radius:10px;overflow-x:auto;font-size:12px}
.box{max-width:640px;margin:0 auto}a{color:#6ee7ff}</style></head><body><div class="box">
<h1>影视解析接口</h1>
<p>这个 Worker 已经跑起来了。把它填到页面「设置 → 解析源」里即可。</p>
<pre><code>{当前域名}/?url={url}</code></pre>
<h1 style="margin-top:26px">可用路由</h1>
<ul>
<li><code>/?url=&lt;视频页&gt;</code> 播放页（自动解析 + 播放器）</li>
<li><code>/api/parse?url=&lt;视频页&gt;</code> 纯 JSON 解析结果</li>
<li><code>/proxy?url=&amp;ref=</code> 媒体代理（重写 m3u8 分片）</li>
</ul>
<p style="margin-top:26px">支持：哔哩哔哩（BV/av/番剧）、腾讯视频、苹果CMS 影视站、页面直链、m3u8/mp4 原始直链。</p>
</div></body></html>`;

/* ===================== 入口 ===================== */
export default {
  async fetch(request) {
    const url = new URL(request.url);

    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });

    try {
      if (url.pathname === "/proxy") return await handleProxy(request, url);

      const target = url.searchParams.get("url");

      if (url.pathname === "/api/parse") {
        if (!target) return json({ ok: false, error: "缺少 url 参数" }, 400);
        const t0 = Date.now();
        try {
          const r = await parse(target.trim());
          return json({ ...r, target, elapsed: Date.now() - t0 });
        } catch (e) {
          return json({ ok: false, error: e.message, target, videos: [] });
        }
      }

      if (target) return text2html(PLAYER_HTML(target.trim()));

      return text2html(INDEX_HTML.replace("{当前域名}", url.origin));
    } catch (e) {
      return json({ ok: false, error: e.message }, 500);
    }
  },
};
