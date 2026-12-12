/* 苏FA36165 · 许红豆的个人主页 —— Service Worker
   ----------------------------------------------------------------
   以前这段代码是内联在 html 里、用 Blob 地址注册的，浏览器一律拒绝
   （SW 脚本必须是同源 URL），所以从来没真正生效过。现在改成真实文件。

   策略：
     · 导航请求（打开页面）—— 网络优先，3 秒没回就吐缓存，断网也能开
     · 静态资源（图片/字体/样式/脚本）—— 缓存优先，后台顺手更新
     · 视频一律不管（mp4 走 Range 请求，缓存既命中不了也占地方）
   换版本只需改 VERSION；activate 会删掉所有旧缓存。
*/
var VERSION = 'su-fa36165-v49';
var SHELL = './index.html';
var CORE = [
    './',
    './index.html',
    './app.js',
    './lunar.min.js',
    './manifest.webmanifest',
    './icon-192.png',
    './icon-512.png'
];

/* 首屏要用的两张远景图，装 SW 时顺手预取（失败不影响安装） */
var PRECACHE_EXTRA = [
    'https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/su7/%E5%BE%AE%E4%BF%A1%E5%9B%BE%E7%89%87_20260830233326_31_21.png',
    'https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/su7/%E5%BE%AE%E4%BF%A1%E5%9B%BE%E7%89%87_20260822152043_404_1539.jpg'
];

self.addEventListener('install', function (e) {
    e.waitUntil(
        caches.open(VERSION).then(function (c) {
            // cache:'reload' 绕开 HTTP 缓存，确保拿到的是刚部署的那一份
            return c.addAll(CORE.map(function (u) { return new Request(u, { cache: 'reload' }); }))
                .catch(function () {})
                .then(function () {
                    return Promise.allSettled(PRECACHE_EXTRA.map(function (u) {
                        return c.add(u).catch(function () {});
                    }));
                });
        }).then(function () { return self.skipWaiting(); })
    );
});

self.addEventListener('activate', function (e) {
    e.waitUntil(
        caches.keys().then(function (keys) {
            return Promise.all(keys.filter(function (k) { return k !== VERSION; })
                .map(function (k) { return caches.delete(k); }));
        }).then(function () { return self.clients.claim(); })
    );
});

self.addEventListener('fetch', function (e) {
    var req = e.request;
    if (req.method !== 'GET') return;

    var url;
    try { url = new URL(req.url); } catch (err) { return; }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return;

    // 视频：不碰
    if (req.destination === 'video' || /\.(mp4|m4v|webm|mov)$/i.test(url.pathname)) return;

    // 打开页面：网络优先，超时回落缓存
    if (req.mode === 'navigate') {
        e.respondWith(
            new Promise(function (resolve) {
                var done = false;
                var timer = setTimeout(function () {
                    if (done) return;
                    caches.match(SHELL).then(function (r) { if (r && !done) { done = true; resolve(r); } });
                }, 3000);
                fetch(req).then(function (res) {
                    clearTimeout(timer);
                    if (done) return;
                    done = true;
                    var copy = res.clone();
                    caches.open(VERSION).then(function (c) { c.put(SHELL, copy); });
                    resolve(res);
                }).catch(function () {
                    clearTimeout(timer);
                    if (done) return;
                    caches.match(SHELL).then(function (r) {
                        done = true;
                        resolve(r || caches.match('./').then(function (r2) { return r2 || Response.error(); }));
                    });
                });
            })
        );
        return;
    }

    if (req.destination === 'image' || req.destination === 'font' ||
        req.destination === 'style' || req.destination === 'script' ||
        /\.(jpg|jpeg|png|webp|gif|svg|css|js|woff2?|ttf|otf|webmanifest)$/i.test(url.pathname)) {
        e.respondWith(
            caches.open(VERSION).then(function (cache) {
                return cache.match(req).then(function (cached) {
                    var refresh = fetch(req).then(function (res) {
                        if (res && (res.status === 200 || res.type === 'opaque')) {
                            cache.put(req, res.clone());
                        }
                        return res;
                    }).catch(function () { return cached; });
                    return cached || refresh;
                });
            })
        );
    }
});
