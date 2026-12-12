
        (function() {
            'use strict';

            const STACK_PRELOAD_COUNT = 10;
            const isAndroid = /Android/i.test(navigator.userAgent);

            let isLowPerf = false;
            (function () {
                try {
                    isLowPerf = (navigator.hardwareConcurrency && navigator.hardwareConcurrency <= 4) ||
                                (navigator.deviceMemory && navigator.deviceMemory <= 2) ||
                                (isAndroid && /SM-|GT-|SCH-|SGH-|SPH-|Galaxy/i.test(navigator.userAgent));
                    if (isLowPerf) document.documentElement.classList.add('low-perf');
                } catch (e) {}
            })();

            const TimerManager = {
                tasks: {},
                /* sleep=true：静置期间跳过。切图 / 换头像要解码位图，
                   换文字要重绘渐变字形，这三件事是「放着不动也烫」的主因 */
                add: function(name, fn, interval, sleep) {
                    if (this.tasks[name]) return;
                    this.tasks[name] = { fn: fn, interval: interval, lastRun: 0, sleep: !!sleep };
                },
                start: function() {
                    if (this._tid) return;
                    var self = this;
                    // 内容切换最快档是 3.5s，400ms 的节拍对观感没有影响；
                    // 但主线程从「每帧被叫醒」变成「每秒醒 2.5 次」，待机功耗差一个量级
                    function tick() {
                        if (document.hidden) return;
                        var now = performance.now();
                        for (var name in self.tasks) {
                            var task = self.tasks[name];
                            // 静置跳过逻辑已移除：无论是否有交互都照常执行
                            if (now - task.lastRun >= task.interval) {
                                task.lastRun = now;
                                try { task.fn(); } catch (e) {}
                            }
                        }
                    }
                    tick();                       // 回前台先把到期的补跑一次
                    this._tid = setInterval(tick, 400);
                },
                stop: function() {
                    if (this._tid) {
                        clearInterval(this._tid);
                        this._tid = null;
                    }
                },
                remove: function(name) {
                    delete this.tasks[name];
                },
                setIdle: function(on) { this._idle = !!on; }
            };

            const STORAGE_PREFIX = 'su7_carousel_';

            /* 卡片一律走缩略图。相册里 149 张原图，最长边普遍 2000px 以上，
               单张最大 3MB —— 卡片显示宽度只有 170px，直接上原图等于把一张
               二十多 MB 的位图塞进显存，安卓上既卡又烫。
               腾讯云 COS 的 imageMogr2 在回源时就转成 640px webp：
               实测 3.03MB → 236KB、546KB → 36KB、141KB → 20KB。
               点开「看原图」时仍然用原始 URL，画质不受影响。 */
            const THUMB_HOST = 'gerenboke-1311553598.cos.ap-nanjing.myqcloud.com';
            function thumbOf(url, w) {
                if (!url || url.indexOf(THUMB_HOST) === -1) return url;
                if (url.indexOf('imageMogr2') !== -1) return url;
                return url + '?imageMogr2/thumbnail/' + w + 'x/format/webp/quality/82';
            }

            function saveCarouselState() {
                try {
                    localStorage.setItem(STORAGE_PREFIX + 'video_index', String(currentVideoIndex));
                    localStorage.setItem(STORAGE_PREFIX + 'avatar_index', String(avatarIndex));
                    localStorage.setItem(STORAGE_PREFIX + 'slide_index', String(slideIndex));
                } catch (e) {}
            }

            /* ------------------------------------------------------------------
               视频数据｜轮播视频
               新增：把 mp4 直链追加到数组末尾即可，自动参与轮播
               ------------------------------------------------------------------ */
            const videoList = [
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E8%A7%86%E9%A2%91%E8%BD%AE%E6%92%AD/15.mp4",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E8%A7%86%E9%A2%91%E8%BD%AE%E6%92%AD/12.mp4",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E8%A7%86%E9%A2%91%E8%BD%AE%E6%92%AD/17.mp4",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E8%A7%86%E9%A2%91%E8%BD%AE%E6%92%AD/%E5%BE%AE%E4%BF%A1%E8%A7%86%E9%A2%912026-08-31_152900_815.mp4",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E8%A7%86%E9%A2%91%E8%BD%AE%E6%92%AD/%E5%BE%AE%E4%BF%A1%E8%A7%86%E9%A2%912026-08-31_152927_535.mp4",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E8%A7%86%E9%A2%91%E8%BD%AE%E6%92%AD/18.mp4",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E8%A7%86%E9%A2%91%E8%BD%AE%E6%92%AD/5.mp4",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E8%A7%86%E9%A2%91%E8%BD%AE%E6%92%AD/6.mp4",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E8%A7%86%E9%A2%91%E8%BD%AE%E6%92%AD/7.mp4",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E8%A7%86%E9%A2%91%E8%BD%AE%E6%92%AD/8.mp4",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E8%A7%86%E9%A2%91%E8%BD%AE%E6%92%AD/3.mp4",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E8%A7%86%E9%A2%91%E8%BD%AE%E6%92%AD/4.mp4",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E8%A7%86%E9%A2%91%E8%BD%AE%E6%92%AD/%E5%BE%AE%E4%BF%A1%E8%A7%86%E9%A2%912026-09-04_113117_039.mp4",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E8%A7%86%E9%A2%91%E8%BD%AE%E6%92%AD/%E5%BE%AE%E4%BF%A1%E8%A7%86%E9%A2%912026-09-04_121903_004.mp4",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E8%A7%86%E9%A2%91%E8%BD%AE%E6%92%AD/9.mp4",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E8%A7%86%E9%A2%91%E8%BD%AE%E6%92%AD/10.mp4",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E8%A7%86%E9%A2%91%E8%BD%AE%E6%92%AD/11.mp4",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E8%A7%86%E9%A2%91%E8%BD%AE%E6%92%AD/16.mp4",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E8%A7%86%E9%A2%91%E8%BD%AE%E6%92%AD/13.mp4",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E8%A7%86%E9%A2%91%E8%BD%AE%E6%92%AD/14.mp4",
            ];
            /* ------------------------------------------------------------------
               头像数据｜左上角头像轮播（每 4 秒切一张）
               新增：把图片直链追加到数组末尾即可
               ------------------------------------------------------------------ */
            const avatarImages = [
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/su7/%E5%BE%AE%E4%BF%A1%E5%9B%BE%E7%89%87_20260822152043_404_1539.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E5%A4%B4%E5%83%8F%E8%BD%AE%E6%92%AD/1.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E5%A4%B4%E5%83%8F%E8%BD%AE%E6%92%AD/2.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E5%A4%B4%E5%83%8F%E8%BD%AE%E6%92%AD/3.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E5%A4%B4%E5%83%8F%E8%BD%AE%E6%92%AD/4.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E5%A4%B4%E5%83%8F%E8%BD%AE%E6%92%AD/5.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E5%A4%B4%E5%83%8F%E8%BD%AE%E6%92%AD/6.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E5%A4%B4%E5%83%8F%E8%BD%AE%E6%92%AD/7.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E5%A4%B4%E5%83%8F%E8%BD%AE%E6%92%AD/8.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E5%A4%B4%E5%83%8F%E8%BD%AE%E6%92%AD/9.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E5%A4%B4%E5%83%8F%E8%BD%AE%E6%92%AD/10.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E5%A4%B4%E5%83%8F%E8%BD%AE%E6%92%AD/11.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E5%A4%B4%E5%83%8F%E8%BD%AE%E6%92%AD/12.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E5%A4%B4%E5%83%8F%E8%BD%AE%E6%92%AD/13.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E5%A4%B4%E5%83%8F%E8%BD%AE%E6%92%AD/14.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E5%A4%B4%E5%83%8F%E8%BD%AE%E6%92%AD/15.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E5%A4%B4%E5%83%8F%E8%BD%AE%E6%92%AD/16.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E5%A4%B4%E5%83%8F%E8%BD%AE%E6%92%AD/17.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E5%A4%B4%E5%83%8F%E8%BD%AE%E6%92%AD/18.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E5%A4%B4%E5%83%8F%E8%BD%AE%E6%92%AD/19.jpg",
            ];
            /* ------------------------------------------------------------------
               图片数据｜顶栏图片卡轮播
               新增：把图片直链追加到数组末尾即可（已去重，勿重复添加）
               ------------------------------------------------------------------ */
            const slideImages = [
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/su7/%E5%BE%AE%E4%BF%A1%E5%9B%BE%E7%89%87_20260830233326_31_21.png",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/1.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/2.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/3.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/4.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/5.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/6.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/7.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/8.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/9.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/10.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/11.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/12.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/13.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/14.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/15.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/16.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/17.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/18.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/19.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/20.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/21.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/22.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/23.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/24.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/25.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/26.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/27.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/28.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/29.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/30.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/31.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/32.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/33.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/34.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/35.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/36.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/37.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/38.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/39.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/40.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/41.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/42.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/43.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/44.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/45.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/46.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/47.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/48.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/49.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/50.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/51.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/52.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/53.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/54.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/55.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/56.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/57.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/58.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/59.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/60.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/61.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/62.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/63.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/64.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/65.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/66.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/67.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/68.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/69.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/70.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/71.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/72.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/73.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/74.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/75.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/76.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/77.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/78.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/79.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/80.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/81.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/82.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/83.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/84.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/85.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/86.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/87.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/88.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/89.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/90.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/91.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/92.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/93.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/94.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/95.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/96.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/97.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/98.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/99.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/100.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/101.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/102.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/103.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/104.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/105.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/106.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/107.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/108.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/109.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/110.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/111.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/112.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/113.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/114.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/115.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/116.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/117.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/118.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/119.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/120.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/121.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/122.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/123.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/124.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/125.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/126.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/127.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/128.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/129.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/130.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/131.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/132.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/133.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/134.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/135.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/136.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/137.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/138.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/139.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/140.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/141.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/142.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/143.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/144.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/145.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/146.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/147.jpg",
                "https://gerenboke-1311553598.cos.ap-nanjing.myqcloud.com/%E5%88%98%E4%BA%A6%E8%8F%B2%E8%BD%AE%E6%92%AD%E5%9B%BE/148.jpg",
            ];

            /* ------------------------------------------------------------------
               裁切焦点｜与 slideImages 严格一一对应（第 n 项管第 n 张图）
               格式 "x,y" = object-position 的百分比。新增图片时若不加项，
               会退回 CSS 里的默认焦点 50% 30%（人像常见构图）。
               ------------------------------------------------------------------ */
            /* ==================================================================
               全屏浮层期间的「全站静默」
               ------------------------------------------------------------------
               浮层是整屏 backdrop-filter，背后每变一次，整屏模糊就要重算一轮。
               所以只要任一层浮层盖住屏幕，底下的图集、头像、岛文案、雨雪雷就全部停。
               用计数而不是布尔值：弹层里再点开城市选择时两层都在，先关的那层
               不能把轮换提前放出来。
               （页面照片底纹移除后，这里只剩「暂停/恢复」这一个职责。）
               ================================================================== */
            var uiBusy = 0;
            function uiPause(keepFx) {
                uiBusy++;
                /* §41 keepFx：天气弹层 / 日历 / 城市选择器打开时不再停粒子。
                   这三层是 z-index 10100 的半透明玻璃，canvas 已经被抬到 10150 跑在它上面，
                   而 backdrop-filter 只模糊自己下面的东西 —— 所以雨雪继续画，
                   并不会多出一分「整屏模糊重算」的钱。
                   图集查看器和视频弹窗照旧停（那两个是真的整屏盖住，且底图在变）。 */
                if (!keepFx && wxFx && wxFx.pause) wxFx.pause();      // 雨/雪/雷一起停，见下面 wxFx
            }
            function uiResume() {
                if (uiBusy > 0) uiBusy--;
                if (uiBusy) return;
                if (wxFx && wxFx.resume) wxFx.resume();
            }

            /* ==================================================================
               §52 弹层滚动锁（样式见 §52 段）
               ------------------------------------------------------------------
               三个弹层（天气详情 / 月历 / 城市选择）都是 position:fixed，
               盖住了屏幕，可页面本身并没有被锁住。弹层内容不满 86vh 时它自己没有
               可滚的东西，手指往下拽，滚动就顺着滚动链传到底下的页面 ——
               于是"弹层一动不动，背后的页面一直往下掉"，拽多久掉多久。
               这里用一个 MutationObserver 盯住三层的 show 类（比在每个 open/close
               里各插一行更稳，漏一处就白修）：任一层开着就把 html 的滚动关掉。
               关层时推迟 220ms 再解锁，一是让面板滑出去的动画期间页面别动，
               二是天气弹层里点城市会「关天气 → 160ms 后开城市」，中间不能闪一下解锁。
               ================================================================== */
            var sheetScrollLock = (function () {
                var IDS = ['weatherSheetOverlay', 'monthCalendarOverlay', 'cityPickerOverlay'];
                var root = document.documentElement;
                var lastY = 0, unlockT = 0, mo = null;

                function anyOpen() {
                    for (var i = 0; i < IDS.length; i++) {
                        var el = document.getElementById(IDS[i]);
                        if (el && el.classList.contains('show')) return true;
                    }
                    return false;
                }

                function lock() {
                    if (unlockT) { clearTimeout(unlockT); unlockT = 0; }
                    if (root.classList.contains('sheet-open')) return;
                    /* overflow:hidden 会让 scrollTop 归零，先把位置记下来 */
                    lastY = window.pageYOffset ||
                        (document.scrollingElement ? document.scrollingElement.scrollTop : 0) || 0;
                    root.classList.add('sheet-open');
                }

                function unlock() {
                    if (!root.classList.contains('sheet-open') || unlockT) return;
                    unlockT = setTimeout(function () {
                        unlockT = 0;
                        if (anyOpen()) return;          // 期间又打开了，别解
                        root.classList.remove('sheet-open');
                        if (!lastY) return;
                        var y = lastY;
                        lastY = 0;
                        requestAnimationFrame(function () {
                            try { window.scrollTo(0, y); } catch (e) { }
                        });
                    }, 220);
                }

                function sync() { if (anyOpen()) lock(); else unlock(); }

                function init() {
                    if (!window.MutationObserver) { sync(); return; }
                    if (mo) return;
                    mo = new MutationObserver(sync);
                    for (var i = 0; i < IDS.length; i++) {
                        var el = document.getElementById(IDS[i]);
                        if (el) mo.observe(el, { attributes: true, attributeFilter: ['class'] });
                    }
                    sync();
                }

                init();
                return { sync: sync, init: init };
            })();

            /* ==================================================================
               帧率采样 → 自动切「中档」（html.perf-mid，样式见 §37.1）
               ------------------------------------------------------------------
               为什么需要：卡不卡跟机型强相关，写死设备名单必然漏（这台小米 18 Pro
               有 8 核，`hardwareConcurrency<=4` 那套判断永远命中不了，所以
               .low-perf 一次都没生效过，重效果全开着跑）。
               这里不猜设备，直接量：连续取 120 帧，超过 22ms（<45fps）的帧
               占比过半 → 判定为跑不动，挂 perf-mid。
               两个细节：
                 · 只在「没有全屏弹层、页面可见」时采样 —— 打开查看器时的掉帧
                   是正常的，不能算到设备头上；
                 · 判完不写死：30 秒后再量一次，如果其实很流畅就把中档撤掉，
                   避免一次偶发卡顿永久降级。结果同步进 localStorage，
                   下次进来首帧前就生效。
               ================================================================== */
            (function () {
                var root = document.documentElement;
                if (root.classList.contains('low-perf')) return;   // 已经是更狠的那档，不用管
                var KEY = 'plate_perf_mode';
                var frames = 0, slow = 0, prev = 0, round = 0, done = false, appliedHere = false;

                function overlaysOpen() {
                    return !!document.querySelector(
                        '.viewer.show,.video-popup.active,.month-calendar-overlay.show,' +
                        '.weather-sheet-overlay.show,.city-picker-overlay.show');
                }
                function busiest() {
                    return document.hidden || overlaysOpen();
                }
                function apply(mid) {
                    if (mid) root.classList.add('perf-mid');
                    else root.classList.remove('perf-mid');
                    try { localStorage.setItem(KEY, mid ? 'mid' : 'full'); } catch (e) {}
                }
                function judge() {
                    var ratio = frames ? slow / frames : 0;
                    if (round === 0) {
                        if (ratio >= 0.55) { apply(true); appliedHere = true; }
                        round = 1; frames = 0; slow = 0; prev = 0;
                        setTimeout(function () { requestAnimationFrame(tick); }, 24000);
                        return;
                    }
                    done = true;
                    /* 第二轮只用来「治疗上一次访问留下的降级」：
                       如果这次是刚判出来的中档，就不能拿"开着中档跑得很好"当证据把它撤掉，
                       否则会来回横跳。只有「中档是上次存的、这次全程流畅」才还原。 */
                    if (!appliedHere && ratio <= 0.18 && root.classList.contains('perf-mid')) apply(false);
                }
                var t0 = 0;
                function tick(t) {
                    if (done) return;
                    if (!t0) t0 = performance.now();
                    if (busiest()) { prev = 0; requestAnimationFrame(tick); return; }
                    /* 每帧都计数，不设"太快的帧不算"的门槛：
                       一是为了统计口径简单，二是万一某些内核给的 rAF 时间戳不推进
                       （d 恒为 0），frames 会永远停在 0、采样永不结束。
                       另外加一道 8 秒硬上限，任何情况下都能收敛。 */
                    if (prev) {
                        var d = t - prev;
                        if (d > 0) { frames++; if (d > 22) slow++; }
                    }
                    prev = t;
                    if (frames >= 120 || performance.now() - t0 > 8000) { judge(); return; }
                    requestAnimationFrame(tick);
                }
                setTimeout(function () { requestAnimationFrame(tick); }, 5200);
            })();

            /* ==================================================================
               天气氛围层（样式见 §34）
               ------------------------------------------------------------------
               输入：weather_code / 当前降水量(mm/h) / 风速 / 能见度 / 云量 /
                     是否白天 / 当日日照进度 / PM2.5
               输出：整页日光、雨丝、雪粒、雾、霾、闪电

               雨量 → 雨势：Open-Meteo 的 current.precipitation 是「过去一小时
               的毫米数」，正好等于 mm/h，直接按国内雨量口径分四档：
                 <0.6 毛毛雨 · <2.5 小雨 · <8 中雨 · ≥8 大雨
               密度和下落速度必须一起涨 —— 只涨密度看起来像"贴图在动"，
               雨速也涨才有"雨变大了"的重量感。

               粒子走 canvas 而不是 DOM：200 条雨丝做成 DOM 就是 200 个重绘层，
               中低端安卓会直接掉帧；canvas 一帧只清一次屏、一次 stroke 画完。

               为什么"以前看着僵硬"：所有雨丝共用一套 alpha/线宽，且倾角是个常数，
               整屏就是一张平行斜线在匀速平移。现在每颗粒子带 depth，
               按远近分三层（粗细/浓淡/长短/快慢都不同），倾角再叠一层阵风摆动，
               雨点落到屏底溅水花 —— 近处的水花大、远处的只留一个小环。
               ================================================================== */
            var wxFx = (function () {
                var canvas = document.getElementById('wxFxCanvas');
                var sunEl = document.getElementById('wxFxSun');
                var glowEl = document.getElementById('wxFxGlow');
                var frontEl = document.getElementById('wxFxFront');
                var cloudEl = document.getElementById('wxFxCloud');
                var fogEl = document.getElementById('wxFxFog');
                var hazeEl = document.getElementById('wxFxHaze');
                var smogEl = document.getElementById('wxFxSmog');
                var flashEl = document.getElementById('wxFxFlash');
                var boltEl = document.getElementById('wxFxBolt');
                var boltCoreEl = document.getElementById('wxFxBoltCore');
                var boltHaloEl = document.getElementById('wxFxBoltHalo');
                var boltForkEl = document.getElementById('wxFxBoltFork');
                var backEl = document.getElementById('wxFxBack');
                /* §39 新增四层：晴天的斜射日光、雨天的湿地反光、
                   雾的整页罩 + 卡片上的浓雾层 */
                var sunWashEl = document.getElementById('wxFxSunWash');
                var wetEl = document.getElementById('wxFxWet');
                var fogMaskEl = document.getElementById('wxFxFogMask');
                var fogFrontEl = document.getElementById('wxFxFogFront');
                var stormEl = document.getElementById('wxFxStorm');
                var skyEl = document.getElementById('wxFxSky');
                /* §50 云的随机：几何和节奏都在载入时抽一次。
                   CSS 里的 --p1~--p4 只是构图基准，这里各抖 ±6% —— 六团云就不再是
                   同一个模子；时长和相位也各自错开，云不会集体同频呼吸。
                   放在早退判断之前：就算这页没有雨雪 canvas，云照样该动。 */
                (function seedClouds() {
                    var els = document.querySelectorAll('.wxfx-storm i,.wxfx-sky i');
                    var k, j, e, cs, raw, mm, vx, vy;
                    for (k = 0; k < els.length; k++) {
                        e = els[k];
                        var drift = 15 + Math.random() * 11;      /* 15~26s 漂一趟 */
                        var morph = 9 + Math.random() * 7;        /* 9~16s 改一次形 */
                        /* 每团云的浓淡也不一样：六团一样黑的时候，它们互相压住的地方
                           没有边界，横向漂起来就是"一块均匀的灰在挪"，看不出在动。
                           拉开浓淡，谁在前谁在后一眼分明，位移才读得出来 */
                        e.style.opacity = (0.62 + Math.random() * 0.36).toFixed(2);
                        e.style.setProperty('--dur', drift.toFixed(1) + 's');
                        e.style.setProperty('--dl', (-Math.random() * drift).toFixed(1) + 's');
                        e.style.setProperty('--mdur', morph.toFixed(1) + 's');
                        e.style.setProperty('--mdl', (-Math.random() * morph).toFixed(1) + 's');
                        try { cs = window.getComputedStyle(e); } catch (eCs) { cs = null; }
                        if (!cs) continue;
                        for (j = 1; j <= 4; j++) {
                            raw = (cs.getPropertyValue('--p' + j) || '').replace(/^\s+|\s+$/g, '');
                            mm = raw.split(/\s+/);
                            if (mm.length !== 2) continue;         /* 白云只有三团 */
                            vx = parseFloat(mm[0]) + (Math.random() * 12 - 6);
                            vy = parseFloat(mm[1]) + (Math.random() * 10 - 5);
                            if (!(vx >= 0)) continue;
                            if (vx < 14) vx = 14; else if (vx > 86) vx = 86;
                            if (vy < 18) vy = 18; else if (vy > 82) vy = 82;
                            e.style.setProperty('--p' + j, Math.round(vx) + '% ' + Math.round(vy) + '%');
                        }
                    }
                })();
                var noop = { apply: function () { }, refresh: function () { } };
                if (!canvas || !canvas.getContext || !backEl || !sunEl) return noop;

                var ctx = canvas.getContext('2d');
                var isLowEnd = document.documentElement.classList.contains('low-perf');
                var reduce = false;
                try {
                    reduce = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
                } catch (eM) { }
                /* §40 以前这里是 noParticles = reduce || saveData，命中就一个粒子都不画。
                   两个都不站得住：
                   - 省流量模式：天气特效不下载任何字节，跟流量无关，却把雨雪全关了
                   - 减少动态效果：本意是别晃，不是"天气不存在"，一根雨丝都没有会被当成坏了
                   现在改成按比例减量：reduce 留四成，低端机再打七二折。
                   安卓省电模式下 saveData 常为 true，这是"外面在下雨、页面却没雨"的头号元凶 */
                var patScale = reduce ? 0.42 : 1;                       // 粒子数量系数
                if (reduce) {
                    try { document.documentElement.classList.add('reduce-motion'); } catch (eRm) { }
                }

                /* 四档雨：数量 / 速度(px/s) / 线长 / 线宽 / 透明度
                   §42 整体加强：以前最短一档只有 10~15px 长、透明度 .26，
                   在 390 宽的屏上就是一片几乎看不见的灰点，「在下雨」这件事要靠水花才看得出来。
                   人眼判断「雨在落」主要靠两件事：线段够长（有方向）、条数够密（有层次）。
                   所以线长拉长四成、透明度提三成、条数加三成、速度略提；
                   颜色不动（§40 刚调成低饱和冷灰，再加深就又变成画上去的斜线了）。 */
                var RAIN = [
                    { n: 0, sp: [0, 0], len: [0, 0], w: 1, a: 0 },
                    { n: 68, sp: [620, 830], len: [16, 23], w: 1.22, a: .38 },
                    { n: 132, sp: [800, 1050], len: [21, 30], w: 1.38, a: .46 },
                    { n: 200, sp: [1000, 1260], len: [27, 38], w: 1.55, a: .56 },
                    { n: 272, sp: [1200, 1560], len: [33, 48], w: 1.7, a: .64 }
                ];
                var SNOW = [
                    { n: 0, sp: [0, 0] },
                    { n: 62, sp: [42, 78] },
                    { n: 110, sp: [50, 92] },
                    { n: 168, sp: [58, 105] },
                    { n: 215, sp: [64, 118] }
                ];

                var kind = 'none', level = 0, slant = 0.12;
                var drops = [], W = 0, H = 0, dpr = 1;
                var raf = 0, lastT = 0, started = false;
                var boltTimer = 0, lastInput = null;

                /* 深度分段点（build 时按 dep 排完序算出）+ 溅水池。
                   池子固定 40 个对象、循环复用，不每帧 new，省掉垃圾回收的抖动 */
                var cut1 = 0, cut2 = 0;
                var SPL_MAX = 40, splMax = 0, splCount = 0;
                var spl = (function () {
                    var a = [], i, j, drops3;
                    for (i = 0; i < SPL_MAX; i++) {
                        drops3 = [];
                        for (j = 0; j < 4; j++) {
                            drops3.push({ x: 0, y: 0, vx: 0, vy: 0, r: 1, live: false });
                        }
                        a.push({ life: 0, life0: 1, x: 0, y: 0, dep: 0, d: drops3 });
                    }
                    return a;
                })();

                /* ---- 积雪 ----
                   雪不落地就没法"停下来"。这里把屏底切成 N 列，雪粒落点附近的几列
                   长一点高度（邻居只长三分之一，堆出来才是坡不是柱子），
                   每帧再按 dt 慢慢化掉一点 —— 下得越久堆得越高，雪停了自己退下去。
                   另有一个固定池存"停在雪面上"的雪粒：几秒内保持可见再淡出，
                   不然雪片一碰地就消失，看着像掉进了黑洞。 */
                var pile = null, pileN = 0, pileStep = 1, pileCap = 28, pileGrad = null;
                /* 每列自己的上限（0.55~1 × pileCap）：所有列都顶到同一个高度，
                   雪面就会是一条直线 —— 每列给个不同的天花板，堆满了也是起伏的 */
                var pileMax = null;
                var STUCK_MAX = 44, stuck = [], stuckCount = 0;
                (function () {
                    for (var i = 0; i < STUCK_MAX; i++) stuck.push({ x: 0, y: 0, r: 1, life: 0, life0: 1 });
                })();

                function rnd(a, b) { return a + Math.random() * (b - a); }
                function isDark() { return document.documentElement.classList.contains('dark-mode'); }

                /* §40 雨色。
                   雨滴本身是透明的，人眼看到的其实是它折射出来的环境光 —— 所以雨丝不该带明显色相。
                   以前浅色主题用 rgba(42,82,130) 深藏蓝：饱和度太高，在米白底面上像用蓝笔
                   画上去的一排斜线；深色主题的 rgba(198,224,253) 又偏荧光蓝，像霓虹灯。
                   现在收到低饱和的冷灰（浅色）/ 去蓝的冷白（深色）。
                   水花在浅色底上比雨丝再深一档才看得见 —— 真实溅水就是「暗点 + 高光」，
                   纯白反而糊在背景里 */
                var INK_RAIN_L = 'rgba(107,121,140,1)';
                var INK_RAIN_D = 'rgba(211,225,241,1)';
                var INK_SPL_L = 'rgba(90,105,126,1)';
                var INK_SPL_D = 'rgba(228,238,250,1)';
                function rainInk() { return isDark() ? INK_RAIN_D : INK_RAIN_L; }
                function splInk() { return isDark() ? INK_SPL_D : INK_SPL_L; }

                function resize() {
                    /* §55 1.8 → 1.5：这块画布是满屏的，成本几乎全在每帧填充的像素数上。
                       1.8 时 774×1678 ≈ 130 万像素/帧；1.5 时 645×1398 ≈ 90 万（−31%）。
                       雨丝只有 1~1.5 CSS px 宽，画布再高清也只是把一根细线画得更细，
                       在 2.6 倍屏上放大回去反而更柔和 —— 雪粒/雨点同理，看不出来。 */
                    dpr = Math.min(1.5, window.devicePixelRatio || 1);
                    W = canvas.clientWidth || window.innerWidth;
                    H = canvas.clientHeight || window.innerHeight;
                    canvas.width = Math.max(1, Math.round(W * dpr));
                    canvas.height = Math.max(1, Math.round(H * dpr));
                    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
                    ctx.lineCap = 'round';
                    // 积雪：约每 16px 一列，最高 4.5% 屏高（390×844 上约 38px）
                    pileN = Math.max(12, Math.round(W / 16));
                    pileStep = W / (pileN - 1);
                    pileCap = Math.max(14, Math.min(20, H * 0.024));
                    pile = new Float32Array(pileN);
                    pileMax = new Float32Array(pileN);
                    for (var pi = 0; pi < pileN; pi++) {
                        pileMax[pi] = pileCap * (0.55 + Math.random() * 0.45);
                    }
                    pileGrad = ctx.createLinearGradient(0, H - pileCap, 0, H + 2);
                    if (isDark()) {
                        pileGrad.addColorStop(0, 'rgba(232,240,255,.90)');
                        pileGrad.addColorStop(.55, 'rgba(206,222,248,.80)');
                        pileGrad.addColorStop(1, 'rgba(186,204,238,.62)');
                    } else {
                        pileGrad.addColorStop(0, 'rgba(255,255,255,.96)');
                        pileGrad.addColorStop(.55, 'rgba(240,247,255,.90)');
                        pileGrad.addColorStop(1, 'rgba(226,238,252,.78)');
                    }
                    build(true);
                }

                /* 每颗粒子带一个 depth（0=最远，1=最近）。
                   远处更细更淡更慢更短，近处更粗更亮更快更长 —— 参数一分离，
                   满屏雨丝立刻有前后层次，不再像"一张斜纹纸在平移"。
                   粒子按 depth 排序存放，绘制时切成三段批量 stroke，
                   两百条线只多两次 draw call。 */
                function newDrop(anywhere) {
                    var d = {
                        x: 0, y: 0, sp: 0, len: 0,
                        dep: Math.random(),
                        r: 1,
                        ph: rnd(0, Math.PI * 2)
                    };
                    d.r = 0.85 + d.dep * 2.0;
                    place(d, anywhere);
                    return d;
                }

                /* 落点与运动参数：depth 参与速度/线长，远近的速度差本身就是纵深感 */
                function place(d, anywhere) {
                    var tb = kind === 'rain' ? RAIN[level] : SNOW[level];
                    d.sp = rnd(tb.sp[0], tb.sp[1]) * (0.78 + d.dep * 0.34);
                    if (kind === 'rain') {
                        d.len = rnd(RAIN[level].len[0], RAIN[level].len[1]) * (0.72 + d.dep * 0.52);
                    }
                    d.x = rnd(-40, W + 40);
                    d.y = anywhere ? rnd(-H, H) : rnd(-90, -8);
                }

                function build(reseed) {
                    var n = 0;
                    if (kind === 'rain') n = Math.round(RAIN[level].n * patScale);
                    if (kind === 'snow') n = Math.round(SNOW[level].n * patScale);
                    if (isLowEnd) n = Math.round(n * 0.62);
                    // 兜底：算下来太少就补到看得见的量，省电不等于"今天不下雨"
                    if (kind !== 'none' && n < 8) n = level >= 3 ? 16 : 9;
                    if (reseed) drops.length = 0;
                    while (drops.length > n) drops.pop();
                    while (drops.length < n) drops.push(newDrop(true));
                    // 档位变了：已有粒子重新分配速度/线长，雨势变化才有连续感
                    var tb = kind === 'rain' ? RAIN[level] : SNOW[level];
                    for (var i = 0; i < drops.length; i++) {
                        var d = drops[i];
                        d.r = 0.85 + d.dep * 2.0;
                        d.sp = rnd(tb.sp[0], tb.sp[1]) * (0.78 + d.dep * 0.34);
                        if (kind === 'rain') {
                            d.len = rnd(RAIN[level].len[0], RAIN[level].len[1]) * (0.72 + d.dep * 0.52);
                        }
                    }
                    // 按远近排序，切出两个分界点，绘制时按段批量上色
                    drops.sort(function (a, b) { return a.dep - b.dep; });
                    cut1 = 0; cut2 = 0;
                    for (i = 0; i < drops.length; i++) {
                        if (drops[i].dep < 0.34) cut1 = i + 1;
                        else if (drops[i].dep < 0.7) cut2 = i + 1;
                    }
                    if (cut2 < cut1) cut2 = cut1;
                    splMax = Math.round((isLowEnd ? 15 : (level >= 3 ? 34 : 22)) * patScale);
                    if (kind === 'rain' && splMax < 6) splMax = 6;       // 溅水是雨天的灵魂，不能省掉
                    if (reseed) splCount = 0;
                }

                /* ---------------- 积雪 ---------------- */
                function pileAt(x) {
                    if (!pile || !pileN) return 0;
                    var i = Math.round(x / pileStep);
                    if (i < 0) i = 0; else if (i >= pileN) i = pileN - 1;
                    return pile[i];
                }

                /* 落点抬高：主列 +1.4~2.6，左右邻居各 +0.5 —— 只有主列会堆成"柱子"。
                   单次加得够多，雪才在十几秒里明显堆起来；融化率保持很低，
                   一旦停雪，雪线会慢慢退（见 pileMelt） */
                function pileAdd(x) {
                    if (!pile || !pileN) return;
                    var i = Math.round(x / pileStep);
                    if (i < 0) i = 0; else if (i >= pileN) i = pileN - 1;
                    pile[i] = Math.min(pileMax[i], pile[i] + rnd(2.4, 4));
                    if (i > 0) pile[i - 1] = Math.min(pileMax[i - 1], pile[i - 1] + 0.8);
                    if (i < pileN - 1) pile[i + 1] = Math.min(pileMax[i + 1], pile[i + 1] + 0.8);
                }

                function pileMelt(dt) {
                    if (!pile) return;
                    // 融化比堆积慢一个量级：雪一停，雪线会自己慢慢退回去
                    var d = dt * 0.3;
                    for (var i = 0; i < pileN; i++) {
                        if (pile[i] > 0) { pile[i] -= d; if (pile[i] < 0) pile[i] = 0; }
                    }
                }

                function pileClear() {
                    if (pile) for (var i = 0; i < pileN; i++) pile[i] = 0;
                    for (var k = 0; k < STUCK_MAX; k++) stuck[k].life = 0;
                    stuckCount = 0;
                }

                /* 停在雪面上的雪粒：几秒内不动，最后 0.8s 淡出 */
                function stuckAdd(x, y, r) {
                    if (stuckCount >= STUCK_MAX) return;
                    for (var i = 0; i < STUCK_MAX; i++) {
                        var s = stuck[i];
                        if (s.life > 0) continue;
                        stuckCount++;
                        s.life = s.life0 = rnd(3.5, 9);
                        s.x = x; s.y = y; s.r = r;
                        return;
                    }
                }

                function drawPile(dt) {
                    if (!pile || !pileN) return;
                    for (var i = 0; i < STUCK_MAX; i++) {
                        var s = stuck[i];
                        if (s.life <= 0) continue;
                        s.life -= dt;
                        if (s.life <= 0) { s.life = 0; stuckCount--; continue; }
                    }
                    var any = false;
                    for (i = 0; i < pileN; i++) if (pile[i] > 0.6) { any = true; break; }
                    if (!any) return;
                    /* 一条穿过每列顶点的二次曲线：雪面是圆滑的坡，
                       逐列折线会在 3 倍屏上看出锯齿 */
                    ctx.beginPath();
                    ctx.moveTo(-2, H + 2);
                    var px = 0, py = H - pile[0];
                    ctx.lineTo(-2, py);
                    for (var k = 1; k < pileN; k++) {
                        var cx = k * pileStep, cy = H - pile[k];
                        ctx.quadraticCurveTo(px, py, (px + cx) / 2, (py + cy) / 2);
                        px = cx; py = cy;
                    }
                    ctx.lineTo(W + 2, py);
                    ctx.lineTo(W + 2, H + 2);
                    ctx.closePath();
                    ctx.globalAlpha = 1;
                    ctx.fillStyle = pileGrad || 'rgba(255,255,255,.9)';
                    ctx.fill();
                    /* 雪面的一道高光：只描边、不加 shadowBlur（全宽阴影每帧都要重算），
                       有这一笔，雪堆的顶边才不是一条硬切的白线 */
                    ctx.globalAlpha = 0.5;
                    ctx.lineWidth = 2.5;
                    ctx.strokeStyle = isDark() ? 'rgba(246,250,255,.75)' : 'rgba(255,255,255,.95)';
                    ctx.stroke();
                    /* 雪面上的雪粒：颜色比雪面深一点，才看得见"停住的雪花" */
                    ctx.fillStyle = isDark() ? 'rgba(198,216,244,1)' : 'rgba(176,198,228,1)';
                    for (i = 0; i < STUCK_MAX; i++) {
                        var p = stuck[i];
                        if (p.life <= 0) continue;
                        ctx.globalAlpha = 0.85 * Math.min(1, p.life / 0.8);
                        ctx.beginPath();
                        ctx.arc(p.x, p.y, p.r, 0, 6.2832);
                        ctx.fill();
                    }
                    ctx.globalAlpha = 1;
                }

                /* ---------------- 溅水 ----------------
                   雨点砸到屏底的那一下：一个扁椭圆水环 + 四颗弹起的小水珠。
                   椭圆横向宽、纵向只有 0.3（落在平面上是圆的投影，不是气泡），
                   水珠走抛物线，落回地面就消失。池子固定大小，满了不再生，
                   所以大雨时底部是"一片在溅"，而不是每滴都蹦一下。 */
                function spawnSplash(x, y, dep) {
                    if (splMax <= 0 || splCount >= splMax) return;
                    var s = null, i;
                    for (i = 0; i < SPL_MAX; i++) {
                        if (spl[i].life <= 0) { s = spl[i]; break; }
                    }
                    if (!s) return;
                    splCount++;
                    s.life = s.life0 = rnd(0.34, 0.52) * (0.85 + dep * 0.3);
                    s.x = x; s.y = y; s.dep = dep;
                    for (i = 0; i < s.d.length; i++) {
                        var p = s.d[i];
                        // 0/2 往左、1/3 往右：两边都有，才不像"统一往一边弹"
                        var dir = (i % 2 === 0) ? -1 : 1;
                        p.x = x; p.y = y - 2;
                        p.vx = dir * rnd(30, 132) * (0.5 + dep * 0.9);
                        p.vy = -rnd(82, 248) * (0.5 + dep * 0.85);
                        p.r = (0.8 + dep * 1.75) * rnd(0.85, 1.2);
                        p.live = true;
                    }
                }

                function drawSplash(dt) {
                    if (!splCount) return;
                    ctx.strokeStyle = splInk();
                    ctx.fillStyle = ctx.strokeStyle;
                    for (var i = 0; i < splMax; i++) {
                        var s = spl[i];
                        if (s.life <= 0) continue;
                        s.life -= dt;
                        if (s.life <= 0) { s.life = 0; splCount--; continue; }
                        var k = s.life0 > 0 ? s.life / s.life0 : 0;   // 1 → 0
                        if (k > 1) k = 1; else if (k < 0) k = 0;      // 双保险：半径不能算成负的
                        var age = 1 - k;
                        /* 砸下去的第一下：一个亮点。只有 0.14 的寿命 ——
                           缺了它，水环是从 1px 直接长出来的，看着像"凭空出现" */
                        if (age < 0.14) {
                            var ir = 2.2 + s.dep * 2.6;
                            ctx.globalAlpha = 0.8 * (1 - age / 0.14);
                            ctx.beginPath();
                            ctx.ellipse(s.x, s.y - 3, ir, ir * 0.42, 0, 0, 6.2832);
                            ctx.fill();
                        }
                        /* 冲击圈只活头 45%：画久了会变成一圈描边，看着像手绘的椭圆；
                           真实的溅水是"一下"就散掉，留给人眼的只是水珠。
                           两圈不同步：外圈扩得快而淡，内圈慢而实 —— 真水面上
                           一次撞击本来就不止一道波纹 */
                        if (age < 0.45) {
                            ctx.lineWidth = 1.5;
                            var rr = 2 + age * (15 + s.dep * 17);
                            ctx.globalAlpha = 0.86 * (1 - age / 0.45);
                            ctx.beginPath();
                            ctx.ellipse(s.x, s.y - 3, rr, rr * 0.3, 0, 0, 6.2832);
                            ctx.stroke();
                        }
                        if (age > 0.05 && age < 0.3) {
                            ctx.lineWidth = 1.2;
                            var r2 = 1.6 + (age - 0.05) * (10 + s.dep * 10);
                            ctx.globalAlpha = 0.6 * (1 - (age - 0.05) / 0.25);
                            ctx.beginPath();
                            ctx.ellipse(s.x, s.y - 3, r2, r2 * 0.34, 0, 0, 6.2832);
                            ctx.stroke();
                        }
                        /* 水珠：圆形 + 抛物线，落回地面就消失 */
                        ctx.globalAlpha = k * (0.55 + s.dep * 0.45);
                        ctx.beginPath();
                        for (var j = 0; j < s.d.length; j++) {
                            var p = s.d[j];
                            if (!p.live) continue;
                            p.vy += 1050 * dt;
                            p.x += p.vx * dt;
                            p.y += p.vy * dt;
                            if (p.y > s.y - 2) { p.live = false; continue; }
                            ctx.moveTo(p.x + p.r, p.y);
                            ctx.arc(p.x, p.y, p.r, 0, 6.2832);
                        }
                        ctx.fill();
                    }
                }

                /* 一段雨丝：同一 depth 区间共用线宽/透明度，一次 stroke 画完 */
                function rainPass(dt, sl, from, to, aMul, wMul) {
                    if (to <= from) return;
                    var cfg = RAIN[level];
                    ctx.strokeStyle = rainInk();
                    ctx.lineWidth = cfg.w * wMul;
                    ctx.globalAlpha = cfg.a * aMul;
                    ctx.beginPath();
                    for (var i = from; i < to; i++) {
                        var d = drops[i];
                        var dy = d.sp * dt;
                        d.y += dy;
                        d.x += dy * sl;
                        if (d.y >= H || d.x > W + 90 || d.x < -90) {
                            /* 头碰到屏底就是砸在地上：溅一下，再从顶上重新落。
                               概率 0.85：以前 0.55 时大雨也只有一半雨丝起水花，
                               看上去像"雨水凭空消失" */
                            if (d.y >= H && d.x > -8 && d.x < W + 8 && Math.random() < 0.85) {
                                spawnSplash(d.x, H, d.dep);
                            }
                            place(d, false);
                            continue;          // 这一帧不画，下一帧它已经在屏幕上方
                        }
                        ctx.moveTo(d.x, d.y);
                        ctx.lineTo(d.x - sl * d.len, d.y - d.len);
                    }
                    ctx.stroke();
                    /* §42 头部拖尾。一条从头到尾一个 alpha 的线，静态看是「斜线」，
                       动起来还是「斜线在平移」。真实的高速雨滴在快门里是头亮尾淡的长条 ——
                       把靠落点那头再压一道更实、更短的线，人眼立刻就读成「在往下落」。
                       成本很低：同一批粒子，路径翻倍，stroke 次数 +1（不是 +N）。 */
                    ctx.globalAlpha = Math.min(1, cfg.a * aMul * 1.55);
                    ctx.lineWidth = cfg.w * wMul * 0.92;
                    ctx.beginPath();
                    for (i = from; i < to; i++) {
                        var dh = drops[i];
                        if (dh.y >= H || dh.x > W + 90 || dh.x < -90) continue;
                        var hl = dh.len * 0.3;
                        ctx.moveTo(dh.x, dh.y);
                        ctx.lineTo(dh.x - sl * hl, dh.y - hl);
                    }
                    ctx.stroke();
                }

                function snowPass(dt, t, sl, from, to, aMul) {
                    if (to <= from) return;
                    ctx.fillStyle = isDark() ? 'rgba(238,246,255,1)' : 'rgba(146,176,210,1)';
                    ctx.globalAlpha = 0.9 * aMul;
                    for (var i = from; i < to; i++) {
                        var d = drops[i];
                        /* 摆动按 depth 分频：近的摆得慢而大，远的几乎笔直下垂 */
                        var sway = Math.sin(t / (900 + d.dep * 1100) + d.ph) * (0.3 + d.dep * 0.7);
                        d.y += d.sp * dt;
                        d.x += sway * dt * 60 + sl * d.sp * dt * 0.55;
                        if (d.x > W + 34 || d.x < -34) {
                            place(d, false);
                            continue;
                        }
                        /* 碰到屏底 = 落在雪面上：就地堆一点高度，偶尔留一片停在上面 */
                        if (d.y > H - d.r) {
                            pileAdd(d.x);
                            if (Math.random() < 0.5) {
                                stuckAdd(d.x, H - pileAt(d.x) - d.r * 0.5, Math.max(1, d.r * 1.05));
                            }
                            place(d, false);
                            continue;
                        }
                        ctx.beginPath();
                        ctx.arc(d.x, d.y, d.r, 0, 6.2832);
                        ctx.fill();
                    }
                }

                function frame(t) {
                    raf = requestAnimationFrame(frame);
                    /* 中档下粒子压到 ~30fps：这块画布的成本全在「每帧重画 N 条线/圆」，
                       少画一半帧，雨看着只是稍微慢一点，CPU 直接砍一半。
                       用 lastT 做节拍基准，所以跳过帧时 dt 会自动累积，雨速不变。 */
                    if (lastT && t - lastT < 30 &&
                        document.documentElement.classList.contains('perf-mid')) return;
                    /* §57 空闲降档：人不在的时候没必要 60fps 地画雨 */
                    if (lastT && t - lastT < 100 &&
                        document.documentElement.classList.contains('fx-idle')) return;
                    var dt = lastT ? Math.min(64, t - lastT) / 1000 : 0.016;
                    /* §40 时间戳回退（从 bfcache 回来、调试器推帧、系统改时间）时
                       t - lastT 会是负数，dt 跟着变负 —— 粒子倒着走，水花半径算成
                       负数，ellipse 抛异常把整帧打断，后面的雨丝雪堆全都不画。
                       一旦发生就是「雨突然没了」，所以这里必须垫一个下限 */
                    if (!(dt > 0)) dt = 0.016;
                    lastT = t;
                    ctx.clearRect(0, 0, W, H);
                    if (!drops.length && !splCount) return;
                    /* 阵风：整体倾角在 ±20% 之间慢慢摆，再叠一层 7% 的短周期抖动。
                       以前所有雨丝共用一个固定 slant，看着像整张斜纹纸被平移；
                       有了起伏才有"一阵一阵"的风感。雪同理，只是吃得轻一些 */
                    var sl = slant * (1 + 0.2 * Math.sin(t / 4300) + 0.07 * Math.sin(t / 1270));
                    if (kind === 'rain') {
                        rainPass(dt, sl, 0, cut1, 0.52, 0.78);
                        rainPass(dt, sl, cut1, cut2, 0.82, 0.98);
                        rainPass(dt, sl, cut2, drops.length, 1, 1.18);
                    } else if (kind === 'snow') {
                        snowPass(dt, t, sl, 0, cut1, 0.45);
                        snowPass(dt, t, sl, cut1, cut2, 0.75);
                        snowPass(dt, t, sl, cut2, drops.length, 1);
                        pileMelt(dt);
                    }
                    drawSplash(dt);
                    drawPile(dt);
                    ctx.globalAlpha = 1;
                }

                function start() {
                    if (started || !drops.length || document.hidden) return;
                    started = true;
                    lastT = 0;
                    canvas.style.opacity = '1';
                    raf = requestAnimationFrame(frame);
                }

                function stop() {
                    started = false;
                    if (raf) { cancelAnimationFrame(raf); raf = 0; }
                    ctx.clearRect(0, 0, W, H);
                    canvas.style.opacity = '0';
                    // 画布已经擦干净，池子里的水花也必须归零，否则下次起画会凭空溅一片
                    for (var i = 0; i < SPL_MAX; i++) spl[i].life = 0;
                    splCount = 0;
                }

                /* 现画一条闪电：主干 + 两处短分叉。
                   形状绝不能固定 —— 每 4~11 秒重放同一道折线，看两遍就假了 */
                function buildBoltPath() {
                    var H = 400, segs = 11, x = rnd(80, 120);
                    var pts = [[x, 0]], main = 'M' + x.toFixed(1) + ' 0';
                    for (var i = 1; i <= segs; i++) {
                        // 越往下偏折越小：落地前那道弧会收紧
                        var amp = i <= 3 ? 24 : i <= 7 ? 16 : 8;
                        x += rnd(-amp, amp);
                        x = Math.max(22, Math.min(178, x));
                        main += ' L' + x.toFixed(1) + ' ' + (H / segs * i).toFixed(1);
                        pts.push([x, H / segs * i]);
                    }
                    var fork = '';
                    [3, 6].forEach(function (idx) {
                        var p = pts[idx], fx = p[0], fy = p[1];
                        var dir = Math.random() < 0.5 ? -1 : 1;
                        var fd = 'M' + fx.toFixed(1) + ' ' + fy.toFixed(1);
                        for (var k = 1; k <= 3; k++) {
                            fx += dir * rnd(9, 22);
                            fy += rnd(14, 28);
                            fd += ' L' + fx.toFixed(1) + ' ' + fy.toFixed(1);
                        }
                        fork += fd + ' ';
                    });
                    return { main: main, fork: fork };
                }

                /* 闪电：不均匀爆白 + 一道现画的折线雷。落点随机，
                   两次闪之间隔 4~11s —— 太规律会像动画循环 */
                function fireBolt() {
                    var leftPct = rnd(8, 78);
                    if (flashEl) {
                        flashEl.style.setProperty('--flash-x', (leftPct + 6).toFixed(1) + '%');
                        flashEl.classList.remove('on');
                        void flashEl.offsetWidth;          // 强制回流，动画才能重放
                        flashEl.classList.add('on');
                    }
                    if (boltEl && boltCoreEl) {
                        var d = buildBoltPath(), h = Math.round(rnd(220, 340));
                        boltCoreEl.setAttribute('d', d.main);
                        boltHaloEl.setAttribute('d', d.main);
                        boltForkEl.setAttribute('d', d.fork);
                        boltEl.style.setProperty('--bolt-top', rnd(-6, 1).toFixed(1) + '%');
                        boltEl.style.setProperty('--bolt-left', leftPct.toFixed(1) + '%');
                        boltEl.style.setProperty('--bolt-h', h + 'px');
                        boltEl.style.setProperty('--bolt-w', Math.round(h * 0.5) + 'px');
                        boltEl.classList.remove('on');
                        void boltEl.offsetWidth;
                        boltEl.classList.add('on');
                    }
                }

                /* ---- §47 卡片玻璃上的水珠 ----
                   雨丝是「窗外在下雨」，这一层是「内侧玻璃被雨打湿了」。
                   只有雨丝，玻璃是干的；只有水珠，又看不出外面在下。
                   
                   一颗水珠的一生：静置 → 重力拉它慢慢下滑 → 偶尔被一点灰粘住顿一下 →
                   滑到卡底淡出 → 换个位置重新凝结。走过的地方留一道水痕，
                   由两段线叠出来（外侧是折射掉的暗边，内侧是反射天光的亮芯）。
                   全程只重绘 canvas 的位图，不动任何 DOM，也不新建 filter pass ——
                   卡片本体带 backdrop-filter，再挂 filter 会互相踩（§45 就是这么闪的）。 */
                var glassRain = (function () {
                    var SEL = '.profile-row,.weather-widget,.calendar-widget,.apps-scroll-wrapper';
                    /* 弹层：天气详情 + 月历。只在真的打开时才布珠 */
                    var SHEET = '.weather-sheet-panel,.month-calendar-panel';
                    var regions = [], built = false;
                    var cv = null, ctx = null, W = 0, H = 0, dpr = 0;
                    var raf2 = 0, lastT2 = 0, acc = 0, running = false;
                    var on = false, inten = 1;
                    var probe = document.createElement('canvas');
                    var canDraw = !!(probe.getContext && probe.getContext('2d'));
                    /* 低端机不给 60fps 也不砍掉：水珠是这轮的主角，砍掉等于白做。
                       改成珠数打六折 + 24fps，重绘量掉到四成。
                       §57 22 → 19：这块画布每帧都要把整张位图重传给合成器，
                       帧率直接就是带宽；珠子是"凝结"的，19fps 看不出顿。 */
                    var fps = isLowEnd ? 18 : 19;

                    function r2(a, b) { return a + Math.random() * (b - a); }

                    /* ==========================================================
                       §53 一块画布，而不是一张卡一块
                       ----------------------------------------------------------
                       原来四张卡、两个弹层面板各插一块 canvas。它们都是卡的子元素，
                       而四张卡本体都挂着 backdrop-filter —— canvas 每画一帧，等于给
                       这张卡的离屏滤镜层喂了新内容，合成器就得把整块卡连同背景高斯
                       重算一遍。珠子才几十颗，真正烧掉的是这四遍全卡模糊。
                       实测（430×932 @2.6x，雨天稳态）：卡片内画布 37fps；同一批珠子
                       搬到一块整屏覆盖层之后 57fps，肉眼一模一样。
                       物理上也更对：水珠在玻璃外表面，本来就该按屏幕坐标画，
                       不该跟着某张卡的圆角和 overflow 走。
                       ========================================================== */
                    function ensureCanvas() {
                        if (cv) return true;
                        cv = document.createElement('canvas');
                        cv.className = 'glass-rain-layer';
                        cv.setAttribute('aria-hidden', 'true');
                        document.body.appendChild(cv);
                        ctx = cv.getContext('2d');
                        return !!ctx;
                    }

                    function sizeCanvas() {
                        var w = Math.max(1, window.innerWidth || 360);
                        var h = Math.max(1, window.innerHeight || 640);
                        /* §55 1.5 → 1.2：这层每帧都要把整块画布重新上传给合成器
                           （645×1398 时约 3.6MB × 26 次/秒），面积就是成本本身。
                           珠子直径 1~4px，1.2 倍下仍有 1.2~4.8 设备像素，
                           高光的形状变化看不出来。同会话 A/B：整层隐藏 +35%。
                           §57 再降到 1.0 —— 这是"覆盖范围"里最不伤观感的那一刀：
                           珠子本来就 1~4px，缩的不是画到哪，而是每颗珠子的采样点；
                           面积掉 31%，同一块玻璃上的珠子一颗不少、位置也不动。 */
                        var d = Math.min(1.0, window.devicePixelRatio || 1);
                        if (cv.width && w === W && h === H && d === dpr) return;
                        W = w; H = h; dpr = d;
                        cv.width = Math.round(w * d);
                        cv.height = Math.round(h * d);
                        ctx.setTransform(d, 0, 0, d, 0, 0);
                        ctx.lineCap = 'round';
                    }

                    function makeRegion(el, isSheet) {
                        return {
                            el: el, sheet: !!isSheet, open: false, live: false,
                            host: isSheet ? el.closest('.weather-sheet-overlay,.month-calendar-overlay,.city-picker-overlay') : null,
                            x: 0, y: 0, w: 0, h: 0, radius: 0, drops: []
                        };
                    }

                    /* 弹层面板的尺寸会变：打开那一刻内容往往还没铺满（日历的天数、
                       节假日的区间、7 天列表都是随后渲染进去的），画布要是按那一瞬间
                       量到的尺寸布珠，珠子就只铺在顶上一条里。
                       用 ResizeObserver 盯住面板本身，长高了就重量一次 */
                    var ro = null;
                    function watchSheet(g) {
                        if (!window.ResizeObserver) return;
                        if (!ro) {
                            ro = new ResizeObserver(function (entries) {
                                for (var i = 0; i < entries.length; i++) {
                                    var el = entries[i].target, j, gg;
                                    for (j = 0; j < regions.length; j++) {
                                        gg = regions[j];
                                        if (gg.sheet && gg.open && gg.el === el) measure(gg);
                                    }
                                }
                            });
                        }
                        try { ro.observe(g.el); } catch (e) { }
                    }

                    function ensure() {
                        if (built) return;
                        built = true;
                        if (!canDraw || !ensureCanvas()) return;
                        sizeCanvas();
                        var cards = document.querySelectorAll(SEL), i, g, ss;
                        for (i = 0; i < cards.length; i++) {
                            if (cards[i].getBoundingClientRect().width < 24) continue;
                            regions.push(makeRegion(cards[i], false));
                        }
                        ss = document.querySelectorAll(SHEET);
                        for (i = 0; i < ss.length; i++) {
                            g = makeRegion(ss[i], true);
                            regions.push(g);
                            watchSheet(g);
                        }
                    }

                    /* 只在区域尺寸真的变了才重新布珠：布局抖动不该把水痕抹掉 */
                    function measure(g) {
                        var b = g.el.getBoundingClientRect();
                        if (!(b.width > 24) || !(b.height > 24)) { g.live = false; return false; }
                        var changed = (g.w !== b.width || g.h !== b.height);
                        g.x = b.left; g.y = b.top;
                        g.w = b.width; g.h = b.height; g.live = true;
                        if (!g.radius) {
                            var cs = null;
                            try { cs = window.getComputedStyle(g.el); } catch (eCs) { }
                            g.radius = cs ? (parseFloat(cs.borderTopLeftRadius) || 0) : 0;
                            if (!(g.radius < 400)) g.radius = 0;      /* 百分比半径解析成 px 也可能是 0 */
                        }
                        if (changed || !g.drops.length) seed(g);
                        return true;
                    }

                    /* 弹层开关同步：开了才布珠、才参与每帧；关掉就地清空，
                       下次打开按当时的雨量重新布一次珠（不然会留着上一次的水痕）。

                       §53 这里必须连续重量 0.9 秒：面板是 translateY(100%) → 0 滑上来的，
                       打开那一瞬间量到的是"还在屏幕下面"的位置（实测 y=932，视口底），
                       珠子就全画到屏幕外去了。旧的实现把 canvas 放在面板里，
                       它跟着 transform 一起滑，天然不会错位；改成整屏画布之后，
                       位置得自己跟 —— 滑入期间每帧重量一次，落定后交给 ResizeObserver。 */
                    function syncSheets() {
                        for (var i = 0; i < regions.length; i++) {
                            var g = regions[i];
                            if (!g.sheet) continue;
                            var open = !!(g.host && g.host.classList.contains('show'));
                            if (open) {
                                if (!g.open) {
                                    g.open = true;
                                    g.w = 0; g.h = 0;          /* 强制重新布珠 */
                                    g.settleUntil = performance.now() + 900;
                                }
                                /* 只有"刚打开"或面板还在滑的时候才重量；
                                   之后每帧不再碰布局，交给 ResizeObserver */
                                if (!g.live || performance.now() < g.settleUntil) measure(g);
                            } else if (g.open) {
                                g.open = false;
                                g.live = false;
                                g.drops.length = 0;
                            }
                        }
                    }

                    function newDrop(g, first) {
                        /* 参考图里真正值得抄的是"大小差很多、绝大多数不动"：
                           凝结的小珠只有 1~4px，靠数量铺满玻璃；能滑的永远是少数大珠。
                           所以六成珠固定不动（hold=Infinity），四成会在 2~8 秒后被重力拉走。
                           半径用 pow(随机, 2) 压一把：小的多、大的少，才有疏密。 */
                        var still = Math.random() < 0.6;
                        var r = still
                            ? 0.75 + 1.55 * Math.pow(Math.random(), 1.6)
                            : 1.30 + 2.30 * Math.pow(Math.random(), 1.2);
                        return {
                            x: r2(g.w * 0.03, g.w * 0.97),
                            y: first ? r2(-6, g.h * 0.9) : -r2(2, g.h * 0.12),
                            r: r * (g.h < 96 ? 0.9 : 1),
                            vy: 0,
                            hold: still ? Infinity : r2(1.5, 7.5),
                            still: still,
                            /* 首帧让一部分珠子"已经滑过一段"，一出现就有水痕，不是一块干净玻璃 */
                            y0: first ? r2(-g.h * 0.2, g.h * 0.5) : 0,
                            moving: false,
                            a: first ? 1 : 0
                        };
                    }

                    function seed(g) {
                        /* 密度按「每 700px² 一颗」算：参考图里玻璃上是密密麻麻的小凝珠，
                           /1400 出来一张卡才二十来颗，看着像故意点上去的。
                           上限一起抬到 64，底部那张大图标卡才有"起雾"的质感 */
                        var n = Math.round(g.w * g.h / 700 * (0.55 + 0.45 * inten) * (isLowEnd ? 0.62 : 1));
                        /* 弹层玻璃比卡片大三四倍，64 颗铺上去稀得像随手点的；
                           大面积的玻璃（含底部图标卡）放到 108 颗，才有"起雾"的密度 */
                        n = Math.max(10, Math.min(g.w * g.h > 60000 ? 108 : 64, n));
                        g.drops.length = 0;

                        /* 结露是"成簇"的，不是均匀撒一层：玻璃表面有疏水点，水汽先在
                           那几个位置凝起来。纯随机撒会让画面很"平均"，一眼假；
                           这里先取 2~4 个簇心，七成珠子围着簇心走，其余散落在全卡 */
                        var cl = [], c;
                        var cn = Math.max(2, Math.min(6, Math.round(Math.sqrt(g.w * g.h) / 62) + (Math.random() < 0.5 ? 0 : 1)));
                        for (c = 0; c < cn; c++) {
                            cl.push({
                                x: r2(g.w * 0.06, g.w * 0.94),
                                y: r2(g.h * 0.08, g.h * 0.92),
                                s: r2(g.w * 0.10, g.w * 0.26)
                            });
                        }
                        for (var i = 0; i < n; i++) {
                            var d = newDrop(g, true);
                            /* 三个均匀随机相加 ≈ 钟形分布，中心密、边缘散 */
                            if (Math.random() < 0.72) {
                                var k = cl[(Math.random() * cl.length) | 0];
                                d.x = k.x + (Math.random() + Math.random() + Math.random() - 1.5) * k.s;
                                d.y = k.y + (Math.random() + Math.random() + Math.random() - 1.5) * k.s * 0.75;
                                d.x = d.x < 2 ? 2 : (d.x > g.w - 2 ? g.w - 2 : d.x);
                                d.y = d.y < -4 ? -4 : (d.y > g.h - 4 ? g.h - 4 : d.y);
                            }
                            g.drops.push(d);
                        }
                    }

                    function step(g, dt) {
                        var i, d, maxV, tail = g.h * 0.45;
                        for (i = 0; i < g.drops.length; i++) {
                            d = g.drops[i];
                            if (d.a < 1) d.a = Math.min(1, d.a + dt * 2.4);
                            if (d.hold > 0) { d.hold -= dt; continue; }
                            d.moving = true;
                            /* 珠子越大越重、滑得越快；雨越大整体越快 */
                            maxV = (22 + d.r * 22) * (0.55 + inten * 0.75);
                            d.vy = Math.min(maxV, d.vy + dt * 52);
                            d.y += d.vy * dt;
                            /* 玻璃不是绝对光滑：偶尔被一点灰粘住，顿一下再继续 */
                            if (Math.random() < dt * 0.7) { d.vy = 0; d.hold = r2(0.3, 1.5); }
                            /* 极轻的横向游走，纯直线一眼就是动画 */
                            d.x += Math.sin(d.y * 0.05 + d.r * 9) * dt * 2.4;
                            if (d.x < 2) d.x = 2; else if (d.x > g.w - 2) d.x = g.w - 2;
                            if (d.y - d.y0 > tail) d.y0 = d.y - tail;
                            if (d.y > g.h - 1.5) {
                                d.a -= dt * 1.8;
                                if (d.a <= 0) {
                                    var nd = newDrop(g, false);
                                    nd.a = 0;
                                    g.drops[i] = nd;
                                }
                            }
                        }
                    }

                    function drawDrop(ctx, d, dark) {
                        var x = d.x, y = d.y, r = d.r;
                        var f = function (v) { return (v * d.a).toFixed(3); };

                        /* 半径不到 1.3px 的凝结珠画不出高光和厚边（两条线会糊成一个球），
                           就老老实实画一个柔点 + 一点芯亮 —— 参考图里那些小米粒就是这样 */
                        if (r < 1.3) {
                            ctx.beginPath();
                            ctx.arc(x, y, r, 0, 6.2832);
                            ctx.fillStyle = dark ? 'rgba(212,228,252,' + f(0.48) + ')'
                                                 : 'rgba(72,98,136,' + f(0.72) + ')';
                            ctx.fill();
                            ctx.beginPath();
                            ctx.arc(x - r * 0.26, y - r * 0.28, Math.max(0.28, r * 0.46), 0, 6.2832);
                            ctx.fillStyle = 'rgba(255,255,255,' + f(0.70) + ')';
                            ctx.fill();
                            return;
                        }
                        /* 下滑时纵向拉长成泪滴：静止是圆，越快越瘦长。
                           一条正圆珠子以匀速下滑，怎么调色都像"珍珠项链"——
                           形状变化才是水珠最像水的地方。 */
                        var sp = Math.min(1, Math.abs(d.vy) / 70);
                        var rx = r * (1 - 0.16 * sp), ry = r * (1 + 0.42 * sp);

                        /* ① 珠体：内部要透。填成实心白，在深色卡上就是一颗珍珠 */
                        var gr = ctx.createRadialGradient(x - rx * 0.28, y - ry * 0.32, rx * 0.05, x, y, rx);
                        if (dark) {
                            gr.addColorStop(0, 'rgba(255,255,255,' + f(0.11) + ')');
                            gr.addColorStop(0.68, 'rgba(224,238,255,' + f(0.03) + ')');
                            gr.addColorStop(1, 'rgba(255,255,255,' + f(0.16) + ')');
                        } else {
                            /* §48 收尾 浅色卡：白心在浅色玻璃上等于没画。
                               反过来做 —— 外缘压暗（水膜的厚边把后面的光吃掉），
                               中心只留一点透亮，靠"亮环 + 暗边"这对反差立起来 */
                            gr.addColorStop(0, 'rgba(255,255,255,' + f(0.58) + ')');
                            gr.addColorStop(0.46, 'rgba(150,176,210,' + f(0.26) + ')');
                            gr.addColorStop(1, 'rgba(70,96,134,' + f(0.54) + ')');
                        }
                        ctx.beginPath();
                        ctx.ellipse(x, y, rx, ry, 0, 0, 6.2832);
                        ctx.fillStyle = gr;
                        ctx.fill();

                        /* ② 边缘亮环：全反射的那一圈，是"水滴"唯一的硬证据 */
                        ctx.beginPath();
                        ctx.ellipse(x, y, Math.max(0.7, rx - 0.55), Math.max(0.7, ry - 0.55), 0, 0, 6.2832);
                        ctx.strokeStyle = dark ? 'rgba(255,255,255,' + f(0.42) + ')'
                                               : 'rgba(255,255,255,' + f(0.95) + ')';
                        ctx.lineWidth = Math.max(0.7, r * 0.24);
                        ctx.stroke();

                        /* ③ 右下暗弧：珠子的厚边。浅色卡上全靠它把水珠"压"出来 */
                        if (r > 1.8) {
                            ctx.beginPath();
                            ctx.ellipse(x, y + ry * 0.12, rx * 0.78, ry * 0.78, 0, 0.5, 2.64);
                            ctx.strokeStyle = dark ? 'rgba(0,0,0,' + f(0.26) + ')'
                                                   : 'rgba(74,100,138,' + f(0.42) + ')';
                            ctx.lineWidth = Math.max(0.5, r * 0.32);
                            ctx.stroke();
                        }

                        /* ④ 高光点：固定在左上 11 点，偏移会像眼睛乱转 */
                        ctx.beginPath();
                        ctx.ellipse(x - rx * 0.32, y - ry * 0.36,
                            Math.max(0.4, rx * 0.28), Math.max(0.4, ry * 0.26), 0, 0, 6.2832);
                        ctx.fillStyle = 'rgba(255,255,255,' + f(0.95) + ')';
                        ctx.fill();
                    }

                    /* 圆角矩形裁剪：珠子只在玻璃的范围里，不会从卡片圆角外那几像素漏出去 */
                    function clipRound(x, y, w, h, r) {
                        r = Math.min(r || 0, w / 2, h / 2);
                        ctx.beginPath();
                        if (r > 0.5) {
                            ctx.moveTo(x + r, y);
                            ctx.lineTo(x + w - r, y);
                            ctx.quadraticCurveTo(x + w, y, x + w, y + r);
                            ctx.lineTo(x + w, y + h - r);
                            ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
                            ctx.lineTo(x + r, y + h);
                            ctx.quadraticCurveTo(x, y + h, x, y + h - r);
                            ctx.lineTo(x, y + r);
                            ctx.quadraticCurveTo(x, y, x + r, y);
                        } else {
                            ctx.rect(x, y, w, h);
                        }
                        ctx.closePath();
                    }

                    function draw(g) {
                        if (!ctx || !g.w || !g.h || !g.live) return;
                        var i, d, len, wide, core, dark = isDark();

                        ctx.save();
                        clipRound(g.x, g.y, g.w, g.h, g.radius);
                        ctx.clip();
                        ctx.translate(g.x, g.y);

                        /* 先铺水痕，珠子压在上面 —— 水痕是"走过的路"，必须在珠子之后被遮住头。
                           关键：水痕必须沿长度渐隐。用一条等 alpha 的粗线画出来，
                           在浅色卡上就是一根灰色棍子，一眼假。 */
                        for (i = 0; i < g.drops.length; i++) {
                            d = g.drops[i];
                            len = d.y - d.y0;
                            if (len < 2 || d.a <= 0.02) continue;
                            wide = Math.max(1.3, d.r * 1.2);
                            var ya = Math.max(0, d.y0), yb = d.y;
                            var g1 = ctx.createLinearGradient(0, ya, 0, yb);
                            g1.addColorStop(0, dark ? 'rgba(214,232,255,0)' : 'rgba(116,138,170,0)');
                            g1.addColorStop(0.55, dark ? 'rgba(214,232,255,.05)' : 'rgba(116,138,170,.045)');
                            g1.addColorStop(1, dark ? 'rgba(214,232,255,.11)' : 'rgba(116,138,170,.10)');
                            ctx.strokeStyle = g1;
                            ctx.lineWidth = wide;
                            ctx.beginPath();
                            ctx.moveTo(d.x, ya);
                            ctx.lineTo(d.x, yb);
                            ctx.stroke();
                            /* 亮芯只画最后一段：整条都亮就变成一根白线，反而假 */
                            core = Math.min(len, Math.max(12, wide * 9));
                            var g2 = ctx.createLinearGradient(0, yb - core, 0, yb);
                            g2.addColorStop(0, 'rgba(255,255,255,0)');
                            g2.addColorStop(1, dark ? 'rgba(255,255,255,.13)' : 'rgba(255,255,255,.34)');
                            ctx.strokeStyle = g2;
                            ctx.lineWidth = Math.max(0.5, wide * 0.28);
                            ctx.beginPath();
                            ctx.moveTo(d.x, yb - core);
                            ctx.lineTo(d.x, yb);
                            ctx.stroke();
                        }

                        for (i = 0; i < g.drops.length; i++) {
                            d = g.drops[i];
                            if (d.a > 0.02) drawDrop(ctx, d, dark);
                        }

                        ctx.restore();
                    }

                    function frame(t) {
                        raf2 = requestAnimationFrame(frame);
                        if (!running) return;
                        syncSheets();
                        if (!lastT2) lastT2 = t;
                        var dt = (t - lastT2) / 1000;
                        lastT2 = t;
                        if (!(dt > 0)) return;
                        if (dt > 0.1) dt = 0.1;
                        acc += dt;
                        /* 帧率封顶：这块画布的成本全在填充率上，30fps 和 60fps
                           的观感差别只有"珠子滑得更顺"，代价却是一倍。
                           §57 空闲时再压到 8fps —— 珠子停在玻璃上不动也不奇怪 */
                        var effFps = document.documentElement.classList.contains('fx-idle')
                            ? 8 : fps;
                        if (acc < 1 / effFps) return;
                        var s = Math.min(acc, 0.08);
                        acc = 0;
                        ctx.clearRect(0, 0, W, H);
                        for (var i = 0; i < regions.length; i++) {
                            var g = regions[i];
                            if (!g.live) continue;
                            step(g, s);
                            draw(g);
                        }
                    }

                    function start() {
                        ensure();
                        if (!ctx) return;
                        var any = false, i;
                        /* 弹层不在这里量尺寸：它关着的时候量出来是"看不见的整块"，
                           白布一次珠。交给 syncSheets 按开关状态来 */
                        for (i = 0; i < regions.length; i++) {
                            if (!regions[i].sheet && measure(regions[i])) any = true;
                        }
                        if (!any || running) return;
                        running = true; lastT2 = 0; acc = 0;
                        cv.classList.add('on');
                        raf2 = requestAnimationFrame(frame);
                    }

                    function stop() {
                        running = false;
                        if (raf2) { cancelAnimationFrame(raf2); raf2 = 0; }
                        if (ctx) ctx.clearRect(0, 0, W, H);
                        if (cv) cv.classList.remove('on');
                    }

                    function set(isRain, level) {
                        if (!canDraw) return;
                        var changed = Math.abs(level - inten) > 0.22;
                        if (isRain === on && !changed) return;
                        on = isRain; inten = level;
                        if (isRain) {
                            ensure();
                            if (!ctx) return;
                            sizeCanvas();
                            for (var i = 0; i < regions.length; i++) {
                                var g = regions[i];
                                if (g.sheet) continue;        /* 由 syncSheets 接管 */
                                measure(g);
                                /* 雨量跨档才重新布珠：每次都重建会让画面一跳 */
                                if (changed && g.live) seed(g);
                            }
                            start();
                        } else {
                            stop();
                        }
                    }

                    function pause() { if (running) stop(); }
                    function resume() { if (on) start(); }

                    var rzt = 0;
                    window.addEventListener('resize', function () {
                        if (!on) return;
                        clearTimeout(rzt);
                        rzt = setTimeout(function () {
                            if (!ensureCanvas()) return;
                            sizeCanvas();
                            for (var i = 0; i < regions.length; i++) {
                                if (!regions[i].sheet) measure(regions[i]);
                                else if (regions[i].open) measure(regions[i]);
                            }
                        }, 200);
                    });

                    return { set: set, pause: pause, resume: resume, sync: syncSheets };
                })();

                function scheduleBolts(on) {
                    if (boltTimer) { clearTimeout(boltTimer); boltTimer = 0; }
                    if (!on) return;                                     // 雷闪是光效不是粒子，省电不该省它
                    var loop = function () {
                        boltTimer = setTimeout(function () {
                            if (document.hidden) { loop(); return; }
                            fireBolt();
                            // 三分之一的雷是"连闪两下"，单闪太干净
                            if (Math.random() < 0.35) setTimeout(fireBolt, 280);
                            loop();
                        }, rnd(4000, 11000));
                    };
                    loop();
                }

                /* §53 关闭态图层：opacity 归零后延时藏起来。
                   元素上记两个标记：__fxT 是待执行的定时器，__fxOff 是已经藏起来。
                   淡出期间（2.8s）不能藏，否则图层会"啪"一下消失。 */
                var FX_OFF_MS = 2800;
                function setOp(el, v) {
                    if (!el) return;
                    el.style.opacity = (typeof v === 'number') ? v.toFixed(3) : v;
                    if (v > 0.004) {
                        if (el.__fxT) { clearTimeout(el.__fxT); el.__fxT = 0; }
                        if (el.__fxOff) { el.__fxOff = 0; el.classList.remove('fx-off'); }
                        return;
                    }
                    if (el.__fxOff || el.__fxT) return;
                    el.__fxT = setTimeout(function () {
                        el.__fxT = 0;
                        el.__fxOff = 1;
                        el.classList.add('fx-off');
                    }, FX_OFF_MS);
                }

                function apply(o) {
                    if (!o) return;
                    lastInput = o;

                    var code = Number(o.code) || 0;
                    var isDay = o.isDay !== 0;
                    var precip = Number(o.precip); if (!(precip >= 0)) precip = 0;
                    var wind = Number(o.wind); if (!(wind >= 0)) wind = 0;
                    var vis = Number(o.vis); if (!(vis > 0)) vis = 30000;
                    var cloud = Number(o.cloud);
                    var pm = Number(o.pm25);
                    var isStorm = code >= 95;
                    var isSnowCode = (code >= 71 && code <= 77) || code === 85 || code === 86;
                    var isRainCode = (code >= 51 && code <= 67) || (code >= 80 && code <= 82) || isStorm;

                    // 天气码明明在下雨、但上一小时降水量是 0（刚开始下 / 落在整点空档），
                    // 按码补一个典型雨量，否则「雷雨」看起来一滴雨都没有
                    if (isRainCode && precip < 0.05) {
                        if (isStorm) precip = 5.2;
                        else if (code === 65 || code === 82) precip = 7;
                        else if (code === 63 || code === 81) precip = 3;
                        else if (code === 61 || code === 80) precip = 1.2;
                        else if (code === 55) precip = 1;
                        else if (code === 53) precip = 0.45;
                        else precip = 0.25;
                    }

                    var lv = 0;
                    if (isRainCode) lv = precip >= 8 ? 4 : precip >= 2.5 ? 3 : precip >= 0.6 ? 2 : 1;
                    if (isSnowCode) lv = (code === 75 || code === 86) ? 4 : (code === 73) ? 3 : 2;

                    kind = isRainCode ? 'rain' : (isSnowCode ? 'snow' : 'none');
                    level = lv;
                    // 风把雨吹斜：0.12 起，40km/h 到 0.34 封顶（再斜就不像雨了）
                    slant = 0.12 + Math.min(40, wind) * 0.0055;

                    build(false);
                    if (kind !== 'none') start(); else stop();
                    // 不下了就把积雪清掉：雪线要跟着天气一起走，不能停在画面上
                    if (kind !== 'snow') pileClear();

                    // ---- 日光：只给晴 / 少云，云量和紫外线再各退一档 ----
                    var sun = 0;
                    if (isDay && kind === 'none' && code <= 2) {
                        sun = code === 0 ? 1 : (code === 1 ? 0.6 : 0.24);
                    }
                    if (sun && cloud >= 0) sun *= Math.max(0.2, 1 - cloud / 125);
                    var uv = Number(o.uv);
                    if (sun && uv > 0) sun *= Math.min(1, 0.58 + uv / 9);
                    var pct = Number(o.sunPct);
                    if (!(pct >= 0 && pct <= 1)) pct = 0.62;
                    backEl.style.setProperty('--sun-pct', pct.toFixed(3));
                    if (frontEl) frontEl.style.setProperty('--sun-pct', pct.toFixed(3));
                    // 射线在前景，0.5 是"看得见但不压字"的折中；光晕在后面可以给足
                    setOp(sunEl, sun);
                    setOp(glowEl, sun * 0.96);
                    // 斜射日光：整片暖光带，比单纯的光斑更像"太阳真的照进来"
                    /* §48 收尾 有了蓝天，这层暖光就得让路：它是 screen 混合 + 顶部一整片
                       近白的暖色，压 0.92 会把刚铺上的蓝整片洗成淡紫白 ——
                       "蓝天白云"和"阳光暖罩"抢的是同一块地方，蓝天优先 */
                    setOp(sunWashEl, sun * 0.52);
                    // 蓝天白云：和阳光同源，只有真的「晴」才露脸（夜里 sun=0，自动不出现）
                    setOp(skyEl, sun * 0.94);

                    // ---- 灰纱：阴天/雨天整体压暗，雷雨最暗 ----
                    var veil = 0;
                    if (kind === 'rain') veil = 0.14 + Math.min(0.16, precip * 0.012);
                    else if (kind === 'snow') veil = 0.16;
                    else if (code === 3) veil = 0.13;
                    else if (code === 2) veil = 0.06;
                    else if (code === 1) veil = 0.025;
                    if (isStorm) veil = Math.min(0.34, veil + 0.08);
                    setOp(cloudEl, veil);

                    // ---- 湿地：屏底那层反光，让"雨落在有地面的地方"成立 ----
                    var wet = 0;
                    if (kind === 'rain') {
                        wet = 0.42 + Math.min(0.46, precip * 0.045);
                        if (isStorm) wet += 0.08;
                        if (wet > 0.95) wet = 0.95;
                    }
                    setOp(wetEl, wet);

                    // ---- 雾：天气码直给，或能见度跌破 5km 顶上来 ----
                    var fog = 0;
                    if (code === 45) fog = 0.6;
                    else if (code === 48) fog = 0.78;
                    if (vis < 5000) {
                        var v = vis < 300 ? 0.98 : vis < 800 ? 0.86 : vis < 1500 ? 0.68 : vis < 2500 ? 0.48 : 0.28;
                        if (kind === 'rain') v *= 0.55;     // 雨天的低能见度是雨幕，不是雾
                        if (v > fog) fog = v;
                    }
                    setOp(fogEl, fog);
                    // 整页雾罩 + 卡片上那层浓雾：一前一后，玻璃卡才会被雾"糊住"
                    setOp(fogMaskEl, fog * 0.9);
                    setOp(fogFrontEl, fog * 0.62);

                    // ---- 霾：PM2.5 六档，大雨会洗掉大半 ----
                    var haze = 0;
                    if (pm >= 0) {
                        haze = pm < 15 ? 0 : pm < 35 ? 0.16 : pm < 75 ? 0.30 :
                               pm < 115 ? 0.42 : pm < 150 ? 0.55 : 0.68;
                    }
                    if (haze && lv >= 3) haze *= 0.45;
                    if (haze && fog > 0.5) haze *= 0.7;
                    /* 浅色底上灰纱的「可见度」比深色高一大截：深色下 0.30 只在暗底上
                       压出一点尘感，浅色下同样的 0.30 已经能看出整屏发闷。
                       这里按主题再削一档，深色保持原浓度。
                       （色相已在 :root 的 --fx-haze* 里去黄，这里只管厚度） */
                    if (haze && !document.documentElement.classList.contains('dark-mode')) haze *= 0.6;
                    setOp(hazeEl, haze);
                    setOp(smogEl, haze);

                    backEl.setAttribute('data-fx', kind + (lv || ''));
                    scheduleBolts(isStorm);

                    /* ---- §47 玻璃水珠 + 顶部乌云 ----
                       和雨丝同一个开关：雨停即撤，不留一扇挂着水珠的干窗。
                       云量按降水量走，小雨是一层薄灰，雷雨压到接近 1 */
                    var raining = (kind === 'rain');
                    try { glassRain.set(raining, raining ? Math.min(1, 0.42 + precip * 0.1) : 0); } catch (eGr) { }
                    setOp(stormEl, raining ? (0.86 + Math.min(0.14, precip * 0.02)) : 0);
                }

                // AQI 是并行拉的，比天气晚到：拿到 PM2.5 后只重算霾那层
                function refresh() {
                    if (!lastInput) return;
                    var a = window.__aqi;
                    if (a && a.pm25 !== null && a.pm25 !== undefined) lastInput.pm25 = a.pm25;
                    apply(lastInput);
                }

                document.addEventListener('visibilitychange', function () {
                    if (document.hidden) pauseFx(); else resumeFx();
                });

                var rzT = 0;
                window.addEventListener('resize', function () {
                    clearTimeout(rzT);
                    rzT = setTimeout(resize, 180);
                });
                window.addEventListener('orientationchange', function () {
                    setTimeout(resize, 320);
                });

                /* 被全屏浮层盖住时彻底停：雨丝每帧重画 = 浮层那层 9px 全屏模糊
                   每帧都要跟着重算，这是"下雨时打开日历特别烫"的根因 */
                function pauseFx() {
                    stop();
                    if (glassRain && glassRain.pause) glassRain.pause();
                    if (boltTimer) { clearTimeout(boltTimer); boltTimer = 0; }
                }
                function resumeFx() {
                    if (document.hidden) return;
                    if (kind !== 'none') start();
                    if (glassRain && glassRain.resume) glassRain.resume();
                    if (lastInput) scheduleBolts(Number(lastInput.code) >= 95);
                }

                resize();
                /* 接口没回来 / 一直没数据时，图层停在 opacity:0，动画却还在跑。
                   等淡出窗口过去后统一收一遍；apply() 之后会自己接管 */
                setTimeout(function () {
                    var els = [sunEl, glowEl, sunWashEl, skyEl, cloudEl, wetEl,
                        fogEl, fogMaskEl, fogFrontEl, hazeEl, smogEl, stormEl];
                    for (var i = 0; i < els.length; i++) {
                        if (!els[i] || els[i].__fxOff || els[i].__fxT) continue;
                        if (!(parseFloat(els[i].style.opacity || '0') > 0.004)) setOp(els[i], 0);
                    }
                }, 3200);
                return { apply: apply, refresh: refresh, pause: pauseFx, resume: resumeFx };
            })();

            const slideFocus = "50,50 50,0 50,0 50,100 50,50 50,50 50,0 50,56 50,0 50,0 50,50 50,50 50,56 50,3 50,50 50,50 50,0 50,100 50,66 50,50 50,0 50,0 50,50 50,0 50,50 50,100 50,0 50,100 50,0 50,50 50,50 50,43 50,26 50,0 50,66 50,100 50,0 0,50 50,0 50,0 50,81 50,50 50,34 50,23 50,57 50,0 50,3 50,0 50,0 50,59 50,0 50,45 50,0 50,0 50,2 50,13 50,4 50,50 50,0 100,50 50,100 50,0 50,0 50,33 50,50 50,77 50,9 50,50 50,9 50,0 50,8 50,0 50,100 50,0 50,0 50,0 50,23 50,0 50,0 50,0 50,100 50,0 50,0 50,0 50,0 50,100 50,50 50,50 14,50 50,50 50,0 50,50 50,0 50,0 50,0 50,50 50,100 50,50 50,0 50,0 50,0 50,0 50,0 50,50 50,0 53,50 50,11 50,0 50,0 68,50 50,50 50,50 50,0 50,0 100,50 50,50 50,100 50,0 50,0 50,0 50,50 50,0 50,0 50,0 50,0 50,0 50,0 50,0 50,55 50,0 50,0 50,0 50,50 50,50 50,0 50,0 50,42 50,0 50,0 50,0 50,64 50,0 50,50 50,0 50,0 50,0 50,16 50,0 50,15".split(' ');

            const APP_CONFIG = {
                custom1: { scheme: "anywhere://open?sid=0444", name: "LX Music" },
                custom2: { scheme: "anywhere://open?sid=0575", name: "Connecat" },
                custom7: { scheme: "anywhere://open?sid=5395", name: "汽水音乐" },
                custom3: { scheme: "anywhere://open?sid=0451", name: "YouTube" },
                custom4: { scheme: "anywhere://open?sid=3789", name: "Netflix" },
                custom5: { scheme: "anywhere://open?sid=7535", name: "高德地图" },
                custom6: { scheme: "anywhere://open?sid=5181", name: "抖音" },
                custom8: { scheme: "anywhere://open?sid=9850", name: "酷狗音乐" }
            };

            const $ = (s, ctx = document) => ctx.querySelector(s);
            const $$ = (s, ctx = document) => [...ctx.querySelectorAll(s)];

            const toast = $("#toast");
            const viewer = $("#viewer");
            const viewerImg = $("#viewerImg");
            const viewerHint = $("#viewerHint");
            const viewerCounter = $("#viewerCounter");
            const viewerClose = $("#viewerClose");
            const mainVideo = $("#mainVideo");
            const videoBox = $("#videoBox");
            const videoPlayBtn = $("#videoPlayBtn");
            const videoPrevBtn = $("#videoPrevBtn");
            const videoNextBtn = $("#videoNextBtn");
            const videoMuteBtn = $("#videoMuteBtn");
            const videoControls = $("#videoControls");
            const curTime = $("#curTime");
            const totTime = $("#totTime");
            const avatarImg = $("#avatarImg");
            const avatarImgPrev = $("#avatarImgPrev");
            const avatarEl = $("#avatar");
            const photoInner = document.getElementById('photoInner');
            const islandText = $("#islandText");

            // 灵动岛：emoji 与文字分离，文字走彩色渐变
            function setIslandText(raw) {
                var text = String(raw);
                var m = text.match(/^([\u{1F000}-\u{1FAFF}\u{2190}-\u{2BFF}\u{FE0F}\u{200D}\s]+)([\s\S]*)$/u);
                if (m && m[2]) {
                    islandText.innerHTML = '<span class="island-emoji">' + m[1].trim() + '</span><span class="island-grad">' + m[2] + '</span>';
                } else {
                    islandText.innerHTML = '<span class="island-grad">' + text + '</span>';
                }
            }

            // 灵动岛：充电态。插上充电器的那一下弹出「快充中 XX% ⚡」，4.2s 后收回。
            // Battery API 只给 charging / level / chargingTime，拿不到实际功率，
            // 所以「快充中」是固定文案 —— 别在这儿猜瓦数。
            (function initIslandCharge() {
                var island = document.getElementById('dynamicIsland');
                var numEl = document.getElementById('icNum');
                if (!island || !numEl || !navigator.getBattery) return;
                var hideT = 0, wasCharging = null;

                function paint(level) {
                    var pct = Math.round((level || 0) * 100);
                    numEl.textContent = pct > 100 ? 100 : (pct < 0 ? 0 : pct);
                }
                function open() {
                    clearTimeout(hideT);
                    island.classList.add('charging');
                    hideT = setTimeout(function () {
                        island.classList.remove('charging');
                    }, 4200);
                }
                function close() {
                    clearTimeout(hideT);
                    island.classList.remove('charging');
                }

                navigator.getBattery().then(function (b) {
                    paint(b.level);
                    wasCharging = b.charging;      // 首屏若本来就在充电，不主动弹
                    b.addEventListener('chargingchange', function () {
                        paint(b.level);
                        if (b.charging && wasCharging === false) open();  // 只认「插上」这一下
                        else if (!b.charging) close();                    // 拔掉立刻收起
                        wasCharging = b.charging;
                    });
                    b.addEventListener('levelchange', function () { paint(b.level); });
                }).catch(function () {});
            })();

            // 标题行：「你好，我叫许红豆　永远相信美好的事情即将发生」，同一行不滚动。
            // 两句在同一个 span 里，字号必然一致，所以只能整体缩：
            // 从 14px 起每次 0.5px 往下试，一直试到 9.5px 为止。
            // 用 JS 量实际宽度而不是写死断点 —— 真机 MiSans 比桌面字体宽。
            function fitGreetLine() {
                var el = document.getElementById('greetLine');
                if (!el) return;
                var fs = 14, min = 9.5;
                // scrollWidth 有个坑：内容不溢出时它返回的就是 clientWidth 本身，
                // 拿它跟 clientWidth 比永远成立（上一版就是这样把所有尺寸缩到最小的）。
                // 用 Range 拿文本的真实宽度才准，留 3px 余量防真机差半像素 / 字体略宽
                var range = document.createRange();
                range.selectNodeContents(el);
                function textW() { return range.getBoundingClientRect().width; }
                el.style.fontSize = fs + 'px';
                while (textW() > el.clientWidth - 2 && fs > min) {
                    fs -= 0.5;
                    el.style.fontSize = fs + 'px';
                }
            }
            /* 【性能】resize 必须去抖 + 只在「宽度真的变了」时重算。
               fitGreetLine 内部是 while 循环，每次迭代都 getBoundingClientRect()
               并改一次 font-size —— 一次就是十几次强制同步布局。
               手机上地址栏收起/展开会连发 resize（高度变了、宽度没变），
               原来的直连写法等于每滑一下页面就量 10 遍字宽。 */
            var greetW = window.innerWidth, greetT = 0;
            function onResizeGreet() {
                if (window.innerWidth === greetW) return;   // 只是地址栏高度变化，宽度没变，跳过
                greetW = window.innerWidth;
                clearTimeout(greetT);
                greetT = setTimeout(fitGreetLine, 160);
            }
            window.addEventListener('resize', onResizeGreet, { passive: true });
            window.addEventListener('orientationchange', function () {
                greetW = -1;                                 // 强制下次重算
                clearTimeout(greetT);
                greetT = setTimeout(fitGreetLine, 260);
            });
            // 首帧时父级还在布局、字体也可能没就位，量出来的宽度不准，补三次重算
            window.addEventListener('load', fitGreetLine);
            if (document.fonts && document.fonts.ready) document.fonts.ready.then(fitGreetLine);
            setTimeout(fitGreetLine, 360);
            const expandBtn = $("#expandBtn");
            const statusThemeToggle = $("#statusThemeToggle");

            const videoPopup = $("#videoPopup");
            const popupVideo = $("#popupVideo");
            const popupPlayBtn = $("#popupPlayBtn");
            const popupPrevBtn = $("#popupPrevBtn");
            const popupNextBtn = $("#popupNextBtn");
            const popupMuteBtn = $("#popupMuteBtn");
            const popupCurTime = $("#popupCurTime");
            const popupTotTime = $("#popupTotTime");
            const popupClose = $("#popupClose");
            const popupControls = $("#popupControls");

            let toastTimer = null;
            let hideControlTimer = null;
            let popupHideTimer = null;
            const HIDE_DELAY = 2000;
            const POPUP_HIDE_DELAY = 2000;
            let currentVideoIndex = 0;
            let avatarIndex = 0;
            let slideIndex = 0;
            let viewerGallery = [];
            let viewerGalleryIndex = 0;
            let popupControlsVisible = false;
            let isJumping = false;
            let viewerAutoPlayTimer = null;
            let isViewerInteracting = false;

            let isPopupMode = false;
            let mainWasPlayingBeforePopup = false;

            let globalMuted = false;
            const GLOBAL_MUTE_KEY = 'global_muted';
            try {
                const saved = localStorage.getItem(GLOBAL_MUTE_KEY);
                if (saved !== null) globalMuted = saved === 'true';
            } catch (e) {}

            function updateAllMuteIcons() {
                if (mainVideo) {
                    if (globalMuted || mainVideo.muted || mainVideo.volume <= 0) {
                        videoMuteBtn.innerHTML = '<i class="fa-solid fa-volume-xmark"></i>';
                    } else if (mainVideo.volume < 0.5) {
                        videoMuteBtn.innerHTML = '<i class="fa-solid fa-volume-low"></i>';
                    } else {
                        videoMuteBtn.innerHTML = '<i class="fa-solid fa-volume-high"></i>';
                    }
                }
                if (popupVideo) {
                    if (globalMuted || popupVideo.muted || popupVideo.volume <= 0) {
                        popupMuteBtn.innerHTML = '<i class="fa-solid fa-volume-xmark"></i>';
                    } else if (popupVideo.volume < 0.5) {
                        popupMuteBtn.innerHTML = '<i class="fa-solid fa-volume-low"></i>';
                    } else {
                        popupMuteBtn.innerHTML = '<i class="fa-solid fa-volume-high"></i>';
                    }
                }
            }

            function applyGlobalMute() {
                mainVideo.muted = globalMuted;
                popupVideo.muted = globalMuted;
                if (!globalMuted) {
                    if (mainVideo.volume <= 0) mainVideo.volume = 1;
                    if (popupVideo.volume <= 0) popupVideo.volume = 1;
                }
                updateAllMuteIcons();
                try { localStorage.setItem(GLOBAL_MUTE_KEY, String(globalMuted)); } catch (e) {}
            }

            function playWithSound(videoEl) {
                if (!videoEl) return;
                videoEl.muted = globalMuted;
                if (!globalMuted && videoEl.volume <= 0) videoEl.volume = 1;
                var p = videoEl.play();
                if (p && typeof p.catch === 'function') {
                    p.catch(function () {
                        updateAllMuteIcons();
                        showToastMsg('点击播放按钮开始播放');
                    });
                }
                updateAllMuteIcons();
            }

            // ---- 堆叠图片（懒加载）----
            let stackImgs = [];

            function buildStack() {
                photoInner.innerHTML = '';
                stackImgs = [];
                slideImages.forEach((url, idx) => {
                    const img = document.createElement('img');
                    img.className = 'stack-img';
                    img.dataset.index = idx;
                    img.alt = '堆叠图片';
                    img.draggable = false;
                    img.decoding = 'async';
                    // cover 裁切以人物为准：每张图自己的焦点，缺项时走 CSS 默认值
                    if (slideFocus[idx]) img.style.objectPosition = slideFocus[idx].replace(',', '% ') + '%';
                    // data-src 常驻不删：远处的图会被回收，滑回来时靠它重新取
                    const cardUrl = thumbOf(url, 640);
                    img.dataset.src = cardUrl;
                    img.dataset.full = url;
                    if (idx < STACK_PRELOAD_COUNT) img.src = cardUrl;
                    photoInner.appendChild(img);
                    stackImgs.push(img);
                });
                updateStack(0);
            }

            // 每次切换 2s 后，把「活跃位置 10 张以外」的 src 卸掉。
            // 不这么做的话翻一圈下来 149 张全在内存里；滑回附近时
            // ensureStackLoaded 会重新取，走 HTTP 缓存几乎无感，而且那时它还是
            // .hidden（display:none），重解码发生在看不见的时候。
            let stackTrimTimer = null;
            function stackTrimLater(activeIndex) {
                clearTimeout(stackTrimTimer);
                stackTrimTimer = setTimeout(function () {
                    const len = stackImgs.length;
                    if (!len) return;
                    for (let d = 10; d < len; d++) {
                        const img = stackImgs[(activeIndex + d) % len];
                        if (img && img.getAttribute('src') && img.dataset.src) {
                            img.removeAttribute('src');
                        }
                    }
                }, 2000);
            }

            function ensureStackLoaded(activeIndex) {
                const len = stackImgs.length;
                // 从 -1 起：往回滑的那一张也提前取回来（0 号往回是最后一张）
                for (let d = -1; d < 7; d++) {
                    const i = ((activeIndex + d) % len + len) % len;
                    const img = stackImgs[i];
                    if (img && !img.getAttribute('src') && img.dataset.src) {
                        img.src = img.dataset.src;
                    }
                }
            }

            let stackPrevActive = -1;

            // 单张图此刻该有的类名
            function stackClassFor(idx, activeIndex, len) {
                if (idx === activeIndex) return 'stack-img active';
                const diff = (idx - activeIndex + len) % len;
                if (diff === 1) return 'stack-img pile';
                if (diff === 2) return 'stack-img pile2';
                if (diff === 3) return 'stack-img pile3';
                return 'stack-img hidden';
            }

            function updateStack(activeIndex) {
                const len = stackImgs.length;
                ensureStackLoaded(activeIndex);
                if (stackPrevActive >= 0 && len > 8) {
                    // 只重算受影响的几张（新旧的 active 附近各 5 张），其余不动。
                    // 原来是每次切换都遍历 149 张、每张做 6 次 classList 操作。
                    const touched = new Set();
                    for (let d = -1; d <= 4; d++) {
                        touched.add((activeIndex + d + len) % len);
                        touched.add((stackPrevActive + d + len) % len);
                    }
                    touched.forEach((i) => {
                        const img = stackImgs[i];
                        if (!img) return;
                        const next = stackClassFor(i, activeIndex, len);
                        if (img.className !== next) img.className = next;
                    });
                } else {
                    stackImgs.forEach((img, idx) => {
                        img.className = stackClassFor(idx, activeIndex, len);
                    });
                }
                stackPrevActive = activeIndex;
                slideIndex = activeIndex;
                stackTrimLater(activeIndex);
                try { localStorage.setItem(STORAGE_PREFIX + 'slide_index', String(slideIndex)); } catch (e) {}
            }

            // 卡片表面扫光：只在切换那一瞬触发，动画跑完就摘掉类
            const platePhotoEl = document.getElementById('platePhoto');
            let photoShineTimer = null;
            function flashPhotoShine() {
                if (!platePhotoEl) return;
                platePhotoEl.classList.remove('swapping');
                void platePhotoEl.offsetWidth;
                platePhotoEl.classList.add('swapping');
                clearTimeout(photoShineTimer);
                photoShineTimer = setTimeout(function() {
                    platePhotoEl.classList.remove('swapping');
                }, 1000);
            }

            function nextSlide() {
                /* 浮层打开时不动：图片卡在弹层下面，换一张图 = 整屏 backdrop-filter 重算一轮 */
                if (slideImages.length < 2 || uiBusy) return;
                updateStack((slideIndex + 1) % slideImages.length);
                flashPhotoShine();
            }
            buildStack();
            function prevSlide() {
                if (slideImages.length < 2) return;
                updateStack((slideIndex - 1 + slideImages.length) % slideImages.length);
                flashPhotoShine();
            }

            /* ------------------------------------------------------------------
               卡片内左右滑动切图
               Pointer Events 一套逻辑同时覆盖手指与鼠标：
                 按下 → 方向判定（竖 >>> 横向不接管，交还页面）
                 拖动 → 当前图跟手位移 + 倾斜 + 缩小，另一张从对侧推上来
                 松手 → 过阈值（卡片宽 20%）换图，否则弹回
               dragged 标记用来吃掉换图后紧跟的那次 click，避免顺带弹出原图。
               ------------------------------------------------------------------ */
            var imgDrag = { on: false, dir: 0, dx: 0, x0: 0, y0: 0, w: 168, moved: false, revived: false };
            var IMG_SLOP = 8;      // 方向死区：小于它算点击（手指抖动的余量）
            var IMG_TRIGGER = .2;  // 换图阈值

            function stackAt(i) {
                var n = slideImages.length;
                if (!n) return null;
                return stackImgs[((i % n) + n) % n] || null;
            }

            // 远处的邻居带着 .hidden（opacity:0!important），内联透明度压不过它，
            // 拖动期间会看不见对侧那张 —— 先摘掉；顺带把还没 src 的图提前取回来，
            // 否则露出来的是 alt 占位而不是照片。松手由 updateStack 复原类名。
            function stackPrepare(i) {
                var img = stackAt(i);
                if (!img) return false;
                if (!img.getAttribute('src') && img.dataset.src) {
                    img.src = img.dataset.src;
                }
                // 给目标图打标：拖动期间只有它和当前图可见
                img.classList.add('stack-in');
                if (img.classList.contains('hidden')) {
                    img.classList.remove('hidden');
                    return true;
                }
                return false;
            }

            // 收掉内联样式，把控制权还给 .stack-img 的类规则；
            // animated=true 时保留 0.46s 过渡，让「弹回 / 换图」是滑过去而不是瞬移
            function stackRelease(img, animated) {
                if (!img) return;
                img.classList.remove('stack-in');
                img.style.transition = animated
                    ? 'transform .46s cubic-bezier(.16,.86,.24,1),opacity .46s ease'
                    : 'none';
                img.style.transform = '';
                img.style.opacity = '';
                img.style.zIndex = '';
                if (animated) setTimeout(function() { img.style.transition = ''; }, 500);
            }

            function stackDragReset(animated) {
                stackRelease(stackAt(slideIndex), animated);
                if (imgDrag.dir) stackRelease(stackAt(slideIndex + imgDrag.dir), animated);
            }

            photoInner.addEventListener('pointerdown', function(e) {
                if (slideImages.length < 2) return;
                if (e.pointerType === 'mouse' && e.button !== 0) return;
                imgDrag.on = true; imgDrag.moved = false; imgDrag.dir = 0; imgDrag.dx = 0;
                imgDrag.x0 = e.clientX; imgDrag.y0 = e.clientY;
                imgDrag.w = photoInner.offsetWidth || 168;
                try { photoInner.setPointerCapture(e.pointerId); } catch (err) {}
            });

            photoInner.addEventListener('pointermove', function(e) {
                if (!imgDrag.on) return;
                var dx = e.clientX - imgDrag.x0;
                var dy = e.clientY - imgDrag.y0;
                if (!imgDrag.dir) {
                    if (Math.abs(dx) < IMG_SLOP && Math.abs(dy) < IMG_SLOP) return;
                    // 以竖向为主：不抢手势，让页面自己处理
                    if (Math.abs(dy) > Math.abs(dx)) { imgDrag.on = false; return; }
                    imgDrag.dir = dx > 0 ? -1 : 1;   // 右滑 = 上一张
                    imgDrag.moved = true;
                    imgDrag.revived = stackPrepare(slideIndex + imgDrag.dir);
                    platePhotoEl.classList.add('dragging');
                    photoInner.classList.add('dragging');
                    imgDrag.flushed = false;
                    // 手指按下的这一刻就推迟自动轮播，别让 3.5s 的定时器在拖动中途换图
                    if (TimerManager.tasks.slide) TimerManager.tasks.slide.lastRun = performance.now();
                }
                imgDrag.dx = dx;
                var p = Math.min(1, Math.abs(dx) / (imgDrag.w * .95));
                var cur = stackAt(slideIndex);
                var inc = stackAt(slideIndex + imgDrag.dir);
                if (cur) {
                    cur.style.transition = 'none';
                    cur.style.transform = 'translateX(' + dx.toFixed(1) + 'px) rotate(' +
                        (dx / 34).toFixed(2) + 'deg) scale(' + (1 - p * .07).toFixed(3) + ')';
                    cur.style.opacity = (1 - p * .45).toFixed(3);
                }
                if (inc) {
                    // 对侧那张从堆叠位（90%）推到 100%，越滑越实
                    inc.style.transition = 'none';
                    inc.style.zIndex = '4';
                    inc.style.transform = 'translateX(' + (imgDrag.dir * (1 - p) * 46).toFixed(1) +
                        'px) translateY(' + (8 * (1 - p)).toFixed(1) + 'px) scale(' +
                        (.9 + p * .1).toFixed(3) + ')';
                    inc.style.opacity = (.62 + p * .38).toFixed(3);
                }
                // 首帧强制一次样式落地：把「摘掉 hidden 后的不透明度」记为过渡起点，
                // 否则松手那一刻会误从 opacity:0 开始淡入，看上去像闪了一下
                if (!imgDrag.flushed) {
                    void photoInner.offsetWidth;
                    imgDrag.flushed = true;
                }
            });

            // 手势中断（竖向滚动抢走 / 来电 / 切后台）：样式归位，不动当前图
            function imgDragAbort() {
                platePhotoEl.classList.remove('dragging');
                photoInner.classList.remove('dragging');
                stackDragReset(true);            // 这里还要用到 dir
                if (imgDrag.revived) { updateStack(slideIndex); imgDrag.revived = false; }
                imgDrag.on = false;
                imgDrag.dx = 0; imgDrag.dir = 0;
            }

            function imgDragEnd() {
                if (!imgDrag.on) return;
                imgDrag.on = false;
                platePhotoEl.classList.remove('dragging');
                photoInner.classList.remove('dragging');
                var dir = imgDrag.dir, dx = imgDrag.dx;
                if (!dir) { imgDrag.dx = 0; return; }
                var far = Math.abs(dx) > Math.max(32, imgDrag.w * IMG_TRIGGER);
                if (far) {
                    // 换图那一张此刻已经在手上（透明度接近 1），如果再跑 stackImgIn
                    // 会从 opacity:0 重新淡入，等于闪一下 —— 这一张改成纯位移接棒
                    var inc = stackAt(slideIndex + dir);
                    if (inc) {
                        inc.style.animation = 'none';
                        setTimeout(function() { inc.style.animation = ''; }, 900);
                    }
                    stackDragReset(true);
                    imgDrag.dx = 0; imgDrag.dir = 0; imgDrag.revived = false;
                    if (dir > 0) nextSlide(); else prevSlide();
                    // 手动滑过就重置自动轮播的计时，别刚滑完立刻又被推走一张
                    if (TimerManager.tasks.slide) TimerManager.tasks.slide.lastRun = performance.now();
                    if (navigator.vibrate) { try { navigator.vibrate(6); } catch (err) {} }
                } else {
                    imgDragAbort();
                }
            }
            photoInner.addEventListener('pointerup', imgDragEnd);
            photoInner.addEventListener('pointercancel', function() { if (imgDrag.on) imgDragAbort(); });
            // 切后台 / 来电等中断：别把内联位移留在图上
            window.addEventListener('blur', function() { if (imgDrag.on) imgDragAbort(); });

            photoInner.addEventListener('click', function(e) {
                e.stopPropagation();
                // 刚滑动过：这一次点击不算「看原图」
                if (imgDrag.moved) { imgDrag.moved = false; return; }
                openViewer(slideImages, slideIndex, '图片原图');
            });
            try {
                const si = localStorage.getItem(STORAGE_PREFIX + 'slide_index');
                if (si !== null) { const idx = parseInt(si, 10); if (!isNaN(idx) && idx >= 0 && idx < slideImages.length)
                        updateStack(idx); }
            } catch (e) {}

            // ===== 主题切换 =====
            /* ==================================================================
               主题：三态 auto / light / dark
               ------------------------------------------------------------------
               · auto（默认）：按当天日出日落切换 —— 日出后 15 分钟转浅色，
                 日落后 15 分钟转深色。数据来自天气接口的 sunrise/sunset
                 （timezone=auto，本身已是当地时刻），不用再算经纬度。
               · 点一下状态栏按钮：手动锁定 light / dark，之后不再自动。
               · 按住按钮 0.65 秒：回到 auto。
               为什么留 15 分钟缓冲：不加缓冲时，太阳一过线就整页翻色，
               而且每次 60s 校正都卡在边界上会来回跳。
               ================================================================== */
            var THEME_MODE = (function () {
                try { return localStorage.getItem('plate_theme_mode') || 'auto'; } catch (e) { return 'auto'; }
            })();
            var __themeManualAt = 0;

            function parseHM(s) {
                if (!s || typeof s !== 'string') return null;
                var m = s.match(/(\d{1,2}):(\d{2})/);
                if (!m) return null;
                return parseInt(m[1], 10) * 60 + parseInt(m[2], 10);
            }

            function resolveAutoDark() {
                var now = new Date();
                var mins = now.getHours() * 60 + now.getMinutes();
                var d = window.__wxData;
                var sr = parseHM(d && d.now && d.now.sunrise);
                var ss = parseHM(d && d.now && d.now.sunset);
                if (sr !== null && ss !== null && ss > sr) {
                    return (mins < sr - 15) || (mins >= ss + 15);
                }
                // 还没有日出日落：先跟系统，再不行按 6:00–19:00 粗判
                if (window.matchMedia) {
                    try { return window.matchMedia('(prefers-color-scheme: dark)').matches; } catch (e) {}
                }
                return mins < 360 || mins >= 1140;
            }

            function applyThemeMode(mode, announce) {
                var html = document.documentElement;
                THEME_MODE = mode;
                var dark = (mode === 'auto') ? resolveAutoDark() : (mode === 'dark');
                if (dark !== html.classList.contains('dark-mode')) {
                    html.classList.add('transitioning');
                    html.classList.toggle('dark-mode', dark);
                    var mt = document.querySelector('meta[name="theme-color"]');
                    if (mt) mt.setAttribute('content', dark ? '#06060D' : '#E9EEFF');
                    var mc = document.querySelector('meta[name="color-scheme"]');
                    if (mc) mc.setAttribute('content', dark ? 'dark' : 'light dark');
                    setTimeout(function () { html.classList.remove('transitioning'); }, 600);
                    /* 霾/雾的浓度按深浅两档算（见 wxFx apply 里的 ×0.6），
                       切换主题后要立刻重算一次，不然要等到下一次天气刷新才更新，
                       中间那段会看到「深色切浅色但霾还是深色的浓度」 */
                    try { wxFx.refresh(); } catch (eWx) {}
                }
                try {
                    if (localStorage.getItem('plate_theme_mode') !== mode) {
                        localStorage.setItem('plate_theme_mode', mode);
                    }
                } catch (e) {}
                if (announce) {
                    if (mode === 'auto') {
                        showToastMsg(dark ? '🌓 自动模式 · 现在按夜间显示' : '🌓 自动模式 · 现在按日间显示');
                    } else {
                        showToastMsg(dark ? '🌕 已切换深色（长按可回自动）' : '☀️ 已切换浅色（长按可回自动）');
                    }
                }
            }

            function toggleTheme() {
                // 长按刚触发过 auto，抬手带出的 click 要忽略，否则会被立刻又切走
                if (Date.now() - __themeManualAt < 700) return;
                var isDark = document.documentElement.classList.contains('dark-mode');
                applyThemeMode(isDark ? 'light' : 'dark', true);
            }
            statusThemeToggle.addEventListener('click', toggleTheme);

            // 长按按钮 → 回到自动
            (function () {
                var lp = null;
                function cancel() { if (lp) { clearTimeout(lp); lp = null; } }
                statusThemeToggle.addEventListener('pointerdown', function () {
                    cancel();
                    lp = setTimeout(function () {
                        lp = null;
                        __themeManualAt = Date.now();
                        applyThemeMode('auto', true);
                    }, 650);
                });
                statusThemeToggle.addEventListener('pointerup', cancel);
                statusThemeToggle.addEventListener('pointerleave', cancel);
                statusThemeToggle.addEventListener('pointercancel', cancel);
            })();

            // 每分钟校正一次：auto 模式下跨过日出/日落就自动翻色
            setInterval(function () {
                if (THEME_MODE === 'auto') applyThemeMode('auto', false);
            }, 60000);

            // ===== 工具函数 =====
            function formatTime(s) {
                if (isNaN(s) || !isFinite(s)) return "00:00";
                const m = Math.floor(s / 60);
                const sec = Math.floor(s % 60);
                return String(m).padStart(2, "0") + ":" + String(sec).padStart(2, "0");
            }

            function showToastMsg(msg) {
                toast.textContent = msg;
                toast.classList.add("show");
                clearTimeout(toastTimer);
                toastTimer = setTimeout(() => toast.classList.remove("show"), 1500);
            }

            function startAutoHideTimer() {
                clearTimeout(hideControlTimer);
                if (!mainVideo.paused && !videoControls.classList.contains('hidden')) {
                    hideControlTimer = setTimeout(function() {
                        videoControls.classList.add("hidden");
                    }, HIDE_DELAY);
                }
            }

            function showControls() {
                videoControls.classList.remove("hidden");
                startAutoHideTimer();
            }

            // ================================================================
            //  切换视频
            // ================================================================
            /* 视频首帧封面（§56）
               以前想走腾讯云数据万象的 vframe 截帧，但本账号没开通：带 vframe 的
               URL 照样返回整段 mp4，探测请求还被 CORS 挡掉 —— 控制台那条
               `No 'Access-Control-Allow-Origin'` 就是它。结果是每条视频都没有封面，
               切一条黑一块。

               现在改成「部署前用 ffmpeg 抽好帧」：每条视频的第 1 秒画面缩到 640 宽
               存成本地 jpg（posters/<key>.jpg），和页面同源，不经数据万象、不走跨域。
               单张 10~40 KB，20 张合计约 500 KB，首次播放时顺带就缓存了。

               key = djb2(视频 URL) → base36，和 perf/mkposter.py 里那套完全一致，
               所以重抽封面只要重跑脚本，页面一个字都不用改。
               新加的视频如果还没抽图，Image 探到 404 就永久摘掉 poster 属性，
               退回「黑一下再出画面」，不会挂一张裂图。 */
            var POSTER_VER = 'p20261212';
            var posterKnown = Object.create(null);

            function posterKey(url) {
                var x = 5381;
                for (var i = 0; i < url.length; i++) {
                    x = ((x << 5) + x + url.charCodeAt(i)) >>> 0;   // x*33 + c，32 位回绕
                }
                return x.toString(36);
            }

            function posterOf(url) {
                if (!url || url.indexOf(THUMB_HOST) === -1) return '';
                return 'posters/' + posterKey(url) + '.jpg?' + POSTER_VER;
            }

            function applyPoster(el, src) {
                if (!el) return;
                var p = posterOf(src);
                el.__posterWant = p || '';
                // 不能写 el.poster = ''：Chrome 会把空 URL 反射成「当前文档地址」，
                // 浏览器随后会拿这个 HTML 当图片去解一次。属性不存在才是真的空。
                if (!p) { el.removeAttribute('poster'); return; }

                var k = posterKey(src);
                if (posterKnown[k] === 1) { el.setAttribute('poster', p); return; }
                if (posterKnown[k] === 0) { el.removeAttribute('poster'); return; }

                // 第一次遇到：先探有没有这张图，探到才挂，避免 404 那个裂图占位
                el.removeAttribute('poster');
                var img = new Image();
                img.onload = function () {
                    posterKnown[k] = 1;
                    if (el.__posterWant === p) el.setAttribute('poster', p);
                };
                img.onerror = function () { posterKnown[k] = 0; };
                img.src = p;
            }

            function switchVideo(index) {
                if (videoList.length === 0) return;
                currentVideoIndex = (index + videoList.length) % videoList.length;
                const src = videoList[currentVideoIndex];

                // 先挂封面再换 src：解码新视频的那几百毫秒里不会露出纯黑
                applyPoster(mainVideo, src);
                applyPoster(popupVideo, src);

                mainVideo.src = src;
                curTime.textContent = '00:00';
                totTime.textContent = formatTime(mainVideo.duration);

                if (isPopupMode) {
                    popupVideo.src = src;
                    popupVideo.currentTime = 0;
                    popupVideo.muted = globalMuted;
                    if (!globalMuted && popupVideo.volume <= 0) popupVideo.volume = 1;
                    playWithSound(popupVideo);
                    mainVideo.pause();
                    mainVideo.muted = true;
                } else {
                    mainVideo.muted = globalMuted;
                    if (!globalMuted && mainVideo.volume <= 0) mainVideo.volume = 1;
                    playWithSound(mainVideo);
                    // 懒设：弹窗关闭时不设置 popupVideo.src，减少请求
                }

                updatePlayBtnIcon();
                updateAllMuteIcons();
                showControls();
                saveCarouselState();
                preloadNextVideo();
            }

            /* 下一条视频预取：切到第 N 条时顺手把第 N+1 条拉下来，下次点「下一条」几乎立刻出画面。
               但单条视频实测 22MB —— 在移动网络下预取一条就是二十多 MB 流量，
               所以这里只允许 Wi-Fi，宁可慢一点也不能偷偷烧流量。
               约束：① 仅 Wi-Fi  ② 后台不拉  ③ 省流量模式不拉  ④ 低端机不拉  ⑤ 延迟 3.5s 不抢当前带宽 */
            var __preVideo = null, __preTimer = null, __preFor = -1;
            function preloadNextVideo() {
                if (!videoList.length) return;
                try {
                    var nc = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
                    if (!nc || nc.type !== 'wifi') return;   // 拿不到网络类型就当作非 Wi-Fi
                    if (nc.saveData) return;
                    if (document.hidden) return;
                    // 低端机不预取：解码额外一路视频会明显拖慢当前这条
                    if (document.documentElement.classList.contains('low-perf')) return;

                    var nextIdx = (currentVideoIndex + 1) % videoList.length;
                    if (nextIdx === __preFor) return;      // 已经拉过这条了
                    clearTimeout(__preTimer);
                    __preTimer = setTimeout(function () {
                        if (document.hidden) return;
                        var url = videoList[nextIdx];
                        if (!url) return;
                        if (!__preVideo) {
                            __preVideo = document.createElement('video');
                            __preVideo.muted = true;
                            __preVideo.playsInline = true;
                            __preVideo.preload = 'auto';
                            __preVideo.setAttribute('aria-hidden', 'true');
                            __preVideo.style.cssText =
                                'position:absolute;left:-9999px;top:0;width:1px;height:1px;opacity:0;pointer-events:none';
                            document.body.appendChild(__preVideo);
                        }
                        if (__preVideo.src !== url) __preVideo.src = url;
                        __preFor = nextIdx;
                    }, 3500);
                } catch (e) {}
            }

            /* 切到后台就停视频（v13）。手机浏览器不保证自动暂停，
               后台继续解码既费电又跑流量。回到前台再接着播 —— 用户本来就是看着它切出去的。 */
            var __bgWasPlaying = false;
            document.addEventListener('visibilitychange', function () {
                if (document.hidden) {
                    if (mainVideo && !mainVideo.paused) {
                        __bgWasPlaying = true;
                        mainVideo.pause();
                        updatePlayBtnIcon();
                    }
                    if (popupVideo && !popupVideo.paused) {
                        __bgWasPlaying = true;
                        popupVideo.pause();
                        if (isPopupMode) togglePopupControls();
                    }
                } else if (__bgWasPlaying) {
                    __bgWasPlaying = false;
                    if (isPopupMode && popupVideo) playWithSound(popupVideo);
                    else if (mainVideo) playWithSound(mainVideo);
                    updatePlayBtnIcon();
                }
            });

            function toggleVideo() {
                if (mainVideo.paused) {
                    playWithSound(mainVideo);
                } else {
                    mainVideo.pause();
                }
                updatePlayBtnIcon();
                if (!mainVideo.paused) showControls();
                else { videoControls.classList.remove("hidden");
                    clearTimeout(hideControlTimer); }
            }

            function updatePlayBtnIcon() {
                videoPlayBtn.innerHTML = mainVideo.paused ? `<i class="fa-solid fa-play"></i>` :
                    `<i class="fa-solid fa-pause"></i>`;
            }

            function prevVideo() { switchVideo(currentVideoIndex - 1); }

            function nextVideo() { switchVideo(currentVideoIndex + 1); }

            // ===== 初始化视频 =====
            currentVideoIndex = 0;
            if (currentVideoIndex >= videoList.length) currentVideoIndex = 0;
            if (avatarIndex >= avatarImages.length) avatarIndex = 0;
            if (slideIndex >= slideImages.length) slideIndex = 0;

            if (videoList.length > 0) {
                // 首条也要挂封面：这是唯一一条不走 switchVideo 的路径，
                // 之前漏了这里，导致刚打开页面时视频区还是先黑一下
                applyPoster(mainVideo, videoList[currentVideoIndex]);
                mainVideo.src = videoList[currentVideoIndex];
                mainVideo.currentTime = 0;
                mainVideo.muted = globalMuted;
                if (!globalMuted) {
                    if (mainVideo.volume <= 0) mainVideo.volume = 1;
                }
                // 懒设：初始化时不设置 popupVideo.src
                updatePlayBtnIcon();
                updateAllMuteIcons();
                preloadNextVideo();     // 首条起播后顺手拉第二条
            }
            if (avatarImages.length > 0) {
                avatarImg.src = thumbOf(avatarImages[avatarIndex % avatarImages.length], 240);
            }

            mainVideo.addEventListener('loadedmetadata', function() {
                totTime.textContent = formatTime(mainVideo.duration);
                updatePlayBtnIcon();
            });

            // ===== 灵动岛 =====
            const textPool = ["❤️ 刘亦菲", "苏FA36165", "Xiaomi SU7 Pro", "许红豆", "刘茜美子"];
            let tidx = 0;
            setIslandText(textPool[0]);
            fitGreetLine();

            // ===== 头像轮播 =====
            // 双层切换：旧图留在下层（avatar-prev）当底，新图先 decode 再进入，
            // 所以不会出现「先白一帧再出图」的闪烁；同时外圈扫一道光弧。
            let avatarSwapLock = false;
            let avatarArcTimer = null;

            function playAvatarArc() {
                if (!avatarEl) return;
                avatarEl.classList.remove('swapping');
                void avatarEl.offsetWidth;          // 强制回流，让同一动画能连续重播
                avatarEl.classList.add('swapping');
                clearTimeout(avatarArcTimer);
                avatarArcTimer = setTimeout(function() {
                    avatarEl.classList.remove('swapping');
                }, 1000);
            }

            function swapAvatar(src) {
                if (!src) return;
                src = thumbOf(src, 240);
                // 旧结构没有 prev 层时退化为一句话赋值
                if (!avatarImgPrev) { avatarImg.src = src; return; }
                if (avatarSwapLock) { avatarImg.src = src; return; }

                const base = avatarImg.currentSrc || avatarImg.src;
                if (base) {
                    avatarImgPrev.src = base;
                    avatarImgPrev.style.opacity = '1';
                }

                const run = function() {
                    avatarSwapLock = true;
                    avatarImg.src = src;
                    avatarImg.style.transition = 'none';
                    avatarImg.style.opacity = '0';
                    avatarImg.style.transform = 'scale(.88)';
                    playAvatarArc();
                    requestAnimationFrame(function() {
                        requestAnimationFrame(function() {
                            avatarImg.style.transition = '';
                            avatarImg.style.opacity = '1';
                            avatarImg.style.transform = 'scale(1)';
                        });
                    });
                    // 新帧盖满后把旧帧收掉，不让它长期占一层合成
                    setTimeout(function() { avatarImgPrev.style.opacity = '0'; }, 190);
                    setTimeout(function() { avatarSwapLock = false; }, 720);
                };

                const pre = new Image();
                pre.decoding = 'async';
                pre.src = src;
                if (pre.decode) {
                    pre.decode().then(run).catch(run);
                } else {
                    pre.onload = run;
                    pre.onerror = run;
                }
            }

            function nextAvatar() {
                if (avatarImages.length < 2 || document.hidden || uiBusy) return;
                avatarIndex = (avatarIndex + 1) % avatarImages.length;
                swapAvatar(avatarImages[avatarIndex]);
            }

            // ===== 视频事件 =====
            videoBox.addEventListener("click", function(e) {
                if (e.target.closest(".video-controls") || e.target.closest(".btn-expand")) return;
                e.stopPropagation();
                toggleVideo();
            });
            videoPlayBtn.onclick = (e) => { e.stopPropagation();
                toggleVideo(); };
            videoPrevBtn.onclick = (e) => { e.stopPropagation();
                prevVideo(); };
            videoNextBtn.onclick = (e) => { e.stopPropagation();
                nextVideo(); };
            expandBtn.onclick = (e) => { e.stopPropagation();
                openPopup(); };

            mainVideo.addEventListener('timeupdate', function() {
                if (mainVideo.duration > 0) {
                    curTime.textContent = formatTime(mainVideo.currentTime);
                }
            });

            mainVideo.addEventListener("play", () => {
                if (isPopupMode) {
                    mainVideo.pause();
                    mainVideo.muted = true;
                    return;
                }
                mainVideo.muted = globalMuted;
                updatePlayBtnIcon();
                updateAllMuteIcons();
                showControls();
            });

            mainVideo.addEventListener("pause", () => {
                updatePlayBtnIcon();
                videoControls.classList.remove("hidden");
                clearTimeout(hideControlTimer);
            });

            mainVideo.addEventListener("ended", function() {
                if (!isPopupMode) switchVideo(currentVideoIndex + 1);
            });

            // ----- 主视频滑动切换（修复过度拦截）-----
            let startX = 0,
                startY = 0,
                isSwiping = false,
                swipeDirectionLocked = false;
            videoBox.addEventListener('touchstart', (e) => {
                const touch = e.touches[0];
                startX = touch.clientX;
                startY = touch.clientY;
                isSwiping = true;
                swipeDirectionLocked = false;
            }, { passive: true });
            videoBox.addEventListener('touchmove', (e) => {
                if (!isSwiping) return;
                const dx = e.touches[0].clientX - startX;
                const dy = e.touches[0].clientY - startY;
                // 只在判定为横向滑动后才锁定方向并阻止默认行为
                if (!swipeDirectionLocked) {
                    if (Math.abs(dx) > 10 || Math.abs(dy) > 10) {
                        if (Math.abs(dx) > Math.abs(dy) * 1.2) {
                            swipeDirectionLocked = true;
                        } else {
                            // 纵向滑动：放弃拦截，允许页面滚动
                            isSwiping = false;
                            return;
                        }
                    } else {
                        return;
                    }
                }
                e.preventDefault();
                if (Math.abs(dx) > 40) {
                    if (dx < 0) { nextVideo(); isSwiping = false; }
                    else { prevVideo(); isSwiping = false; }
                }
            }, { passive: false });
            videoBox.addEventListener('touchend', () => { isSwiping = false; swipeDirectionLocked = false; });
            videoBox.addEventListener('touchcancel', () => { isSwiping = false; swipeDirectionLocked = false; });

            // ----- 弹窗视频滑动切换 -----
            let popupStartX = 0,
                popupStartY = 0,
                popupIsSwiping = false;
            const popupInner = document.getElementById('popupInner');

            popupInner.addEventListener('touchstart', function(e) {
                if (e.target.closest('.popup-controls') || e.target.closest('.popup-close')) return;
                const touch = e.touches[0];
                popupStartX = touch.clientX;
                popupStartY = touch.clientY;
                popupIsSwiping = true;
            }, { passive: true });

            popupInner.addEventListener('touchmove', function(e) {
                if (!popupIsSwiping) return;
                if (e.target.closest('.popup-controls') || e.target.closest('.popup-close')) return;
                const dx = e.touches[0].clientX - popupStartX;
                const dy = e.touches[0].clientY - popupStartY;
                if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.2) {
                    e.preventDefault();
                    if (dx < 0) {
                        nextVideo();
                        popupIsSwiping = false;
                    } else {
                        prevVideo();
                        popupIsSwiping = false;
                    }
                }
            }, { passive: false });

            popupInner.addEventListener('touchend', function(e) { popupIsSwiping = false; });
            popupInner.addEventListener('touchcancel', function(e) { popupIsSwiping = false; });

            let volDrag = false,
                volStartY = 0,
                volStartVal = 0;
            videoMuteBtn.addEventListener('touchstart', (e) => { e.stopPropagation();
                volDrag = true;
                volStartY = e.touches[0].clientY;
                volStartVal = mainVideo.volume; }, { passive: true });
            videoMuteBtn.addEventListener('touchmove', (e) => {
                if (!volDrag) return;
                e.preventDefault();
                const dy = volStartY - e.touches[0].clientY;
                let v = Math.max(0, Math.min(1, volStartVal + dy / 200));
                mainVideo.volume = v;
                globalMuted = v <= 0;
                mainVideo.muted = globalMuted;
                updateAllMuteIcons();
            }, { passive: false });
            videoMuteBtn.addEventListener('touchend', () => { volDrag = false; setTimeout(() => volDrag = false, 50); });
            videoMuteBtn.addEventListener('touchcancel', () => { volDrag = false; });
            videoMuteBtn.onclick = (e) => { if (volDrag) return;
                e.stopPropagation();
                globalMuted = !globalMuted;
                applyGlobalMute();
                showControls(); };

            // ===== 弹出播放器 =====
            function togglePopupControls() {
                popupControlsVisible = !popupControlsVisible;
                popupControls.classList.toggle("hidden", !popupControlsVisible);
                popupClose.classList.toggle("hidden", !popupControlsVisible);
                clearTimeout(popupHideTimer);
            }

            function openPopup() {
                const src = mainVideo.src;
                if (!src) return;

                mainWasPlayingBeforePopup = !mainVideo.paused;
                isPopupMode = true;

                mainVideo.muted = true;

                // 懒设：仅在打开弹窗时设置 popupVideo.src
                popupVideo.src = src;
                popupVideo.currentTime = mainVideo.currentTime;
                popupVideo.muted = globalMuted;
                if (!globalMuted && popupVideo.volume <= 0) popupVideo.volume = 1;

                videoPopup.classList.add('active');
                uiPause();

                updateAllMuteIcons();
                popupTotTime.textContent = formatTime(popupVideo.duration);

                if (mainWasPlayingBeforePopup) {
                    playWithSound(popupVideo);
                }

                popupControlsVisible = true;
                popupControls.classList.remove("hidden");
                popupClose.classList.remove("hidden");
                clearTimeout(popupHideTimer);
                popupHideTimer = setTimeout(() => {
                    popupControls.classList.add("hidden");
                    popupClose.classList.add("hidden");
                    popupControlsVisible = false;
                }, POPUP_HIDE_DELAY);
            }

            function closePopup() {
                const wasPlaying = !popupVideo.paused;
                const time = popupVideo.currentTime;
                const targetTime = (isFinite(time) && time > 0) ? time : 0;

                isPopupMode = false;

                popupVideo.pause();

                videoPopup.classList.remove('active');
                uiResume();

                mainVideo.muted = globalMuted;
                if (!globalMuted && mainVideo.volume <= 0) mainVideo.volume = 1;
                updateAllMuteIcons();

                const resumePlay = function () {
                    mainVideo.removeEventListener('seeked', resumePlay);
                    if (wasPlaying) {
                        playWithSound(mainVideo);
                    }
                    updatePlayBtnIcon();
                };

                if (Math.abs(mainVideo.currentTime - targetTime) < 0.15) {
                    if (wasPlaying) playWithSound(mainVideo);
                    updatePlayBtnIcon();
                } else {
                    mainVideo.addEventListener('seeked', resumePlay, { once: true });
                    try {
                        mainVideo.currentTime = targetTime;
                    } catch (err) {
                        mainVideo.removeEventListener('seeked', resumePlay);
                        if (wasPlaying) playWithSound(mainVideo);
                    }
                }

                setTimeout(function () {
                    popupVideo.pause();
                    popupVideo.removeAttribute('src');
                    try { popupVideo.load(); } catch (e) {}
                }, 120);

                popupControls.classList.remove("hidden");
                popupClose.classList.remove("hidden");
                popupControlsVisible = true;
                clearTimeout(popupHideTimer);
            }

            popupVideo.removeAttribute('loop');

            popupVideo.addEventListener('ended', () => {
                if (videoList.length > 0 && isPopupMode) {
                    switchVideo(currentVideoIndex + 1);
                }
            });

            popupVideo.addEventListener('click', (e) => { e.stopPropagation();
                togglePopupControls(); });
            popupClose.addEventListener('click', (e) => { e.stopPropagation();
                closePopup(); });
            videoPopup.addEventListener('click', (e) => { if (e.target === videoPopup && popupControlsVisible) { popupControls
                        .classList.add("hidden");
                    popupClose.classList.add("hidden");
                    popupControlsVisible = false;
                    clearTimeout(popupHideTimer); } });

            popupPlayBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                if (popupVideo.paused) {
                    playWithSound(popupVideo);
                } else {
                    popupVideo.pause();
                }
                popupControlsVisible = true;
                popupControls.classList.remove("hidden");
                popupClose.classList.remove("hidden");
                clearTimeout(popupHideTimer);
                popupHideTimer = setTimeout(() => {
                    popupControls.classList.add("hidden");
                    popupClose.classList.add("hidden");
                    popupControlsVisible = false;
                }, POPUP_HIDE_DELAY);
            });

            popupPrevBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                prevVideo();
                popupControlsVisible = true;
                popupControls.classList.remove("hidden");
                popupClose.classList.remove("hidden");
                clearTimeout(popupHideTimer);
                popupHideTimer = setTimeout(() => {
                    popupControls.classList.add("hidden");
                    popupClose.classList.add("hidden");
                    popupControlsVisible = false;
                }, POPUP_HIDE_DELAY);
            });
            popupNextBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                nextVideo();
                popupControlsVisible = true;
                popupControls.classList.remove("hidden");
                popupClose.classList.remove("hidden");
                clearTimeout(popupHideTimer);
                popupHideTimer = setTimeout(() => {
                    popupControls.classList.add("hidden");
                    popupClose.classList.add("hidden");
                    popupControlsVisible = false;
                }, POPUP_HIDE_DELAY);
            });

            popupMuteBtn.addEventListener('click', (e) => { e.stopPropagation();
                globalMuted = !globalMuted;
                applyGlobalMute();
                popupControlsVisible = true;
                popupControls.classList.remove("hidden");
                popupClose.classList.remove("hidden");
                clearTimeout(popupHideTimer);
                popupHideTimer = setTimeout(() => { popupControls.classList.add("hidden");
                    popupClose.classList.add("hidden");
                    popupControlsVisible = false; }, POPUP_HIDE_DELAY); });

            popupVideo.addEventListener('loadedmetadata', () => { popupTotTime.textContent = formatTime(popupVideo
                    .duration); });

            popupVideo.addEventListener('timeupdate', () => {
                if (!isPopupMode) return;
                if (popupVideo.duration > 0) {
                    popupCurTime.textContent = formatTime(popupVideo.currentTime);
                }
                if (!isNaN(popupVideo.currentTime)) {
                    mainVideo.currentTime = popupVideo.currentTime;
                }
            });

            popupVideo.addEventListener('play', () => {
                popupVideo.muted = globalMuted;
                popupPlayBtn.innerHTML = `<i class="fa-solid fa-pause"></i>`;
                mainVideo.muted = true;
                updateAllMuteIcons();
                popupControlsVisible = true;
                popupControls.classList.remove("hidden");
                popupClose.classList.remove("hidden");
                clearTimeout(popupHideTimer);
                popupHideTimer = setTimeout(() => { popupControls.classList.add("hidden");
                    popupClose.classList.add("hidden");
                    popupControlsVisible = false; }, POPUP_HIDE_DELAY);
            });

            popupVideo.addEventListener('pause', () => {
                popupPlayBtn.innerHTML = `<i class="fa-solid fa-play"></i>`;
                if (!videoPopup.classList.contains('active')) return;
                popupControlsVisible = true;
                popupControls.classList.remove("hidden");
                popupClose.classList.remove("hidden");
                clearTimeout(popupHideTimer);
                popupHideTimer = setTimeout(() => { popupControls.classList.add("hidden");
                    popupClose.classList.add("hidden");
                    popupControlsVisible = false; }, POPUP_HIDE_DELAY);
            });

            // ===== 图片查看器 =====
            function updateViewerCounter() {
                viewerCounter.textContent = viewerGallery && viewerGallery.length > 0 ? (viewerGalleryIndex + 1) +
                    ' / ' + viewerGallery.length : '1 / 1';
            }

            function startViewerAutoPlay() {
                stopViewerAutoPlay();
                if (!viewerGallery || viewerGallery.length <= 1) return;
                viewerAutoPlayTimer = setInterval(() => { if (isViewerInteracting || document.hidden) return;
                    viewerGalleryIndex = (viewerGalleryIndex + 1) % viewerGallery.length;
                    viewerImg.src = viewerGallery[viewerGalleryIndex];
                    updateViewerCounter(); }, 8000);
            }

            function stopViewerAutoPlay() { if (viewerAutoPlayTimer) { clearInterval(viewerAutoPlayTimer);
                    viewerAutoPlayTimer = null; } }

            function resetViewerAutoPlay() { stopViewerAutoPlay(); if (viewer.classList.contains('show') && viewerGallery &&
                    viewerGallery.length > 1) startViewerAutoPlay(); }

            function openViewer(gallery, idx, alt) {
                if (!gallery || gallery.length === 0) return;
                stopViewerAutoPlay();
                viewerGallery = gallery;
                viewerGalleryIndex = idx;
                viewerImg.src = viewerGallery[viewerGalleryIndex];
                viewerImg.alt = alt || "原图";
                viewer.classList.add("show");
                uiPause();
                viewerHint.textContent = '左右滑动切换 · 长按保存';
                updateViewerCounter();
                if (viewerGallery.length > 1) setTimeout(() => { if (viewer.classList.contains('show'))
                        startViewerAutoPlay(); }, 1200);
                isViewerInteracting = false;
            }

            function closeViewer() { stopViewerAutoPlay();
                viewer.classList.remove("show");
                uiResume();
                isViewerInteracting = false;
                setTimeout(() => { if (!viewer.classList.contains("show")) viewerImg.src = ""; }, 250); }

            function viewerPrev() { if (!viewerGallery || viewerGallery.length === 0) return;
                isViewerInteracting = true;
                viewerGalleryIndex = (viewerGalleryIndex - 1 + viewerGallery.length) % viewerGallery.length;
                viewerImg.src = viewerGallery[viewerGalleryIndex];
                updateViewerCounter();
                resetViewerAutoPlay();
                setTimeout(() => isViewerInteracting = false, 300); }

            function viewerNext() { if (!viewerGallery || viewerGallery.length === 0) return;
                isViewerInteracting = true;
                viewerGalleryIndex = (viewerGalleryIndex + 1) % viewerGallery.length;
                viewerImg.src = viewerGallery[viewerGalleryIndex];
                updateViewerCounter();
                resetViewerAutoPlay();
                setTimeout(() => isViewerInteracting = false, 300); }
            let vStartX = 0,
                vStartY = 0,
                vIsHoriz = null;
            viewer.addEventListener("touchstart", (e) => { isViewerInteracting = true;
                vStartX = e.touches[0].clientX;
                vStartY = e.touches[0].clientY;
                vIsHoriz = null; }, { passive: true });
            viewer.addEventListener("touchmove", (e) => {
                if (!viewer.classList.contains('show')) return;
                const dx = e.touches[0].clientX - vStartX;
                const dy = e.touches[0].clientY - vStartY;
                if (vIsHoriz === null) vIsHoriz = Math.abs(dx) > Math.abs(dy);
                if (vIsHoriz) e.preventDefault();
            }, { passive: false });
            viewer.addEventListener("touchend", (e) => {
                if (!viewer.classList.contains('show')) return;
                const dx = e.changedTouches[0].clientX - vStartX;
                if (Math.abs(dx) > 40) { if (dx < 0) viewerNext();
                    else viewerPrev(); }
                setTimeout(() => { isViewerInteracting = false;
                    resetViewerAutoPlay(); }, 400);
            }, { passive: true });
            viewer.addEventListener('wheel', (e) => { if (!viewer.classList.contains('show')) return;
                e.preventDefault(); if (e.deltaX > 30 || e.deltaY > 30) viewerNext();
                else if (e.deltaX < -30 || e.deltaY < -30) viewerPrev();
                resetViewerAutoPlay(); }, { passive: false });
            document.addEventListener('keydown', (e) => {
                if (!viewer.classList.contains('show')) return;
                if (e.key === 'ArrowLeft') { e.preventDefault();
                    viewerPrev();
                    resetViewerAutoPlay(); } else if (e.key === 'ArrowRight') { e.preventDefault();
                    viewerNext();
                    resetViewerAutoPlay(); } else if (e.key === 'Escape') closeViewer();
            });
            $("#avatar").addEventListener("click", (e) => { e.stopPropagation();
                openViewer(avatarImages, avatarIndex, "头像原图"); });
            viewerClose.addEventListener("click", closeViewer);
            viewer.addEventListener("click", (e) => { if (e.target === viewer) closeViewer(); });
            let lpTimer = null;
            viewerImg.addEventListener('touchstart', () => { lpTimer = setTimeout(() => { const a = document
                        .createElement('a');
                    a.href = viewerImg.src;
                    a.download = 'preview-image';
                    document.body.appendChild(a);
                    a.click();
                    a.remove();
                    showToastMsg("开始下载图片"); }, 600); }, { passive: true });
            viewerImg.addEventListener('touchend', () => { clearTimeout(lpTimer); });
            viewerImg.addEventListener('touchcancel', () => { clearTimeout(lpTimer); });

            // ================================================================
            //  APP跳转
            // ================================================================
            function jumpToApp(key) {
                if (isJumping) return;
                const config = APP_CONFIG[key];
                if (!config) return;
                const item = document.querySelector(`[data-app="${key}"]`);
                if (!item || item.classList.contains("loading")) return;

                isJumping = true;

                let unloaded = false;
                const onUnload = () => {
                    unloaded = true;
                    isJumping = false;
                    window.removeEventListener('beforeunload', onUnload);
                    document.removeEventListener('visibilitychange', onVis);
                };
                const onVis = () => {
                    if (!document.hidden && !unloaded) {
                        isJumping = false;
                        window.removeEventListener('beforeunload', onUnload);
                        document.removeEventListener('visibilitychange', onVis);
                    }
                };
                window.addEventListener('beforeunload', onUnload);
                document.addEventListener('visibilitychange', onVis);

                try {
                    window.location.href = config.scheme;
                } catch (e) {
                    isJumping = false;
                    window.removeEventListener('beforeunload', onUnload);
                    document.removeEventListener('visibilitychange', onVis);
                    return;
                }

                setTimeout(() => {
                    if (!unloaded && isJumping) {
                        isJumping = false;
                        window.removeEventListener('beforeunload', onUnload);
                        document.removeEventListener('visibilitychange', onVis);
                    }
                }, 3000);
            }
            $$(".app-button").forEach(el => { el.addEventListener("click", (e) => { e.stopPropagation();
                    jumpToApp(el.dataset.app); }); });

            // ===== 状态栏时间 =====
            const statusClock = document.getElementById('statusClock');
            function updateTime() {
                const now = new Date();
                const h = String(now.getHours()).padStart(2, "0");
                const m = String(now.getMinutes()).padStart(2, "0");
                if (statusClock) statusClock.textContent = h + ":" + m;
            }
            updateTime();

            // ===== 启动 =====
            setTimeout(() => {
                videoControls.classList.remove('hidden');
                updatePlayBtnIcon();
                updateAllMuteIcons();
            }, 300);

            // ================================================================
            //  统一定时器注册（低频任务用 setInterval，rAF 只保留动画类）
            // ================================================================
            TimerManager.add('clock', updateTime, 30000);
            TimerManager.add('avatar', nextAvatar, 4000, true);
            TimerManager.add('slide', nextSlide, 3500, true);
            TimerManager.add('island', function() {
                if (document.hidden || uiBusy) return;
                // 充电态占着岛的时候不要写文字，否则会被 setIslandText 顶掉内容
                if (document.getElementById('dynamicIsland').classList.contains('charging')) return;
                tidx = (tidx + 1) % textPool.length;
                setIslandText(textPool[tidx]);
            }, 3500, true);
            TimerManager.add('save', saveCarouselState, 60000, true);
            TimerManager.start();

            // ================================================================
            //  页面可见性变化
            // ================================================================
            // 视频在后台仍会持续解码，是待机发热的大头，必须显式暂停
            let videoWasPlaying = false;
            document.addEventListener('visibilitychange', function () {
                if (document.hidden) {
                    try { saveCarouselState(); } catch (e) {}
                    TimerManager.stop();
                    if (mainVideo && !mainVideo.paused) {
                        videoWasPlaying = true;
                        mainVideo.pause();
                    }
                    if (popupVideo && !popupVideo.paused) popupVideo.pause();
                    setIdle(true);
                } else {
                    TimerManager.start();
                    updateTime();
                    if (videoWasPlaying && !isPopupMode) {
                        videoWasPlaying = false;
                        playWithSound(mainVideo);
                    }
                    wakeIdle();
                }
            });

            /* ------------------------------------------------------------------
               静置冻结已移除｜页面长时间没有操作，也保持全部动效与轮播运行：
               光环呼吸 / 双环旋转 / 岛面扫光 / 三行渐变文字流动，
               以及头像、图集、岛面文案、箴言的自动切换，都不会再被暂停。
               setIdle / wakeIdle 保留为空实现，兼容既有调用点。
               ------------------------------------------------------------------ */
            function setIdle() {}
            function wakeIdle() {}

            // ===== 页面卸载时保存 =====
            window.addEventListener('beforeunload', () => {
                saveCarouselState();
                try {
                    localStorage.setItem(GLOBAL_MUTE_KEY, String(globalMuted));
                } catch (e) {}
                TimerManager.stop();
                stopViewerAutoPlay();
            });

            // ===== 键盘快捷键 =====
            document.addEventListener('keydown', function (e) {
                var t = e.target || {};
                var tag = (t.tagName || '').toLowerCase();
                if (tag === 'input' || tag === 'textarea' || t.isContentEditable) return;
                if (typeof viewer !== 'undefined' && viewer && viewer.classList.contains('show')) return;
                var k = e.key;
                if (typeof videoPopup !== 'undefined' && videoPopup && videoPopup.classList.contains('active')) {
                    if (k === 'Escape') { closePopup(); return; }
                    if (k === ' ' || k === 'Spacebar') { e.preventDefault(); if (popupVideo.paused) { playWithSound(popupVideo); } else { popupVideo.pause(); } return; }
                    if (k === 'Enter') { e.preventDefault(); if (popupVideo.paused) { playWithSound(popupVideo); } else { popupVideo.pause(); } return; }
                    return;
                }
                if (k === 'ArrowLeft') { e.preventDefault(); prevVideo(); }
                else if (k === 'ArrowRight') { e.preventDefault(); nextVideo(); }
                else if (k === ' ' || k === 'Spacebar') { if (tag === 'button') return; e.preventDefault(); toggleVideo(); }
                else if (k === 'Enter') { e.preventDefault(); toggleVideo(); }
                else if (k === 't' || k === 'T') { toggleTheme(); }
            });

            // ===== 启动遮罩 =====
            (function () {
                try {
                    if (document.getElementById('boot-mask')) return;
                    var mask = document.createElement('div');
                    mask.id = 'boot-mask';
                    mask.innerHTML = '<div class="boot-dot"></div>';
                    document.body.appendChild(mask);
                    var done = false;
                    function hide() {
                        if (done) return; done = true;
                        mask.style.opacity = '0';
                        setTimeout(function () { if (mask && mask.parentNode) mask.parentNode.removeChild(mask); }, 520);
                    }
                    window.addEventListener('load', function () { setTimeout(hide, 200); });
                    setTimeout(hide, 2600);
                } catch (e) {}
            })();

            // ===== PWA manifest（§56） =====
            /* 以前是把内联 JSON 塞进 Blob 再挂 <link rel=manifest>。Chrome 解析
               manifest 时以 blob: 地址为 base，start_url / scope 的 "./" 算不出来，
               两条都报「URL is invalid」并被丢弃 —— 没有合法 start_url 就没有安装
               资格，加到桌面也只是个书签。现在 head 里直接 <link> 真实文件，
               相对路径按站点根目录解析。
               （manifest 本身在 site/manifest.webmanifest，改配色要同步改它。） */

            // ===== Service Worker 注册（§56） =====
            /* 以前内联源码 + Blob 地址注册，浏览器一律拒绝：SW 脚本必须是同源 URL。
               所以控制台那句 `SW register failed: null` 从上线起就一直在。
               现在注册真实的 sw.js，离线打开、全屏启动才真正成立。 */
            (function registerSW() {
                if (!('serviceWorker' in navigator)) return;
                // file:// 下 origin 是 null，注册没有意义，直接跳过
                if (location.protocol !== 'https:' && location.protocol !== 'http:') return;
                navigator.serviceWorker.register('sw.js', { scope: './' }).then(function (reg) {
                    console.log('SW registered:', reg.scope);
                }).catch(function (err) {
                    console.warn('SW register failed:', err);
                });
            })();

            // ===== 空闲降档（§57） =====
            /* 页面常驻 38 条无限动画 + 两块每帧重传的画布。人离开屏幕之后这些还在
               全速跑，纯属给电池和主板加热 —— 主页平时就是"亮着当摆件"，这一项
               在实际使用里比任何一帧率的优化都省电。
               规则：30 秒无输入 → html 挂 .fx-idle（云暂停、两块画布降到 8~10fps）。
               插着电时门槛收窄到 8 秒：充着电还满速跑，热量是白攒的。
               任何触碰/按键/滚动/回到前台都会立刻摘掉，当场恢复满速，无跳变
               （CSS 动画是暂停不是重置，画布只是跳帧，dt 自己累积）。 */
            (function idleDowngrade() {
                var html = document.documentElement;
                /* 基准页（perf/mkperf.py 造的 bench-*.html 会打 data-bench）不参与降档，
                   否则量到一半被降到 8fps，数字就废了。属性是 load 之后才打的，
                   所以真正生效的判断放在 sleep() 里。 */
                if (html.hasAttribute('data-bench')) return;
                var timer = 0, idle = false, limit = 30000;

                function sleep() {
                    if (html.hasAttribute('data-bench')) return;
                    if (document.hidden) return;
                    idle = true;
                    html.classList.add('fx-idle');
                }
                function arm() {
                    if (timer) clearTimeout(timer);
                    timer = setTimeout(sleep, limit);
                }
                function wake() {
                    if (idle) { idle = false; html.classList.remove('fx-idle'); }
                    arm();
                }

                ['touchstart', 'pointerdown', 'keydown', 'wheel', 'scroll'].forEach(function (ev) {
                    window.addEventListener(ev, wake, { passive: true, capture: true });
                });
                document.addEventListener('visibilitychange', function () {
                    if (document.hidden) {
                        if (timer) { clearTimeout(timer); timer = 0; }
                    } else {
                        wake();
                    }
                });

                /* Battery Status API 不是所有浏览器都有（Firefox 就没有），
                   拿不到就按 30 秒这条走，不影响功能 */
                try {
                    if (navigator.getBattery) {
                        navigator.getBattery().then(function (b) {
                            function sync() {
                                limit = b.charging ? 8000 : 30000;
                                if (!idle) arm();
                            }
                            sync();
                            if (b.addEventListener) b.addEventListener('chargingchange', sync);
                        }).catch(function () { });
                    }
                } catch (eBat) { }

                arm();
            })();

            // ================================================================
            //  天气与日历组件
            // ================================================================
            (function initWeatherCalendar() {
                const WEATHER_ICON_MAP = {
                    0: 'fa-sun',
                    1: 'fa-cloud-sun', 2: 'fa-cloud-sun', 3: 'fa-cloud',
                    45: 'fa-smog', 48: 'fa-smog',
                    51: 'fa-cloud-rain', 53: 'fa-cloud-rain', 55: 'fa-cloud-rain',
                    56: 'fa-cloud-rain', 57: 'fa-cloud-rain',
                    61: 'fa-cloud-rain', 63: 'fa-cloud-showers-heavy', 65: 'fa-cloud-showers-heavy',
                    66: 'fa-cloud-showers-heavy', 67: 'fa-cloud-showers-heavy',
                    71: 'fa-snowflake', 73: 'fa-snowflake', 75: 'fa-snowflake', 77: 'fa-snowflake',
                    80: 'fa-cloud-showers-heavy', 81: 'fa-cloud-showers-heavy', 82: 'fa-cloud-showers-heavy',
                    85: 'fa-snowflake', 86: 'fa-snowflake',
                    95: 'fa-cloud-bolt', 96: 'fa-cloud-bolt', 99: 'fa-cloud-bolt'
                };

                const WEATHER_DESC_MAP = {
                    0: '晴朗', 1: '少云', 2: '多云', 3: '阴天',
                    45: '雾', 48: '霜雾',
                    // WMO 的 51/53/55 是 drizzle 三档。直译「小毛毛雨 / 毛毛雨 / 大毛毛雨」
                    // 中文里根本没有「大毛毛雨」这种说法，且 55 的雨量上限也只有
                    // 1.5 mm/h 左右，按小雨报才不误导。并成两档：51/53 毛毛雨，55 小雨。
                    51: '毛毛雨', 53: '毛毛雨', 55: '小雨',
                    56: '冻毛毛雨', 57: '冻毛毛雨',
                    61: '小雨', 63: '中雨', 65: '大雨',
                    66: '冻雨', 67: '冻雨',
                    71: '小雪', 73: '中雪', 75: '大雪', 77: '雪粒',
                    80: '小阵雨', 81: '中阵雨', 82: '大阵雨',
                    85: '小阵雪', 86: '大阵雪',
                    95: '雷暴', 96: '雷暴伴冰雹', 99: '强雷暴伴冰雹'
                };

                function degToWindDirection(deg) {
                    if (deg === undefined || deg === null || isNaN(deg)) return '--';
                    var directions = ['北风', '东北风', '东风', '东南风', '南风', '西南风', '西风', '西北风'];
                    var index = Math.round(((deg % 360) / 45)) % 8;
                    return directions[index];
                }

                // km/h -> 蒲福风力等级
                function windToBf(kmh) {
                    if (kmh === undefined || kmh === null || isNaN(kmh)) return '--';
                    var t = [1, 5, 11, 19, 28, 38, 49, 61, 74, 88, 102, 117];
                    for (var i = 0; i < t.length; i++) {
                        if (kmh <= t[i]) return i;
                    }
                    return 12;
                }

                // 紫外线强度分级
                function uvLevel(v) {
                    if (v === undefined || v === null || isNaN(v)) return '';
                    if (v < 3) return '弱';
                    if (v < 6) return '中等';
                    if (v < 8) return '强';
                    if (v < 11) return '很强';
                    return '极强';
                }

                // ISO 时间 -> HH:MM
                function fmtHourMin(iso) {
                    if (!iso) return '--:--';
                    var s = String(iso);
                    var i = s.indexOf('T');
                    return i > -1 ? s.slice(i + 1, i + 6) : (s.slice(11, 16) || '--:--');
                }

                const DEFAULT_LAT = 31.9802;
                const DEFAULT_LON = 120.8943;
                const DEFAULT_CITY = '南通';

                let currentLat = DEFAULT_LAT;
                let currentLon = DEFAULT_LON;
                let currentCity = DEFAULT_CITY;
                let isManualCity = false;

                let selectedDate = new Date();
                let isManualDate = false;

                const CITY_LIST = [
                    { name: '北京', province: '北京市', lat: 39.9042, lon: 116.4074 },
                    { name: '上海', province: '上海市', lat: 31.2304, lon: 121.4737 },
                    { name: '广州', province: '广东省', lat: 23.1291, lon: 113.2644 },
                    { name: '深圳', province: '广东省', lat: 22.5431, lon: 114.0579 },
                    { name: '杭州', province: '浙江省', lat: 30.2741, lon: 120.1551 },
                    { name: '南京', province: '江苏省', lat: 32.0603, lon: 118.7969 },
                    { name: '苏州', province: '江苏省', lat: 31.2989, lon: 120.5853 },
                    { name: '无锡', province: '江苏省', lat: 31.4912, lon: 120.3119 },
                    { name: '常州', province: '江苏省', lat: 31.8107, lon: 119.9740 },
                    { name: '南通', province: '江苏省', lat: 31.9802, lon: 120.8943 },
                    { name: '徐州', province: '江苏省', lat: 34.2618, lon: 117.1859 },
                    { name: '扬州', province: '江苏省', lat: 32.3942, lon: 119.4129 },
                    { name: '盐城', province: '江苏省', lat: 33.3496, lon: 120.1615 },
                    { name: '泰州', province: '江苏省', lat: 32.4849, lon: 119.9229 },
                    { name: '镇江', province: '江苏省', lat: 32.1878, lon: 119.4250 },
                    { name: '淮安', province: '江苏省', lat: 33.5975, lon: 119.0213 },
                    { name: '连云港', province: '江苏省', lat: 34.5967, lon: 119.2216 },
                    { name: '宿迁', province: '江苏省', lat: 33.9631, lon: 118.2752 },
                    { name: '成都', province: '四川省', lat: 30.5728, lon: 104.0668 },
                    { name: '重庆', province: '重庆市', lat: 29.5630, lon: 106.5516 },
                    { name: '武汉', province: '湖北省', lat: 30.5928, lon: 114.3055 },
                    { name: '西安', province: '陕西省', lat: 34.3416, lon: 108.9398 },
                    { name: '天津', province: '天津市', lat: 39.3434, lon: 117.3616 },
                    { name: '长沙', province: '湖南省', lat: 28.2282, lon: 112.9388 },
                    { name: '郑州', province: '河南省', lat: 34.7466, lon: 113.6254 },
                    { name: '青岛', province: '山东省', lat: 36.0671, lon: 120.3826 },
                    { name: '济南', province: '山东省', lat: 36.6512, lon: 117.1201 },
                    { name: '厦门', province: '福建省', lat: 24.4798, lon: 118.0894 },
                    { name: '福州', province: '福建省', lat: 26.0745, lon: 119.2965 },
                    { name: '合肥', province: '安徽省', lat: 31.8206, lon: 117.2272 },
                    { name: '南昌', province: '江西省', lat: 28.6820, lon: 115.8579 },
                    { name: '昆明', province: '云南省', lat: 24.8801, lon: 102.8329 },
                    { name: '贵阳', province: '贵州省', lat: 26.6477, lon: 106.6302 },
                    { name: '南宁', province: '广西壮族自治区', lat: 22.8170, lon: 108.3665 },
                    { name: '海口', province: '海南省', lat: 20.0444, lon: 110.1999 },
                    { name: '三亚', province: '海南省', lat: 18.2528, lon: 109.5119 },
                    { name: '哈尔滨', province: '黑龙江省', lat: 45.8038, lon: 126.5349 },
                    { name: '长春', province: '吉林省', lat: 43.8171, lon: 125.3235 },
                    { name: '沈阳', province: '辽宁省', lat: 41.8057, lon: 123.4315 },
                    { name: '大连', province: '辽宁省', lat: 38.9140, lon: 121.6147 },
                    { name: '石家庄', province: '河北省', lat: 38.0428, lon: 114.5149 },
                    { name: '太原', province: '山西省', lat: 37.8706, lon: 112.5489 },
                    { name: '呼和浩特', province: '内蒙古自治区', lat: 40.8414, lon: 111.7519 },
                    { name: '兰州', province: '甘肃省', lat: 36.0611, lon: 103.8343 },
                    { name: '西宁', province: '青海省', lat: 36.6171, lon: 101.7782 },
                    { name: '银川', province: '宁夏回族自治区', lat: 38.4872, lon: 106.2309 },
                    { name: '乌鲁木齐', province: '新疆维吾尔自治区', lat: 43.8256, lon: 87.6168 },
                    { name: '拉萨', province: '西藏自治区', lat: 29.6500, lon: 91.1000 },
                    { name: '香港', province: '香港特别行政区', lat: 22.3193, lon: 114.1694 },
                    { name: '澳门', province: '澳门特别行政区', lat: 22.1987, lon: 113.5439 },
                    { name: '台北', province: '台湾省', lat: 25.0330, lon: 121.5654 }
                ];

                const HOLIDAY_DATA_2026 = [
                    { date: '2026-01-01', name: '元旦', type: 1, rest: 1 },
                    { date: '2026-01-02', name: '元旦', type: 1, rest: 1 },
                    { date: '2026-01-03', name: '元旦', type: 1, rest: 1 },
                    { date: '2026-01-04', name: '元旦调休', type: 3, rest: 0 },
                    { date: '2026-02-14', name: '春节调休', type: 3, rest: 0 },
                    { date: '2026-02-15', name: '春节', type: 1, rest: 1 },
                    { date: '2026-02-16', name: '春节', type: 1, rest: 1 },
                    { date: '2026-02-17', name: '春节', type: 1, rest: 1 },
                    { date: '2026-02-18', name: '春节', type: 1, rest: 1 },
                    { date: '2026-02-19', name: '春节', type: 1, rest: 1 },
                    { date: '2026-02-20', name: '春节', type: 1, rest: 1 },
                    { date: '2026-02-21', name: '春节', type: 1, rest: 1 },
                    { date: '2026-02-22', name: '春节', type: 1, rest: 1 },
                    { date: '2026-02-23', name: '春节', type: 1, rest: 1 },
                    { date: '2026-02-28', name: '春节调休', type: 3, rest: 0 },
                    { date: '2026-04-04', name: '清明节', type: 1, rest: 1 },
                    { date: '2026-04-05', name: '清明节', type: 1, rest: 1 },
                    { date: '2026-04-06', name: '清明节', type: 1, rest: 1 },
                    { date: '2026-05-01', name: '劳动节', type: 1, rest: 1 },
                    { date: '2026-05-02', name: '劳动节', type: 1, rest: 1 },
                    { date: '2026-05-03', name: '劳动节', type: 1, rest: 1 },
                    { date: '2026-05-04', name: '劳动节', type: 1, rest: 1 },
                    { date: '2026-05-05', name: '劳动节', type: 1, rest: 1 },
                    { date: '2026-05-09', name: '劳动节调休', type: 3, rest: 0 },
                    { date: '2026-06-19', name: '端午节', type: 1, rest: 1 },
                    { date: '2026-06-20', name: '端午节', type: 1, rest: 1 },
                    { date: '2026-06-21', name: '端午节', type: 1, rest: 1 },
                    { date: '2026-09-20', name: '中秋节调休', type: 3, rest: 0 },
                    { date: '2026-09-25', name: '中秋节', type: 1, rest: 1 },
                    { date: '2026-09-26', name: '中秋节', type: 1, rest: 1 },
                    { date: '2026-09-27', name: '中秋节', type: 1, rest: 1 },
                    { date: '2026-10-01', name: '国庆节', type: 1, rest: 1 },
                    { date: '2026-10-02', name: '国庆节', type: 1, rest: 1 },
                    { date: '2026-10-03', name: '国庆节', type: 1, rest: 1 },
                    { date: '2026-10-04', name: '国庆节', type: 1, rest: 1 },
                    { date: '2026-10-05', name: '国庆节', type: 1, rest: 1 },
                    { date: '2026-10-06', name: '国庆节', type: 1, rest: 1 },
                    { date: '2026-10-07', name: '国庆节', type: 1, rest: 1 },
                    { date: '2026-10-10', name: '国庆节调休', type: 3, rest: 0 }
                ];

                const HOLIDAY_DATA_2027 = [
                    { date: '2027-01-01', name: '元旦', type: 1, rest: 1 },
                    { date: '2027-01-02', name: '元旦', type: 1, rest: 1 },
                    { date: '2027-01-03', name: '元旦', type: 1, rest: 1 },
                    { date: '2027-02-05', name: '除夕', type: 1, rest: 1 },
                    { date: '2027-02-06', name: '春节', type: 1, rest: 1 },
                    { date: '2027-02-07', name: '春节', type: 1, rest: 1 },
                    { date: '2027-02-08', name: '春节', type: 1, rest: 1 },
                    { date: '2027-02-09', name: '春节', type: 1, rest: 1 },
                    { date: '2027-02-10', name: '春节', type: 1, rest: 1 },
                    { date: '2027-02-11', name: '春节', type: 1, rest: 1 },
                    { date: '2027-02-12', name: '春节', type: 1, rest: 1 },
                    { date: '2027-02-13', name: '春节', type: 1, rest: 1 },
                    { date: '2027-02-14', name: '春节调休', type: 3, rest: 0 },
                    { date: '2027-02-28', name: '春节调休', type: 3, rest: 0 },
                    { date: '2027-04-03', name: '清明节', type: 1, rest: 1 },
                    { date: '2027-04-04', name: '清明节', type: 1, rest: 1 },
                    { date: '2027-04-05', name: '清明节', type: 1, rest: 1 },
                    { date: '2027-05-01', name: '劳动节', type: 1, rest: 1 },
                    { date: '2027-05-02', name: '劳动节', type: 1, rest: 1 },
                    { date: '2027-05-03', name: '劳动节', type: 1, rest: 1 },
                    { date: '2027-05-04', name: '劳动节', type: 1, rest: 1 },
                    { date: '2027-05-05', name: '劳动节', type: 1, rest: 1 },
                    { date: '2027-05-08', name: '劳动节调休', type: 3, rest: 0 },
                    { date: '2027-06-09', name: '端午节', type: 1, rest: 1 },
                    { date: '2027-09-15', name: '中秋节', type: 1, rest: 1 },
                    { date: '2027-09-26', name: '国庆节调休', type: 3, rest: 0 },
                    { date: '2027-10-01', name: '国庆节', type: 1, rest: 1 },
                    { date: '2027-10-02', name: '国庆节', type: 1, rest: 1 },
                    { date: '2027-10-03', name: '国庆节', type: 1, rest: 1 },
                    { date: '2027-10-04', name: '国庆节', type: 1, rest: 1 },
                    { date: '2027-10-05', name: '国庆节', type: 1, rest: 1 },
                    { date: '2027-10-06', name: '国庆节', type: 1, rest: 1 },
                    { date: '2027-10-07', name: '国庆节', type: 1, rest: 1 },
                    { date: '2027-10-09', name: '国庆节调休', type: 3, rest: 0 }
                ];

                const ALL_HOLIDAYS = HOLIDAY_DATA_2026.concat(HOLIDAY_DATA_2027);
                const HOLIDAY_MAP = new Map();
                ALL_HOLIDAYS.forEach(function(item) {
                    HOLIDAY_MAP.set(item.date, item);
                });

                function getHolidayInfo(date) {
                    var year = date.getFullYear();
                    var month = String(date.getMonth() + 1).padStart(2, '0');
                    var day = String(date.getDate()).padStart(2, '0');
                    var dateStr = year + '-' + month + '-' + day;

                    if (year >= 2026 && year <= 2027 && HOLIDAY_MAP.has(dateStr)) {
                        return HOLIDAY_MAP.get(dateStr);
                    }

                    var dow = date.getDay();
                    if (dow === 0 || dow === 6) {
                        return { date: dateStr, name: '周末', type: 2, rest: 1 };
                    }

                    return { date: dateStr, name: '工作日', type: 0, rest: 0 };
                }

                function getFestivalName(date) {
                    if (typeof Solar === 'undefined') return '';
                    try {
                        var solar = Solar.fromDate(date);
                        var lunar = solar.getLunar();
                        var jieQi = lunar.getJieQi();
                        if (jieQi) return jieQi;
                        var festivals = lunar.getFestivals();
                        if (festivals && festivals.length > 0) return festivals[0];
                        var otherFestivals = lunar.getOtherFestivals();
                        if (otherFestivals && otherFestivals.length > 0) return otherFestivals[0];
                        return '';
                    } catch (e) {
                        return '';
                    }
                }

                // ---------- 逆地理编码：街道级（第 19 节再升级到道路级） ----------
                // 两个免密钥源并行，取「最细一级」的结果：
                //   Nominatim (OSM) → road 字段直接就是路名，且简体中文
                //   BigDataCloud    → administrative / informative 里也有路名，
                //                     原代码只取了 [2]（市）所以丢了，这里从最细往上扫
                // 四段式：道路 → 街区/街道 → 区县 → 市；道路优先，用户要看到「某某路」。
                // 500m 精度下（见第 23 节）这条路名才是可信的，1~3km 的基站定位会指到隔壁。
                function geoPick() {
                    for (var i = 0; i < arguments.length; i++) {
                        var v = arguments[i];
                        if (typeof v === 'string' && v.trim()) return v.trim();
                    }
                    return '';
                }

                function geoClean(s) {
                    s = (s || '').trim();
                    if (!s) return '';
                    // OSM 在国内常见的无效占位值
                    if (/^(市辖区|县|省直辖县级行政区划|直辖县级行政区划|未知)$/.test(s)) return '';
                    return s;
                }

                function buildPlace(road, town, village, district, city, province) {
                    road = geoClean(road);
                    town = geoClean(town);
                    village = geoClean(village);
                    district = geoClean(district);
                    city = geoClean(city);
                    province = geoClean(province);

                    // 同源去重：更细一级已经带上一级（或掐掉后缀后核心词相同）就只留细的，
                    // 否则位置行像复读：「文峰村 · 文峰镇」「南通市 · 江苏省 · 南通」
                    function dup(a, b) {
                        if (!a || !b) return false;
                        if (a.indexOf(b) >= 0 || b.indexOf(a) >= 0) return true;
                        var tail = /(特别行政区|自治区|自治州|自治县|自治旗|街道|社区|省|市|区|县|旗|镇|乡|村|路|街|道|巷|弄|里)$/;
                        var ac = a.replace(tail, ''), bc = b.replace(tail, '');
                        return ac.length >= 2 && bc.length >= 2 && (ac.indexOf(bc) >= 0 || bc.indexOf(ac) >= 0);
                    }
                    if (village && town && dup(village, town)) town = '';
                    if (town && district && dup(town, district)) district = '';
                    if (district && city && dup(district, city)) city = '';
                    if (city && province && dup(city, province)) province = '';

                    var short, level;
                    if (village) {
                        // 村 · 镇 —— 这就是「精确到村」那一档
                        var up1 = town || district || city;
                        short = up1 ? village + ' · ' + up1 : village;
                        level = 6;
                    } else if (town) {
                        // 镇 · 区县（没有区县退回市；省名对用户没意义）
                        var up2 = district || (/省$/.test(city) ? '' : city);
                        short = up2 ? town + ' · ' + up2 : town;
                        level = 5;
                    } else if (road) {
                        var up3 = district || (/省$/.test(city) ? '' : city);
                        short = up3 ? road + ' · ' + up3 : road;
                        level = 4;
                    } else if (district) {
                        short = district;
                        level = 3;
                    } else if (city) {
                        short = city;
                        level = 2;
                    } else {
                        short = '当前位置';
                        level = 1;
                    }
                    // 位置行只有约 11 个汉字：超长就退回最深一级，完整链条放进 title
                    if (short.length > 11 && (village || town)) short = village || town;
                    var full = [province, city, district, town, village, road].filter(Boolean).join(' · ') || short;
                    return {
                        short: short,
                        full: full,
                        displayName: short,
                        road: road,
                        town: town,
                        village: village,
                        district: district,
                        city: city,
                        province: province,
                        level: level
                    };
                }

                async function geoNominatim(lat, lon) {
                    var url = 'https://nominatim.openstreetmap.org/reverse?format=jsonv2&addressdetails=1&zoom=18' +
                        '&accept-language=zh-CN&lat=' + lat + '&lon=' + lon;
                    var res = await fetch(url, { signal: AbortSignal.timeout(3200) });
                    if (!res.ok) throw new Error('nominatim ' + res.status);
                    var data = await res.json();
                    var a = data.address || {};
                    // 国内 OSM 的 city 字段常常直接是「东城区 / 崇川区」，按后缀判断层级
                    var cityRaw = geoPick(a.city);
                    var cityIsDistrict = /(区|县|旗)$/.test(cityRaw);
                    // 道路名：road 系列为主；国内 OSM 有时只把路名放在 display_name 首段
                    var geoRoad = geoPick(a.road, a.pedestrian, a.footway, a.sidewalk, a.cycleway, a.living_street,
                                          a.residential, a.unclassified, a.service, a.path, a.steps, a.track);
                    if (!geoRoad) {
                        var head = String(data.display_name || '').split(',')[0].trim();
                        if (head.length <= 14 && /(路|街|大道|大街|巷|弄|里)$/.test(head)) geoRoad = head;
                    }
                    var r = buildPlace(
                        geoRoad,
                        geoPick(a.town, a.suburb, a.city_district),
                        geoPick(a.village, a.hamlet, a.neighbourhood, a.quarter),
                        geoPick(a.district, a.county, a.municipality, cityIsDistrict ? cityRaw : ''),
                        cityIsDistrict ? '' : cityRaw,
                        geoPick(a.state, a.province)
                    );
                    r.src = 'nominatim';
                    return r;
                }

                async function geoBigDataCloud(lat, lon) {
                    var url = 'https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=' + lat +
                        '&longitude=' + lon + '&localityLanguage=zh';
                    var res = await fetch(url, { signal: AbortSignal.timeout(3200) });
                    if (!res.ok) throw new Error('bdc ' + res.status);
                    var data = await res.json();
                    var adm = (data.localityInfo && data.localityInfo.administrative) || [];
                    var road = '', town = '', village = '', district = '', city = '', province = '';
                    // 从最细一级往上扫。BigDataCloud 的 adminLevel 在街道这层不稳
                    // （同一个市里 8/9 都出现过），所以先按名字后缀定性，再用 adminLevel 认区县：
                    //   10 腾飞社区 · 9 江海街道 · 8 文峰街道 · 6 崇川区 · 5 南通市 · 4 江苏省
                    for (var i = adm.length - 1; i >= 0; i--) {
                        var it = adm[i] || {};
                        var n = (it.name || '').trim();
                        if (!n) continue;
                        var lv = it.adminLevel || 0;
                        // 村/社区最细，先判：否则「xx镇」的规则会把「xx村」抢走
                        if (/(社区|村|嘎查|居委会)$/.test(n)) { if (!village) village = n; continue; }
                        if (/(街道|镇|乡|苏木)$/.test(n)) { if (!town) town = n; continue; }
                        if (/(路|街|大道|大街|巷|弄|里|胡同)$/.test(n)) { if (!road) road = n; continue; }
                        // 区县按 adminLevel=6 认，越靠上层越权威：
                        // 「南通经济技术开发区」这类占位会被真正的「崇川区」顶掉
                        if (lv === 6) { district = n; continue; }
                        if (lv === 5) { if (!city) city = n; continue; }
                        if (lv === 4) { if (!province) province = n; continue; }
                        if (!district && /(区|县|旗)$/.test(n)) { district = n; continue; }
                        if (!city && /市$/.test(n)) city = n;
                    }
                    if (!road) {
                        var inf = (data.localityInfo && data.localityInfo.informative) || [];
                        for (var k = 0; k < inf.length; k++) {
                            var it = inf[k] || {};
                            if (/(road|street|highway|route)/i.test(it.description || '') &&
                                /(路|街|大道|大街|巷|弄|里)$/.test(it.name || '')) { road = it.name; break; }
                        }
                    }
                    if (!district) district = data.locality || '';
                    if (!city) city = data.city || '';
                    if (!province) province = data.principalSubdivision || '';
                    var r = buildPlace(road, town, village, district, city, province);
                    r.src = 'bdc';
                    return r;
                }

                // v2：多了 road 字段，换 key 让旧的「只到街道」缓存失效
                var GEO_CACHE_KEY = STORAGE_PREFIX + 'geo_place_v2';

                function readGeoCache(lat, lon) {
                    try {
                        var raw = localStorage.getItem(GEO_CACHE_KEY);
                        if (!raw) return null;
                        var o = JSON.parse(raw);
                        if (!o || !o.d || !o.t) return null;
                        // 位置要「实时」：20 分钟就过期，不能像以前那样缓存 7 天
                        if (Date.now() - o.t > 20 * 60000) return null;
                        // 0.002° ≈ 220m：走出 250m 就算换了路段，必须重新解析，
                        // 否则人已经走到隔壁路，卡片还挂着上一条路名
                        if (Math.abs(o.lat - lat) > 0.002 || Math.abs(o.lon - lon) > 0.002) return null;
                        return o.d;
                    } catch (e) { return null; }
                }

                function writeGeoCache(lat, lon, d) {
                    try {
                        localStorage.setItem(GEO_CACHE_KEY, JSON.stringify({ t: Date.now(), lat: lat, lon: lon, d: d }));
                    } catch (e) {}
                }

                function pickBestPlace(list) {
                    var best = null;
                    for (var i = 0; i < list.length; i++) {
                        var c = list[i];
                        if (!c) continue;
                        if (!best) { best = c; continue; }
                        var cl = c.level || 0, bl = best.level || 0;
                        if (cl > bl) { best = c; continue; }
                        // 同级时优先 Nominatim：BigDataCloud 的中文常返回繁体
                        if (cl === bl && c.src === 'nominatim' && best.src !== 'nominatim') best = c;
                    }
                    return best;
                }

                // 单个请求套超时：超时就当没回来，不拖住整体
                function withTimeout(p, ms) {
                    return Promise.race([
                        p.then(function (v) { return v; }).catch(function () { return null; }),
                        new Promise(function (r) { setTimeout(function () { r(null); }, ms); })
                    ]);
                }

                async function fetchLocationDetails(lat, lon, force) {
                    // force=true 用于实时跟随：位置动了就别再吃缓存，直接重新解析
                    if (!force) {
                        var cached = readGeoCache(lat, lon);
                        if (cached) return cached;
                    }

                    var got = [];
                    function collect(p) {
                        return p.then(function (r) {
                            if (r && r.short) got.push(r);
                        }).catch(function () {});
                    }

                    // 两个源并行发出、并行等待：谁先回来都不浪费，取最细的那个
                    await Promise.all([
                        withTimeout(collect(geoNominatim(lat, lon)), 1500),
                        withTimeout(collect(geoBigDataCloud(lat, lon)), 3400)
                    ]);

                    var best = pickBestPlace(got);
                    if (!best) {
                        best = { short: '当前位置', full: '', displayName: '当前位置', road: '', town: '', village: '', district: '', city: '', province: '', level: 0 };
                    }
                    // 只缓存到街道级以上的结果：只拿到「区县」说明这次坐标太粗，
                    // 缓存下来会让后面更准的定位也被旧结果顶着
                    if (best.level >= 3) writeGeoCache(lat, lon, best);
                    return best;
                }

                // 要「500m 内落到具体某条路」就不能只取第一帧：首帧常是基站定位（1~3km）。
                // 改成 watchPosition 连续采样，取 accuracy 最小的一帧：
                //   ≤120m 直接收工（手机 GPS 的稳定精度，再等只是耗电）
                //   窗口到点还没收敛，就再补一轮（GPS 冷启动常要 10~20s）
                //   maximumAge:0 —— 缓存位置可能已经漂了，宁可多等两秒
                function geoWatchBest(passive, windowMs) {
                    return new Promise(function (resolve, reject) {
                        var best = null, done = false, wid = null, timer = null;
                        function kill() {
                            if (timer) { clearTimeout(timer); timer = null; }
                            try { if (wid !== null) navigator.geolocation.clearWatch(wid); } catch (e) {}
                            wid = null;
                        }
                        function settle(ok, val) {
                            if (done) return;
                            done = true; kill();
                            if (ok) resolve(val); else reject(val);
                        }
                        try {
                            wid = navigator.geolocation.watchPosition(
                                function (pos) {
                                    if (!pos || !pos.coords) return;
                                    if (!best || pos.coords.accuracy < best.coords.accuracy) best = pos;
                                    // 120m 已经远好于 500m 目标，够判定到脚下这条路，没必要再等（省电也省时）
                                    if (best.coords.accuracy <= 120) settle(true, best);
                                },
                                function (err) {
                                    // 已经拿到过定位就先用着，别因为后续报错丢掉结果
                                    if (best) settle(true, best); else settle(false, err);
                                },
                                {
                                    enableHighAccuracy: !passive,
                                    maximumAge: 0,
                                    timeout: passive ? 8000 : 12000
                                }
                            );
                        } catch (e) { settle(false, e); return; }
                        // 采样窗口到点就用手上最准的那帧
                        timer = setTimeout(function () {
                            if (best) settle(true, best); else settle(false, new Error('geo-timeout'));
                        }, windowMs || (passive ? 6000 : 15000));
                    });
                }

                // 目标：水平精度 ≤ 500m —— 只有落在 500m 内，反查出来的路名才是脚下这条。
                // 第一轮不够准就再等一轮；两轮都不够也照用最好的那帧，空白定位更糟。
                function getPositionAccurate() {
                    if (!navigator.geolocation) return Promise.reject(new Error('unsupported'));
                    return geoWatchBest(false, 15000).then(function (first) {
                        geoAccuracy = (first && first.coords && first.coords.accuracy) || 0;
                        if (geoAccuracy <= 500) return first;
                        return geoWatchBest(false, 10000).then(function (second) {
                            if (!second || !second.coords) return first;
                            if (second.coords.accuracy >= geoAccuracy) return first;
                            geoAccuracy = second.coords.accuracy;
                            return second;
                        }, function () { return first; });
                    }).catch(function () {
                        // 高精度彻底拿不到（室内/拒绝/无 GPS）才退到联网粗定位，至少不空着
                        return geoWatchBest(true, 6000).then(function (p) {
                            geoAccuracy = (p && p.coords && p.coords.accuracy) || 0;
                            return p;
                        });
                    });
                }

                /* ------------------------------------------------------------------
                   实时跟随｜位置变了才刷新，不是定时无脑打接口
                   - 位移 > max(250m, 自身误差×1.5) 才算真的动了（静置时 GPS 也会漂几十米）
                   - 精度 > 900m 的帧直接丢：多半是基站兜底，会把路名指到隔壁街
                   - 25 秒内不重复反查，走动时也不会把两个逆地理接口打爆
                   - 只有跨了 5km 才重拉天气；平常换条路只更新文字，省流量也省电
                   - 页面切后台自动停监停，回到前台再续上
                   ------------------------------------------------------------------ */
                var geoAccuracy = 0;      // 最近一次定位的水平精度（米）
                var geoFollow = { wid: null, tid: null, busy: false, lat: null, lon: null, at: 0 };
                var geoWeatherAt = { lat: DEFAULT_LAT, lon: DEFAULT_LON };

                function geoDistance(lat1, lon1, lat2, lon2) {
                    var R = 6371000, rad = Math.PI / 180;
                    var dLat = (lat2 - lat1) * rad, dLon = (lon2 - lon1) * rad;
                    var s = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
                            Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
                    return 2 * R * Math.asin(Math.sqrt(s));
                }

                // 位置行先淡下去再换字，直接替换会显得突兀
                function setLocationText(text, full) {
                    var el = document.getElementById('weatherLocation');
                    if (!el || !text) return;
                    el.classList.add('loc-updating');
                    setTimeout(function () {
                        el.textContent = text;
                        el.title = (full || '') + (geoAccuracy ? ' · 精度 ' + Math.round(geoAccuracy) + 'm' : '');
                        el.classList.remove('loc-updating');
                    }, 200);
                }

                function geoFollowRefresh(lat, lon) {
                    if (Date.now() - geoFollow.at < 25000) return;      // 25s 内不重复反查
                    geoFollow.at = Date.now();
                    fetchLocationDetails(lat, lon, true).then(function (d) {
                        if (isManualCity || !d || !d.short) return;
                        if (d.short !== currentCity) {
                            currentCity = d.short;
                            currentLat = lat;
                            currentLon = lon;
                            setLocationText(d.short, d.full);
                        }
                        // 跨城/跨区才重拉天气，否则一天走动几十次会把接口打爆
                        if (geoDistance(geoWeatherAt.lat, geoWeatherAt.lon, lat, lon) > 5000) {
                            geoWeatherAt = { lat: lat, lon: lon };
                            fetchWeather(lat, lon, d);
                        }
                    }).catch(function () {});
                }

                /* 定位跟随｜低频粗探 + 按需高精度
                   ------------------------------------------------------------------
                   enableHighAccuracy 的 watchPosition 会一直把 GPS 芯片拉起，
                   屏幕常亮时等于全程开着导航 —— 这是「放着不动过一会儿就烫」的
                   第一大来源（浏览器不会因为位置没变就停掉 GPS，它只是重复回调）。
                   现在的做法：
                     · 每 90 秒一次 getCurrentPosition(enableHighAccuracy:false)，
                       走基站 / Wi-Fi，静止时功耗几乎为零，不碰 GPS
                     · 粗定位报出「移动超过阈值」才升级一次高精度采样（geoWatchBest）
                     · 阈值跟着粗定位自身误差放大，Wi-Fi 漂移 1km 骗不起 GPS
                     · 路名仍然由高精度坐标反查，显示精度不变
                   ------------------------------------------------------------------ */
                function startGeoFollow() {
                    if (geoFollow.tid !== null || isManualCity) return;
                    if (!navigator.geolocation) return;

                    function probe() {
                        if (document.hidden || isManualCity) return;
                        navigator.geolocation.getCurrentPosition(function (pos) {
                            if (!pos || !pos.coords) return;
                            var la = pos.coords.latitude, lo = pos.coords.longitude;
                            var acc = pos.coords.accuracy || 0;
                            if (acc > 3000) return;                    // 粗到没法用
                            if (geoFollow.lat === null) { geoFollow.lat = la; geoFollow.lon = lo; return; }
                            var moved = geoDistance(geoFollow.lat, geoFollow.lon, la, lo);
                            // 误差 800m 就要求真的移动 800m 才算动了，避免站着不动被漂移刷屏
                            var thr = Math.max(600, Math.min(acc, 1800));
                            if (moved < thr || geoFollow.busy) return;
                            geoFollow.busy = true;
                            geoWatchBest(false, 8000).then(function (best) {
                                geoFollow.busy = false;
                                if (!best || !best.coords) return;
                                if ((best.coords.accuracy || 9999) > 900) {
                                    geoFollow.lat = la; geoFollow.lon = lo;   // 这轮没拿到好的，下次再试
                                    return;
                                }
                                geoFollow.lat = best.coords.latitude;
                                geoFollow.lon = best.coords.longitude;
                                geoAccuracy = best.coords.accuracy || 0;
                                geoFollowRefresh(geoFollow.lat, geoFollow.lon);
                            }).catch(function () { geoFollow.busy = false; });
                        }, function () {}, {
                            enableHighAccuracy: false,     // 关键：粗探不启动 GPS
                            maximumAge: 90000,
                            timeout: 15000
                        });
                    }

                    probe();
                    geoFollow.tid = setInterval(probe, 90000);
                }

                function stopGeoFollow() {
                    if (geoFollow.tid !== null) { clearInterval(geoFollow.tid); geoFollow.tid = null; }
                    if (geoFollow.wid !== null) {
                        try { navigator.geolocation.clearWatch(geoFollow.wid); } catch (e) {}
                        geoFollow.wid = null;
                    }
                }

                // 切后台就停（长时间开着 GPS 最费电），回前台再跟上
                document.addEventListener('visibilitychange', function () {
                    if (document.hidden) stopGeoFollow();
                    else if (!isManualCity) startGeoFollow();
                });

                /* ------------------------------------------------------------------
                   空气质量｜Open-Meteo air-quality（与主天气同源，不用另配 key）
                   独立请求、独立失败：拿不到就整条隐藏，绝不拖累天气本身。
                   us_aqi 的 0~500 分档正好对应国内习惯的六档，直接用。
                   ------------------------------------------------------------------ */
                function aqiLevel(aqi) {
                    if (!(aqi >= 0)) return { lv: 0, text: '' };
                    if (aqi <= 50) return { lv: 1, text: '优' };
                    if (aqi <= 100) return { lv: 2, text: '良' };
                    if (aqi <= 150) return { lv: 3, text: '轻度污染' };
                    if (aqi <= 200) return { lv: 4, text: '中度污染' };
                    if (aqi <= 300) return { lv: 5, text: '重度污染' };
                    return { lv: 6, text: '严重污染' };
                }

                async function fetchAqi(lat, lon) {
                    try {
                        var u = 'https://air-quality-api.open-meteo.com/v1/air-quality' +
                            '?latitude=' + lat + '&longitude=' + lon +
                            '&current=us_aqi,pm2_5,pm10&timezone=auto';
                        var r = await fetch(u, { signal: AbortSignal.timeout(6000) });
                        if (!r.ok) throw new Error('HTTP ' + r.status);
                        var j = await r.json();
                        var c = (j && j.current) || {};
                        var v = c.us_aqi;
                        if (v === undefined || v === null || isNaN(v)) return;
                        window.__aqi = {
                            aqi: Math.round(v),
                            pm25: (c.pm2_5 === undefined || c.pm2_5 === null) ? null : Math.round(c.pm2_5),
                            pm10: (c.pm10 === undefined || c.pm10 === null) ? null : Math.round(c.pm10),
                            at: Date.now()
                        };
                        paintAqi();
                    } catch (e) {
                        // 静默失败：空气质量是加分项，不该在页面上留一条错误
                    }
                }

                function paintAqi() {
                    // 霾那层吃 PM2.5：空气质量和天气是并行拉的，谁后到就由谁补算一次
                    try { wxFx.refresh(); } catch (eR) { }
                    var slot = document.getElementById('wxAqiSlot');
                    var a = window.__aqi;
                    if (!slot) return;              // 面板还没渲染过，等 renderWxNow 补画
                    if (!a || !(a.aqi >= 0)) { slot.classList.add('off'); return; }
                    var lv = aqiLevel(a.aqi);
                    var pm = [];
                    if (a.pm25 !== null) pm.push('PM2.5 ' + a.pm25);
                    if (a.pm10 !== null) pm.push('PM10 ' + a.pm10);
                    slot.classList.remove('off');
                    slot.setAttribute('data-lv', String(lv.lv));
                    slot.innerHTML =
                        '<span class="aqi-dot"></span>' +
                        '<span class="aqi-key">空气质量</span>' +
                        '<b class="aqi-val">' + a.aqi + '</b>' +
                        '<span class="aqi-lv">' + lv.text + '</span>' +
                        (pm.length ? '<span class="aqi-pm">' + pm.join(' · ') + '</span>' : '');
                }

                /* 天气数据落地：成功时把整份 Open-Meteo 响应存进 localStorage；
                   断网或接口超时时，用上次那份把整张卡填回去，描述后标「离线」。
                   之前失败只把描述改成「获取失败」，别的数字停在上一轮的值，
                   看上去像一张坏掉的卡，而不是「暂时连不上」。 */
                var WX_CACHE_KEY = 'wx_last_ok';

                function saveWeatherCache(lat, lon, cityName, data) {
                    try {
                        localStorage.setItem(WX_CACHE_KEY, JSON.stringify({
                            ts: Date.now(), lat: lat, lon: lon,
                            city: cityName || null, data: data
                        }));
                    } catch (e) { }   // 配额满 / 隐私模式，静默
                }

                function readWeatherCache(maxAgeMs) {
                    try {
                        var raw = localStorage.getItem(WX_CACHE_KEY);
                        if (!raw) return null;
                        var c = JSON.parse(raw);
                        if (!c || !c.ts || !c.data || !c.data.current) return null;
                        if (maxAgeMs && Date.now() - c.ts > maxAgeMs) return null;
                        return c;
                    } catch (e) { return null; }
                }

                function staleLabel(ms) {
                    var m = Math.round(ms / 60000);
                    if (m < 1) return '刚刚';
                    if (m < 60) return m + ' 分钟前';
                    var h = Math.round(m / 60);
                    if (h < 24) return h + ' 小时前';
                    return Math.round(h / 24) + ' 天前';
                }

                /* 超过一天的数据不再拿来充数：隔夜降温 10 度，
                   显示「昨天 22°」比显示「获取失败」更误导。 */
                function restoreWeatherFromCache() {
                    var c = readWeatherCache(26 * 3600 * 1000);
                    if (!c) return false;
                    applyWeather(c.data, c.city, Date.now() - c.ts);
                    return true;
                }

                async function fetchWeather(lat, lon, cityName) {
                    try {
                        // 空气质量走另一个域名，和主天气并行拉，不 await：天气该多快还是多快
                        fetchAqi(lat, lon);
                        const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,relative_humidity_2m,apparent_temperature,wind_speed_10m,wind_direction_10m,surface_pressure,visibility,is_day,weather_code,precipitation,cloud_cover&minutely_15=precipitation,weather_code&hourly=temperature_2m,precipitation_probability,precipitation,weather_code,is_day&daily=weathercode,temperature_2m_max,temperature_2m_min,precipitation_probability_max,uv_index_max,sunrise,sunset&timezone=auto&forecast_days=7&forecast_hours=26`;
                        const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
                        if (!res.ok) throw new Error('HTTP ' + res.status);
                        const data = await res.json();
                        const cur = data.current || {};
                        if (cur.temperature_2m === undefined) throw new Error('no current data');

                        saveWeatherCache(lat, lon, cityName, data);
                        applyWeather(data, cityName, 0);
                    } catch (e) {
                        console.warn('天气获取失败:', e);
                        if (restoreWeatherFromCache()) return;
                        document.getElementById('weatherDesc').textContent = '获取失败';
                        document.getElementById('weatherMaxTemp').textContent = '--°';
                        document.getElementById('weatherMinTemp').textContent = '--°';
                    }
                }

                /* 拿到一份 Open-Meteo 响应之后的全部渲染。
                   staleMs > 0 表示这份是缓存，界面上要标「离线」。 */
                function applyWeather(data, cityName, staleMs) {
                    try {
                        const cur = data.current || {};
                        const cw = {
                            temperature: cur.temperature_2m,
                            weathercode: cur.weather_code,
                            is_day: cur.is_day
                        };
                        const code = cw.weathercode;
                        const iconClass = WEATHER_ICON_MAP[code] || 'fa-sun';
                        const desc = WEATHER_DESC_MAP[code] || '未知';
                        const temp = Math.round(cw.temperature);
                        // 缓存一份给 7 天面板用
                        window.__wxData = {
                            daily: data.daily || null,
                            hourly: data.hourly || null,
                            ct: cur.time || '',
                            temp: temp,
                            desc: desc,
                            icon: iconClass,
                            city: (cityName && cityName.short) || cityName || '当前位置'
                        };

                        // 夜间把右上角图标换成月亮系，卡片同时加 .night
                        var isNight = (cur.is_day === 0);
                        var iconShow = iconClass;
                        if (isNight) {
                            if (code === 0 || code === 1) iconShow = 'fa-moon';
                            else if (code === 2) iconShow = 'fa-cloud-moon';
                            else if (code === 3) iconShow = 'fa-cloud';
                            else if (code >= 51 && code <= 67) iconShow = 'fa-cloud-moon-rain';
                            else if (code >= 71 && code <= 77) iconShow = 'fa-snowflake';
                            else if (code >= 80 && code <= 82) iconShow = 'fa-cloud-moon-rain';
                            else if (code >= 95) iconShow = 'fa-cloud-bolt';
                        }
                        var wxEl = document.getElementById('weatherWidget');
                        if (wxEl) wxEl.classList.toggle('night', isNight);
                        document.getElementById('weatherIcon').innerHTML = '<i class="fa-solid ' + iconShow + '"></i>';
                        document.getElementById('weatherTemp').textContent = temp + '°C';
                        document.getElementById('weatherDesc').textContent = staleMs ? desc + ' · 离线' : desc;
                        var locEl = document.getElementById('weatherLocation');
                        var locShort = (cityName && cityName.short) || cityName || '当前位置';
                        var locFull = (cityName && cityName.full) || '';
                        locEl.textContent = locShort;
                        // 手动选城时没有 full，清掉上一次自动定位留下的 title；
                        // 自动定位把水平精度也挂上去，长按能看到是不是真的进了 500m
                        locEl.title = (locFull || '') +
                            (!isManualCity && geoAccuracy ? ' · 精度 ' + Math.round(geoAccuracy) + 'm' : '');

                        let maxTemp = '--', minTemp = '--';
                        if (data.daily && data.daily.temperature_2m_max && data.daily.temperature_2m_max.length > 0) {
                            maxTemp = Math.round(data.daily.temperature_2m_max[0]);
                        }
                        if (data.daily && data.daily.temperature_2m_min && data.daily.temperature_2m_min.length > 0) {
                            minTemp = Math.round(data.daily.temperature_2m_min[0]);
                        }
                        document.getElementById('weatherMaxTemp').textContent = maxTemp + '°';
                        document.getElementById('weatherMinTemp').textContent = minTemp + '°';

                        // ---- 实时细项：体感 / 湿度 / 紫外线 / 能见度 / 风 / 气压 / 日出日落 ----
                        function wxSet(id, v) {
                            var el = document.getElementById(id);
                            if (el) el.textContent = v;
                        }
                        var hum = cur.relative_humidity_2m;
                        var feels = cur.apparent_temperature;
                        var press = cur.surface_pressure;
                        var wspd = cur.wind_speed_10m;
                        var wdeg = cur.wind_direction_10m;
                        var vis = cur.visibility;
                        var daily = data.daily || {};
                        var uv = daily.uv_index_max ? daily.uv_index_max[0] : null;

                        wxSet('wxFeels', (feels === undefined || feels === null) ? '--' : Math.round(feels) + '°');
                        wxSet('wxHumidity', (hum === undefined || hum === null) ? '--' : Math.round(hum) + '%');
                        wxSet('wxUv', (uv === undefined || uv === null) ? '--' : (Math.round(uv * 10) / 10));
                        wxSet('wxUvLv', uvLevel(uv));
                        // 紫外线等级分档挂 data-lv，卡片和弹层的等级字都能上语义色
                        var uvLvEl = document.getElementById('wxUvLv');
                        if (uvLvEl) {
                            var uvn = (uv === undefined || uv === null || isNaN(uv)) ? NaN : Number(uv);
                            uvLvEl.setAttribute('data-lv', isNaN(uvn) ? '' :
                                (uvn < 3 ? 'low' : uvn < 6 ? 'mid' : uvn < 8 ? 'high' :
                                 uvn < 11 ? 'vh' : 'ex'));
                        }
                        // 能见度（接口给米）：<10km 保留 1 位小数，≥10km 取整
                        var visText = '--';
                        if (vis !== undefined && vis !== null && !isNaN(vis)) {
                            var vkm = vis / 1000;
                            visText = (vkm >= 10 ? Math.round(vkm) : Math.round(vkm * 10) / 10) + 'km';
                        }
                        wxSet('wxVisibility', visText);
                        wxSet('wxWind', (wdeg === undefined || wdeg === null) ? '--' :
                              degToWindDirection(wdeg).replace('风', '') + ' ' + windToBf(wspd) + '级');
                        wxSet('wxPressure', (press === undefined || press === null) ? '--' :
                              Math.round(press) + ' hPa');
                        wxSet('wxSunrise', fmtHourMin(daily.sunrise ? daily.sunrise[0] : ''));
                        wxSet('wxSunset', fmtHourMin(daily.sunset ? daily.sunset[0] : ''));

                        // 日出→日落 的当日进度：光点落在当前时间的位置
                        var sunPct = null;
                        try {
                            var srIso = daily.sunrise ? daily.sunrise[0] : null;
                            var ssIso = daily.sunset ? daily.sunset[0] : null;
                            if (srIso && ssIso) {
                                var t0 = new Date(srIso).getTime();
                                var t1 = new Date(ssIso).getTime();
                                if (t1 > t0) {
                                    var pg = (Date.now() - t0) / (t1 - t0);
                                    pg = Math.max(0, Math.min(1, pg));
                                    sunPct = pg;
                                    var ln = document.querySelector('.wx-sun-line');
                                    if (ln) ln.style.setProperty('--p', (pg * 100).toFixed(1) + '%');
                                }
                            }
                        } catch (e3) { console.warn('日出进度计算失败:', e3); }

                        // 7 天面板的「实时」页复用这一份数据：直接从刚写好的 DOM 取值，
                        // 免得再算一遍格式（风向/风力/能见度/紫外线等级各有各的写法）
                        if (window.__wxData) {
                            var wxTxt = function (id) {
                                var el = document.getElementById(id);
                                return el ? el.textContent : '--';
                            };
                            window.__wxData.now = {
                                feels: wxTxt('wxFeels'),
                                hum: wxTxt('wxHumidity'),
                                wind: wxTxt('wxWind'),
                                press: wxTxt('wxPressure'),
                                vis: wxTxt('wxVisibility'),
                                uv: wxTxt('wxUv'),
                                uvLv: wxTxt('wxUvLv'),
                                sunrise: wxTxt('wxSunrise'),
                                sunset: wxTxt('wxSunset'),
                                sunPct: sunPct
                            };
                            window.__wxData.max = maxTemp;
                            window.__wxData.min = minTemp;
                            window.__wxData.at = Date.now();
                            // 日出日落刚拿到：auto 模式立刻校正一次
                            // （首屏防闪那一步只能先按系统偏好上色，这里才是真正的"按日照"）
                            if (THEME_MODE === 'auto') applyThemeMode('auto', false);
                        }

                        // ---- 全页天气氛围：日光 / 雨 / 雪 / 雷电 / 雾 / 霾（§34）----
                        // 放最后：数据都解析完了再一次算完，避免图层先亮后改的闪烁
                        /* §40 15 分钟粒度前瞻。
                           current 的 weather_code 是按刻给的，雨已经飘起来了它还写着「阴」；
                           Open-Meteo 的 current 常比实况慢 15~45 分钟，所以往后看 4 格（1 小时），
                           命中雨/雪就先把特效开起来。越远的窗雨势按比例收，
                           观感是「雨正在到」而不是「突然下大」。
                           没这一步的话，雨得等 current 自己更新，最快也要到下一个整刻 */
                        let fxCode = code, fxPrecip = Number(cur.precipitation) || 0;
                        const isWetCode = (c) =>
                            (c >= 51 && c <= 67) || (c >= 71 && c <= 77) || (c >= 80 && c <= 86) || c >= 95;
                        /* 只有 current 还不是雨雪时，前瞻才有意义。
                           否则正在下的小雨会被未来的毛毛雨格「改小」——
                           明明在下的是 61/1.2，前瞻命中 51/0.35 反而降到最淡一档，
                           看起来就是「雨突然变没了」。 */
                        try {
                            const m15 = data.minutely_15;
                            if (!isWetCode(code) && m15 && m15.time && m15.time.length && m15.weather_code) {
                                const nowKey = (cur.time || '').slice(0, 16);
                                let ix = m15.time.indexOf(nowKey);
                                if (ix < 0) {                       // current 落在网格外：取最后一个不晚于它的窗
                                    for (let mi = 0; mi < m15.time.length; mi++) {
                                        if (m15.time[mi].slice(0, 16) <= nowKey) ix = mi; else break;
                                    }
                                }
                                // 提前量 vs 雨势：0 格满额，往后逐格收
                                const AHEAD = [1, 0.8, 0.55, 0.35];
                                for (let k = 0; k < AHEAD.length && ix >= 0; k++) {
                                    const j = ix + k;
                                    if (j >= m15.time.length) break;
                                    const c15 = m15.weather_code[j];
                                    const p15 = Number(m15.precipitation[j]) || 0;
                                    if (isWetCode(c15) && p15 >= 0.05) {
                                        // 相邻两格雨只会越来越近，取最靠前的那次命中
                                        fxCode = c15;
                                        fxPrecip = p15 * AHEAD[k];
                                        break;
                                    }
                                }
                            }
                        } catch (eM15) { }
                        try {
                            wxFx.apply({
                                code: fxCode,
                                precip: fxPrecip,
                                isDay: cur.is_day,
                                vis: vis,
                                cloud: cur.cloud_cover,
                                wind: wspd,
                                uv: uv,
                                sunPct: sunPct,
                                pm25: window.__aqi ? window.__aqi.pm25 : null
                            });
                        } catch (eFx) { console.warn('天气氛围渲染失败:', eFx); }

                        /* 面板开着的时候，数据一到就重画一次：
                           自动刷新（10 分钟）、回到当前位置、切城市都会走到这里，
                           不然面板上的城市名和温度会停在打开那一刻 */
                        try {
                            if (weatherSheetOverlay && weatherSheetOverlay.classList.contains('show')) {
                                renderWeatherSheet();
                            }
                        } catch (eRs) { }

                        /* 离线标记：整卡降一点饱和度 + 长按看时间，不改布局 */
                        try {
                            var wxs = document.getElementById('weatherWidget');
                            if (wxs) {
                                wxs.classList.toggle('wx-stale', !!staleMs);
                                if (staleMs) wxs.setAttribute('title', '离线数据 · ' + staleLabel(staleMs));
                                else wxs.removeAttribute('title');
                            }
                        } catch (eWs) { }
                    } catch (eR) {
                        console.warn('天气渲染失败:', eR);
                    }
                }

                function locateAndFetchWeather() {
                    const locEl = document.getElementById('weatherLocation');
                    const descEl = document.getElementById('weatherDesc');

                    if (isManualCity) {
                        fetchWeather(currentLat, currentLon, currentCity);
                        return;
                    }

                    if (!navigator.geolocation) {
                        locEl.textContent = DEFAULT_CITY;
                        descEl.textContent = '定位不支持';
                        currentLat = DEFAULT_LAT;
                        currentLon = DEFAULT_LON;
                        currentCity = DEFAULT_CITY;
                        fetchWeather(DEFAULT_LAT, DEFAULT_LON, DEFAULT_CITY);
                        return;
                    }

                    locEl.textContent = '定位中...';
                    descEl.textContent = '定位中';

                    getPositionAccurate().then(function (position) {
                        const lat = position.coords.latitude;
                        const lon = position.coords.longitude;
                        currentLat = lat;
                        currentLon = lon;
                        locEl.textContent = '解析道路...';
                        // 反查失败不影响天气本身，退回「当前位置」继续
                        return fetchLocationDetails(lat, lon).then(function (details) {
                            currentCity = details.displayName;
                            fetchWeather(lat, lon, details);
                        }, function () {
                            currentCity = '当前位置';
                            fetchWeather(lat, lon, '当前位置');
                        });
                    }).catch(function (error) {
                        console.warn('定位失败:', error && error.message);
                        currentLat = DEFAULT_LAT;
                        currentLon = DEFAULT_LON;
                        currentCity = DEFAULT_CITY;
                        locEl.textContent = DEFAULT_CITY;
                        descEl.textContent = '定位失败';
                        fetchWeather(DEFAULT_LAT, DEFAULT_LON, DEFAULT_CITY);
                        showToastMsg('定位失败，点击天气卡片可手动选择城市');
                    });

                    // 首帧定位之后开启实时跟随：人走动时路名跟着变（切后台自动暂停）
                    startGeoFollow();
                }

                /* ------------------------------------------------------------------
                   一键回到当前位置
                   ------------------------------------------------------------------
                   点过城市列表之后 isManualCity 会一直为真：定位跟随停掉，天气、卡片、
                   以及全页的雨雪雾日光全部锁在那个城市上 —— 这是"特效不跟着当前天气
                   变"最主要的来源。这里补一个出口，把状态整个复位再重新定位。
                   ------------------------------------------------------------------ */
                function backToMyLocation(silent) {
                    var wasManual = isManualCity;
                    isManualCity = false;
                    // 跟随器缓存的上一个点也要清：不清的话「移动不到阈值」就一直不刷新
                    geoFollow.lat = null;
                    geoFollow.lon = null;
                    geoFollow.busy = false;
                    geoFollow.at = 0;
                    stopGeoFollow();

                    var btn = document.getElementById('wxSheetLocate');
                    if (btn) {
                        btn.classList.add('busy');
                        clearTimeout(btn._busyT);
                        btn._busyT = setTimeout(function () { btn.classList.remove('busy'); }, 9000);
                    }
                    if (!silent) {
                        showToastMsg(wasManual ? '回到当前位置 · 定位中…' : '正在重新定位…');
                    }
                    locateAndFetchWeather();
                }

                /* 天气自己会变：人没动、也没点刷新，十分钟也把当前点的天气重拉一次
                   （全页特效是绑在天气码上的，数据不换，特效就不会换）。
                   切后台不跑；回前台时如果数据已经旧了，立刻补一次。 */
                function refreshWeatherNow() {
                    var full = '';
                    var el = document.getElementById('weatherLocation');
                    if (el && el.title) full = String(el.title).replace(/\s*·\s*精度.*$/, '');
                    fetchWeather(currentLat, currentLon, { short: currentCity, full: full });
                }

                var wxAutoTid = 0;
                function startWxAutoRefresh() {
                    if (wxAutoTid) return;
                    wxAutoTid = setInterval(function () {
                        if (document.hidden) return;
                        refreshWeatherNow();
                    }, 600000);
                    document.addEventListener('visibilitychange', function () {
                        if (document.hidden) return;
                        var at = (window.__wxData && window.__wxData.at) || 0;
                        if (Date.now() - at > 240000) {
                            if (isManualCity) refreshWeatherNow();
                            else locateAndFetchWeather();
                        }
                    });
                }

                /* ==================================================================
                   倒数（§62）
                   ------------------------------------------------------------------
                   数据来源两级：
                     ① 云端 anniversaries 表（title / target_date / yearly）—— 自己在
                        云服务面板加一行就生效，yearly=true 表示每年重复（生日、纪念日）
                     ② 云端没有数据时用内置节日兜底，页面不至于空着
                   只显示「最近的一个未来日子」；全过期了就整行隐藏，不占位。
                   ================================================================== */
                var COUNTDOWN_ITEMS = null;   // null = 云端还没回；[] = 云端为空

                var BUILTIN_FEST = [
                    { title: '元旦', month: 1, day: 1, yearly: true },
                    { title: '春节', chord: true, yearly: true },
                    { title: '劳动节', month: 5, day: 1, yearly: true },
                    { title: '国庆', month: 10, day: 1, yearly: true }
                ];

                function cdEscape(t) {
                    return String(t == null ? '' : t)
                        .replace(/&/g, '&amp;').replace(/</g, '&lt;')
                        .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
                }

                /* 农历正月初一换算成公历（春节）。lunar-javascript 没加载就返回 null，
                   内置节日里少一条而已，不影响其它项。 */
                function cdSpringFestival(year) {
                    try {
                        if (typeof Lunar === 'undefined') return null;
                        var s = Lunar.fromYmd(year, 1, 1).getSolar();
                        return new Date(s.getYear(), s.getMonth() - 1, s.getDay());
                    } catch (e) { return null; }
                }

                function cdPool() {
                    if (COUNTDOWN_ITEMS && COUNTDOWN_ITEMS.length) return COUNTDOWN_ITEMS;
                    return BUILTIN_FEST;
                }

                function cdNext(baseDate) {
                    var base = new Date(baseDate || selectedDate || new Date());
                    var today = new Date(base.getFullYear(), base.getMonth(), base.getDate());
                    var pool = cdPool(), best = null, i;

                    for (i = 0; i < pool.length; i++) {
                        var it = pool[i] || {};
                        var target = null, y;

                        if (it.chord) {
                            for (y = today.getFullYear(); y <= today.getFullYear() + 1; y++) {
                                var sf = cdSpringFestival(y);
                                if (sf && sf >= today) { target = sf; break; }
                            }
                        } else if (it.yearly) {
                            var mo = (it.month || 1), dy = (it.day || 1);
                            for (y = today.getFullYear(); y <= today.getFullYear() + 1; y++) {
                                var t1 = new Date(y, mo - 1, dy);
                                if (t1 >= today) { target = t1; break; }
                            }
                        } else {
                            var t2 = it.date instanceof Date ? it.date : new Date(it.date);
                            if (!isNaN(t2.getTime()) && t2 >= today) target = t2;
                        }

                        if (!target) continue;
                        var days = Math.round((target - today) / 86400000);
                        if (!best || days < best.days) {
                            best = { title: it.title || '纪念日', days: days, target: target };
                        }
                    }
                    return best;
                }

                function updateCountdown(baseDate) {
                    var el = document.getElementById('calendarCountdown');
                    if (!el) return;
                    var it = cdNext(baseDate);
                    if (!it) { el.hidden = true; el.textContent = ''; return; }
                    el.hidden = false;
                    el.innerHTML = it.days === 0
                        ? '<span class="cd-num">今天</span>是 ' + cdEscape(it.title)
                        : '距 ' + cdEscape(it.title) + ' <span class="cd-num">' + it.days + '</span> 天';
                    try {
                        el.title = it.title + ' · ' + it.target.getFullYear() + '-' +
                            (it.target.getMonth() + 1) + '-' + it.target.getDate() +
                            '（还有 ' + it.days + ' 天）';
                    } catch (e) { }
                }

                function updateCalendar() {
                    const now = selectedDate;

                    const year = now.getFullYear();
                    const month = now.getMonth() + 1;
                    const date = now.getDate();
                    const dayOfWeek = now.getDay();

                    const weekdaysCN = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];
                    const weekdaysShort = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

                    document.getElementById('calendarDayNum').textContent = date;
                    document.getElementById('calendarDayLabel').textContent = weekdaysShort[dayOfWeek];
                    document.getElementById('calendarYearMonth').textContent = year + '年' + month + '月';
                    document.getElementById('calendarWeekday').textContent = weekdaysCN[dayOfWeek];

                    const holidayInfo = getHolidayInfo(now);
                    const holidayTagEl = document.getElementById('calendarHolidayTag');
                    const dateBlockEl = document.getElementById('calendarDateBlock');

                    dateBlockEl.classList.remove('holiday', 'workday');
                    holidayTagEl.classList.remove('holiday', 'workday', 'normal');

                    if (holidayInfo.type === 1) {
                        dateBlockEl.classList.add('holiday');
                        holidayTagEl.classList.add('holiday');
                        holidayTagEl.textContent = holidayInfo.name + ' 休';
                    } else if (holidayInfo.type === 3) {
                        dateBlockEl.classList.add('workday');
                        holidayTagEl.classList.add('workday');
                        holidayTagEl.textContent = holidayInfo.name + ' 班';
                    } else if (holidayInfo.type === 2) {
                        holidayTagEl.classList.add('holiday');
                        holidayTagEl.textContent = '周末 休';
                    } else {
                        holidayTagEl.classList.add('normal');
                        holidayTagEl.textContent = '工作日';
                    }

                    if (typeof Solar !== 'undefined') {
                        try {
                            const solar = Solar.fromDate(now);
                            const lunar = solar.getLunar();

                            document.getElementById('calendarLunar').textContent =
                                '农历' + lunar.getMonthInChinese() + '月' + lunar.getDayInChinese();

                            // 今日宜忌（黄历实时推算）
                            try {
                                var yiArr = (typeof lunar.getDayYi === 'function') ? (lunar.getDayYi() || []) : [];
                                var jiArr = (typeof lunar.getDayJi === 'function') ? (lunar.getDayJi() || []) : [];
                                var yiEl = document.getElementById('calYi');
                                var jiEl = document.getElementById('calJi');
                                if (yiEl) yiEl.textContent = yiArr.length ? yiArr.slice(0, 3).join(' ') : '--';
                                if (jiEl) jiEl.textContent = jiArr.length ? jiArr.slice(0, 3).join(' ') : '--';
                            } catch (e2) { console.warn('宜忌推算失败:', e2); }

                        } catch (e) {
                            console.warn('农历获取失败:', e);
                            document.getElementById('calendarLunar').textContent = '农历 --';
                        }
                    } else {
                        document.getElementById('calendarLunar').textContent = '农历 --';
                    }

                    // 倒数跟日历一起刷新：换日期、云端数据到达都会走到这里
                    updateCountdown(now);
                }

                const cityPickerOverlay = document.getElementById('cityPickerOverlay');
                const citySearchInput = document.getElementById('citySearchInput');
                const cityListEl = document.getElementById('cityList');

                /* ==================================================================
                   选地点：省 / 市 / 县 / 镇 / 村
                   ------------------------------------------------------------------
                   ① 离线索引（页面末尾 #areaIndex）：全国 34 省 · 363 市 · 2812 区县，
                      每条带中心点。模糊匹配全在本地做，敲一个字就出结果，断网也能用。
                   ② 远程补全（open-meteo 的 GeoNames 库，免密钥）：补 镇 / 村。
                      GeoNames 对国内村镇是抽样覆盖，命中才有，命中就给。
                   ================================================================== */
                var AREA_LIST = null;
                var AREA_TAIL = /(特别行政区|自治区|自治州|自治县|自治旗|地区|新区|开发区|林区|矿区|街道|社区|省|市|区|县|旗|镇|乡|村|盟)$/;

                function areaIndex() {
                    if (AREA_LIST) return AREA_LIST;
                    AREA_LIST = [];
                    var el = document.getElementById('areaIndex');
                    if (!el) return AREA_LIST;
                    var lines = el.textContent.split('\n');
                    var prov = '', cityName = '';
                    for (var i = 0; i < lines.length; i++) {
                        var line = lines[i].replace(/\s+$/, '');
                        if (!line) continue;
                        if (line.charAt(0) === '#') {
                            var p = line.slice(1).split('|');
                            prov = p[0];
                            cityName = '';
                            var pc = (p[1] || '').split(',');
                            if (pc.length === 2 && pc[0]) {
                                AREA_LIST.push({ n: prov, l: 1, lon: +pc[0], lat: +pc[1], p: '', c: '' });
                            }
                            continue;
                        }
                        var seg = line.split('|');
                        cityName = seg[0];
                        var cc = (seg[1] || '').split(',');
                        if (cc.length === 2 && cc[0]) {
                            AREA_LIST.push({ n: cityName, l: 2, lon: +cc[0], lat: +cc[1], p: prov, c: '' });
                        }
                        var ds = seg[2] ? seg[2].split(';') : [];
                        for (var k = 0; k < ds.length; k++) {
                            var cut = ds[k].lastIndexOf(':');
                            if (cut <= 0) continue;
                            var xy = ds[k].slice(cut + 1).split(',');
                            if (xy.length !== 2) continue;
                            AREA_LIST.push({ n: ds[k].slice(0, cut), l: 3, lon: +xy[0], lat: +xy[1], p: prov, c: cityName });
                        }
                    }
                    return AREA_LIST;
                }

                // 全角转半角 + 去多余空格 + 小写：手机上拼音键盘容易带出全角冒号/空格
                function areaNorm(s) {
                    return String(s || '').replace(/[\uFF01-\uFF5E]/g, function (ch) {
                        return String.fromCharCode(ch.charCodeAt(0) - 0xFEE0);
                    }).replace(/\s+/g, ' ').trim().toLowerCase();
                }

                function areaScore(e, q, qb) {
                    var n = e.n, nb = n.replace(AREA_TAIL, '');
                    if (n === q || nb === q) return 1000 - e.l;
                    if (n.indexOf(q) === 0) return 900 - n.length * 6 - e.l;
                    if (nb.indexOf(q) === 0) return 860 - n.length * 6 - e.l;
                    // 单字只认开头，不然「州」能搜出两百个县
                    if (q.length >= 2 && n.indexOf(q) > 0) return 700 - n.length * 6 - e.l;
                    if (q.length >= 2 && nb.indexOf(q) >= 0) return 650 - n.length * 6 - e.l;
                    return 0;
                }

                function searchArea(q) {
                    var list = areaIndex(), hits = [];
                    var tokens = q.split(' ').filter(Boolean);
                    for (var i = 0; i < list.length; i++) {
                        var e = list[i], s = 0;
                        if (tokens.length > 1) {
                            // 多段关键词：每段都要命中（「南通 崇川」这样按市 + 区县找）
                            var hay = e.n + ' ' + e.p + ' ' + e.c;
                            var okAll = true;
                            for (var t = 0; t < tokens.length; t++) {
                                if (hay.indexOf(tokens[t]) < 0) { okAll = false; break; }
                            }
                            s = okAll ? 800 - e.l : 0;
                        } else {
                            s = areaScore(e, q, q);
                        }
                        if (s > 0) hits.push({ e: e, s: s });
                    }
                    hits.sort(function (a, b) { return b.s - a.s; });
                    var out = [];
                    for (var j = 0; j < hits.length && out.length < 12; j++) out.push(hits[j].e);
                    return out;
                }

                var GEO_REMOTE_URL = 'https://geocoding-api.open-meteo.com/v1/search?count=8&language=zh&countryCode=CN&name=';
                var cityQuerySeq = 0;
                var cityRemoteTimer = null;

                function remoteLevel(code) {
                    // GeoNames feature_code：PPLA4 乡镇/街道，PPL 村/居民点，PPLA3 县级市
                    if (code === 'PPLA4' || code === 'PPLA5') return '镇';
                    if (code === 'PPL' || code === 'PPLL' || code === 'PPLX') return '村';
                    if (code === 'PPLA3') return '县级';
                    return '地点';
                }

                function searchRemote(q) {
                    return fetch(GEO_REMOTE_URL + encodeURIComponent(q), { signal: AbortSignal.timeout(4200) })
                        .then(function (r) { return r.ok ? r.json() : null; })
                        .then(function (d) {
                            var out = [];
                            if (!d || !d.results) return out;
                            for (var i = 0; i < d.results.length; i++) {
                                var x = d.results[i];
                                if (x.country_code && x.country_code !== 'CN') continue;
                                out.push({
                                    n: x.name, lon: x.longitude, lat: x.latitude,
                                    p: x.admin1 || '', c: x.admin2 || '',
                                    lvName: remoteLevel(x.feature_code), remote: true
                                });
                            }
                            return out;
                        })
                        .catch(function () { return []; });
                }

                var cityResults = [];

                function cityItemHtml(it, i) {
                    // 直辖市 p 和 c 是同一个名字，只留一份，别显示成「重庆市 · 重庆市」
                    var path = it.p === it.c ? it.p : [it.p, it.c].filter(Boolean).join(' · ');
                    var lvName = it.lvName || (it.l === 3 ? '区县' : it.l === 2 ? '市' : '省');
                    // 名字末尾已经带了这个字就别再挂标签，否则读起来是「文峰村 村」
                    var dupTail = { '省': '省', '市': '市', '区县': '区县旗', '县级': '市县', '镇': '镇乡街道', '村': '村社区' }[lvName] || '';
                    if (dupTail && dupTail.indexOf(it.n.slice(-1)) >= 0) lvName = '';
                    return '<div class="city-item' + (it.remote ? ' remote' : '') + '" data-i="' + i + '">' +
                        '<span class="city-name">' + it.n +
                            (lvName ? '<i class="city-lv' + (it.remote ? ' lv-far' : '') + '">' + lvName + '</i>' : '') +
                        '</span>' +
                        (path ? '<span class="city-province">' + path + '</span>' : '') +
                    '</div>';
                }

                function paintCityItems(list) {
                    cityResults = list;
                    if (!list.length) {
                        cityListEl.innerHTML = '<div class="city-empty">没有匹配的地点<br>试试「县 / 镇 / 村」的全名，例如 崇川区、文峰街道</div>';
                        return;
                    }
                    cityListEl.innerHTML = list.map(cityItemHtml).join('');
                    cityListEl.querySelectorAll('.city-item').forEach(function (el) {
                        el.addEventListener('click', function () {
                            var it = cityResults[+this.dataset.i];
                            if (it) applyCityPick(it);
                        });
                    });
                }

                function applyCityPick(it) {
                    currentLat = it.lat;
                    currentLon = it.lon;
                    currentCity = it.n;
                    isManualCity = true;
                    stopGeoFollow();
                    // 搜索结果的层级已经明确，不再反查覆盖（反查会把「腾飞社区」压回「崇川区」）
                    var full = [it.p, it.c, it.n].filter(Boolean).join(' · ');
                    fetchWeather(it.lat, it.lon, { short: it.n, full: full });
                    closeCityPicker();
                    showToastMsg('已切换到 ' + it.n);
                }

                function renderCityList(filter) {
                    var q = areaNorm(filter);
                    if (!q) {
                        // 空搜索框：先给热门城市（原来的 CITY_LIST），省得每次都要打字
                        paintCityItems(CITY_LIST.map(function (c) {
                            return { n: c.name, lon: c.lon, lat: c.lat, p: c.province, c: '', l: 2 };
                        }));
                        return;
                    }
                    var local = searchArea(q);
                    paintCityItems(local);                 // 本地结果先出，不等网络

                    var seq = ++cityQuerySeq;
                    if (cityRemoteTimer) clearTimeout(cityRemoteTimer);
                    if (q.length < 2) return;              // 单字不远程，省一次请求
                    cityRemoteTimer = setTimeout(function () {
                        searchRemote(q).then(function (remote) {
                            if (seq !== cityQuerySeq) return;   // 用户又敲字了，丢弃旧结果
                            var seen = {}, merged = [];
                            local.concat(remote).forEach(function (it) {
                                var key = it.n + '|' + (it.lon || 0).toFixed(1) + '|' + (it.lat || 0).toFixed(1);
                                if (seen[key]) return;
                                seen[key] = 1;
                                merged.push(it);
                            });
                            paintCityItems(merged.slice(0, 12));
                        });
                    }, 320);
                }

                function openCityPicker() {
                    cityQuerySeq++;                       // 作废上一次没回来的远程结果
                    if (cityRemoteTimer) { clearTimeout(cityRemoteTimer); cityRemoteTimer = null; }
                    citySearchInput.value = '';
                    renderCityList('');
                    uiPause(true);                       // §41 城市选择器上要留着雨雪（canvas 在玻璃之上，不吃 backdrop 成本）
                    cityPickerOverlay.classList.add('show');
                    setTimeout(function() { citySearchInput.focus(); }, 300);
                }

                function closeCityPicker() {
                    cityPickerOverlay.classList.remove('show');
                    citySearchInput.blur();
                    uiResume();
                }

                // ---- 天气面板：实时 / 未来 7 天 ----
                var weatherSheetOverlay = document.getElementById('weatherSheetOverlay');
                var weatherSheetPanel = weatherSheetOverlay.querySelector('.weather-sheet-panel');
                var wxSheetTitle = document.getElementById('wxSheetTitle');
                var wxSheetCityName = document.getElementById('wxSheetCityName');
                var WX7_WEEK = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
                var wxSheetTab = 'now';

                // 天气码 → 图标，夜间换月亮系（与天气卡同一套规则）
                function wxIconFor(code, isDay) {
                    var c = WEATHER_ICON_MAP[code] || 'fa-sun';
                    if (isDay === 0) {
                        if (code === 0 || code === 1) return 'fa-moon';
                        if (code === 2) return 'fa-cloud-moon';
                        if (code === 3) return 'fa-cloud';
                        if (code >= 51 && code <= 67) return 'fa-cloud-moon-rain';
                        if (code >= 71 && code <= 77) return 'fa-snowflake';
                        if (code >= 80 && code <= 82) return 'fa-cloud-moon-rain';
                        if (code >= 95) return 'fa-cloud-bolt';
                    }
                    return c;
                }

                // 实时页：六宫格 + 日出日落进度 + 更新时间
                function renderWxNow() {
                    var box = document.getElementById('wxNow');
                    var d = window.__wxData;
                    if (!box) return;
                    if (!d || !d.now) {
                        box.innerHTML = '<div class="wx7-empty">实时数据还没拿到，稍等一下</div>';
                        return;
                    }
                    var n = d.now;
                    // 紫外线等级按数值分档挂 data-lv，CSS 才能给「中等/很强」上语义色
                    var uvNum = parseFloat(n.uv);
                    var uvKey = isNaN(uvNum) ? '' :
                        (uvNum < 3 ? 'low' : uvNum < 6 ? 'mid' : uvNum < 8 ? 'high' :
                         uvNum < 11 ? 'vh' : 'ex');
                    // 每格挂一个 data-k：CSS 按类别给标签圆点上色（29 节）
                    var cells = [
                        ['feels', '体感温度', n.feels],
                        ['hum', '相对湿度', n.hum],
                        ['wind', '风', n.wind],
                        ['press', '气压', n.press],
                        ['vis', '能见度', n.vis],
                        ['uv', '紫外线', n.uv + (n.uvLv && n.uv !== '--' ?
                            '<i class="uv-lv" data-lv="' + uvKey + '">' + n.uvLv + '</i>' : '')]
                    ];
                    // ---- 未来 24 小时：哪几个小时下雨，一句话 + 横滑带 ----
                    // 起点取接口返回的 current.time（timezone=auto，已是当地整点），
                    // 不用本地时间，避免手机时区和所在地不一致时错位
                    var hoursHtml = '';
                    var H = d.hourly;
                    if (H && H.time && H.time.length) {
                        var ctKey = (d.ct || '').slice(0, 13);
                        var start = 0, hit = false;
                        if (ctKey) {
                            for (var hk = 0; hk < H.time.length; hk++) {
                                if (H.time[hk].slice(0, 13) >= ctKey) { start = hk; hit = true; break; }
                            }
                            if (!hit) start = 0;
                        }
                        var cnt = Math.min(24, H.time.length - start);
                        var firstRain = -1, wetCnt = 0, cellsH = '';
                        for (var hi = 0; hi < cnt; hi++) {
                            var ix = start + hi;
                            var tstr = H.time[ix] || '';
                            var hh = tstr.slice(11, 16);
                            var code = H.weather_code ? H.weather_code[ix] : 0;
                            var pp = H.precipitation_probability ? (H.precipitation_probability[ix] || 0) : 0;
                            var isDay = H.is_day ? H.is_day[ix] : 1;
                            var wet = (code >= 51 && code <= 67) || (code >= 71 && code <= 77) ||
                                      (code >= 80 && code <= 82) || (code >= 95) || pp >= 55;
                            if (wet) { wetCnt++; if (firstRain < 0) firstRain = hi; }
                            var tv = H.temperature_2m ? H.temperature_2m[ix] : null;
                            var tShow = (tv === null || tv === undefined) ? '--' : Math.round(tv) + '°';
                            cellsH += '<div class="wx-hr' + (hi === 0 ? ' on' : '') + (wet ? ' wet' : '') + '">' +
                                '<span class="h-time">' + (hi === 0 ? '现在' : hh) + '</span>' +
                                '<span class="h-ico"><i class="fa-solid ' + wxIconFor(code, isDay) + '"></i></span>' +
                                '<span class="h-temp">' + tShow + '</span>' +
                                '<span class="h-rain">' + (pp >= 20 ? pp + '%' : '') + '</span>' +
                            '</div>';
                        }
                        var headText;
                        if (firstRain >= 0) {
                            headText = '预计 <em>' + (firstRain === 0 ? '当前' : H.time[start + firstRain].slice(11, 16)) +
                                '</em> 起有降水 · 未来 24 小时 <em>' + wetCnt + '</em> 小时有雨';
                        } else {
                            headText = '未来 24 小时无降水';
                        }
                        hoursHtml = '<div class="wx-hours">' +
                            '<div class="wx-hours-head"><i class="fa-solid fa-droplet"></i><span>' + headText + '</span></div>' +
                            '<div class="wx-hours-strip">' + cellsH + '</div>' +
                        '</div>';
                    }

                    var html = hoursHtml + '<div class="wx-now-grid">';
                    for (var i = 0; i < cells.length; i++) {
                        html += '<div class="wx-now-cell" data-k="' + cells[i][0] + '"><span>' + cells[i][1] + '</span><b>' +
                            cells[i][2] + '</b></div>';
                    }
                    html += '</div>';

                    // 空气质量：另一个接口并行拉的，可能还没到 —— 先留占位，到了再补画。
                    // 默认带 off（display:none），拿不到数据时不会留一条空白的横条。
                    html += '<div class="wx-aqi off" id="wxAqiSlot"></div>';

                    var pct = (n.sunPct === null || n.sunPct === undefined) ? 0 : n.sunPct * 100;
                    html += '<div class="wx-now-sun">' +
                        '<span class="rise"><svg class="wns-ico" viewBox="0 0 24 24" aria-hidden="true">' +
                            '<circle cx="12" cy="12" r="4.3"/>' +
                            '<path d="M12 2.4v2.3M12 19.3v2.3M4.2 4.2l1.6 1.6M18.2 18.2l1.6 1.6' +
                            'M2.4 12h2.3M19.3 12h2.3M4.2 19.8l1.6-1.6M18.2 5.8l1.6-1.6"/></svg></span>' +
                        '<b>' + (n.sunrise || '--:--') + '</b>' +
                        '<span class="wns-line"><i style="width:' + pct.toFixed(1) + '%"></i>' +
                            '<u style="left:' + pct.toFixed(1) + '%"></u></span>' +
                        '<b>' + (n.sunset || '--:--') + '</b>' +
                        '<span class="set"><svg class="wns-ico" viewBox="0 0 24 24" aria-hidden="true">' +
                            '<path d="M20.4 14.7A8.3 8.3 0 0 1 9.4 3.7a8.5 8.5 0 1 0 11 11Z"/></svg></span>' +
                    '</div>';

                    var at = d.at ? new Date(d.at) : null;
                    var hhmm = at ? ('0' + at.getHours()).slice(-2) + ':' + ('0' + at.getMinutes()).slice(-2) : '--:--';
                    // 数据来源原来单独占底部一行（26px），并进这一行：面板要「一屏放下」，
                    // 每省一行就多一行的余量，署名也不丢
                    html += '<div class="wx-now-meta"><span>更新于 ' + hhmm + ' · Open-Meteo</span>' +
                        '<button class="wx-now-refresh" id="wxNowRefresh" type="button">刷新一下</button></div>';

                    box.innerHTML = html;
                    // 若 AQI 比天气先到，补画一次
                    if (window.__aqi) paintAqi();
                }

                function wxSheetShowTab(tab) {
                    wxSheetTab = (tab === 'now') ? 'now' : 'week';
                    weatherSheetPanel.classList.toggle('tab-now', wxSheetTab === 'now');
                    var btns = document.querySelectorAll('#wxTabs .wx-tab');
                    for (var i = 0; i < btns.length; i++) {
                        btns[i].classList.toggle('on', btns[i].getAttribute('data-tab') === wxSheetTab);
                    }
                    if (wxSheetTitle) {
                        wxSheetTitle.textContent = (wxSheetTab === 'now') ? '实时天气' : '未来 7 天';
                    }
                }

                function renderWeatherSheet() {
                    var hero = document.getElementById('wxHero');
                    var list = document.getElementById('wx7List');
                    var d = window.__wxData;
                    if (!d) {
                        hero.innerHTML = '<div class="wx7-empty">天气数据还没拿到，稍等一下</div>';
                        list.innerHTML = '';
                        renderWxNow();
                        return;
                    }
                    wxSheetCityName.textContent = d.city || '当前';
                    var hl = '';
                    if (d.max !== undefined && d.max !== '--' && d.min !== undefined) {
                        hl = '<span class="wx-hero-hl"><span class="hl-hi">最高 ' + d.max + '°</span>' +
                            '<span class="hl-lo">最低 ' + d.min + '°</span></span>';
                    }
                    hero.innerHTML =
                        '<div class="ws-main"><span class="ws-temp">' + d.temp + '°</span>' +
                        '<span class="ws-desc">' + d.desc + '</span>' + hl + '</div>';

                    renderWxNow();
                    wxSheetShowTab(wxSheetTab);

                    var day = d.daily;
                    if (!day || !day.time || !day.time.length) {
                        list.innerHTML = '<div class="wx7-empty">暂无多日预报</div>';
                        return;
                    }
                    var mx = day.temperature_2m_max || [];
                    var mn = day.temperature_2m_min || [];
                    var codes = day.weathercode || day.weather_code || [];
                    var pops = day.precipitation_probability_max || [];
                    var lo = Infinity, hi = -Infinity;
                    for (var k = 0; k < mn.length; k++) {
                        if (mn[k] < lo) lo = mn[k];
                        if (mx[k] > hi) hi = mx[k];
                    }
                    if (!isFinite(lo) || !isFinite(hi)) { lo = 0; hi = 1; }
                    var span = Math.max(hi - lo, 1);

                    var html = '';
                    for (var i = 0; i < day.time.length; i++) {
                        var dt = new Date(day.time[i] + 'T00:00:00');
                        var label = i === 0 ? '今天' : (i === 1 ? '明天' : WX7_WEEK[dt.getDay()]);
                        var l = Math.round(mn[i]), h = Math.round(mx[i]);
                        var left = (l - lo) / span * 100;
                        var width = Math.max((h - l) / span * 100, 7);
                        var ic = WEATHER_ICON_MAP[codes[i]] || 'fa-sun';
                        var pop = (pops[i] === undefined || pops[i] === null) ? '' :
                            '<i class="fa-solid fa-droplet"></i>' + Math.round(pops[i]) + '%';
                        html += '<div class="wx7-row' + (i === 0 ? ' today' : '') + '">' +
                            '<div class="wx7-day"><b>' + label + '</b><span>' + (dt.getMonth() + 1) + '/' + dt.getDate() + '</span></div>' +
                            '<div class="wx7-ico"><i class="fa-solid ' + ic + '"></i></div>' +
                            '<div class="wx7-pop">' + pop + '</div>' +
                            '<div class="wx7-temp">' +
                                '<span class="lo">' + l + '°</span>' +
                                '<span class="track"><i style="left:' + left.toFixed(1) + '%;width:' + width.toFixed(1) + '%"></i></span>' +
                                '<span class="hi">' + h + '°</span>' +
                            '</div>' +
                        '</div>';
                    }
                    list.innerHTML = html;
                }

                function openWeatherSheet() {
                    // 「实时」页最怕看到一小时前的数据：超过 10 分钟就先静默刷一版
                    var stale = !window.__wxData || !window.__wxData.at ||
                        (Date.now() - window.__wxData.at > 600000);
                    // 每次打开都先落在「实时」：7 天页是二级信息，不该是默认着陆页
                    wxSheetTab = 'now';
                    wxSheetShowTab('now');
                    renderWeatherSheet();
                    // 与日历错开不同的偏移，保证两个面板打开时照片也互不相同
                    uiPause(true);                       // §41 弹层里也要下雨下雪
                    weatherSheetOverlay.classList.add('show');
                    if (stale) {
                        try {
                            Promise.resolve(fetchWeather(currentLat, currentLon, currentCity)).then(function () {
                                if (weatherSheetOverlay.classList.contains('show')) renderWeatherSheet();
                            });
                        } catch (e0) {}
                    }
                }

                function closeWeatherSheet() {
                    weatherSheetOverlay.classList.remove('show');
                    uiResume();
                }

                document.getElementById('wxSheetClose').addEventListener('click', closeWeatherSheet);
                document.getElementById('wxSheetCity').addEventListener('click', function() {
                    closeWeatherSheet();
                    setTimeout(openCityPicker, 160);
                });
                // 一键回到当前位置：丢掉手动选的城市，重新按 GPS 定位
                document.getElementById('wxSheetLocate').addEventListener('click', function() {
                    backToMyLocation(false);
                    // 定位是异步的（高精度最长十几秒），这里先把面板上的城市名标成"定位中"
                    wxSheetCityName.textContent = '定位中…';
                    setTimeout(function () {
                        if (weatherSheetOverlay.classList.contains('show')) renderWeatherSheet();
                    }, 2200);
                });
                weatherSheetOverlay.addEventListener('click', function(e) {
                    if (e.target === weatherSheetOverlay) closeWeatherSheet();
                });

                document.getElementById('wxTabs').addEventListener('click', function(e) {
                    var b = e.target.closest ? e.target.closest('.wx-tab') : null;
                    if (b) wxSheetShowTab(b.getAttribute('data-tab'));
                });

                // 刷新按钮是每次渲染重建的，用委托
                document.getElementById('wxNow').addEventListener('click', function(e) {
                    var btn = e.target.closest ? e.target.closest('#wxNowRefresh') : null;
                    if (!btn || btn.disabled) return;
                    btn.disabled = true;
                    btn.textContent = '刷新中…';
                    Promise.resolve(fetchWeather(currentLat, currentLon, currentCity)).then(function () {
                        renderWeatherSheet();
                    }).catch(function () {
                        btn.disabled = false;
                        btn.textContent = '重试';
                    });
                });

                // 点天气卡 = 打开天气面板
                document.getElementById('weatherWidget').addEventListener('click', function(e) {
                    e.stopPropagation();
                    openWeatherSheet();
                });

                document.getElementById('cityPickerClose').addEventListener('click', closeCityPicker);

                // 城市列表里的同款入口：选了外地之后想回来，不用记得自己住哪
                document.getElementById('cityLocateRow').addEventListener('click', function() {
                    closeCityPicker();
                    setTimeout(function () { backToMyLocation(false); }, 200);
                });

                cityPickerOverlay.addEventListener('click', function(e) {
                    if (e.target === cityPickerOverlay) closeCityPicker();
                });

                citySearchInput.addEventListener('input', function() {
                    renderCityList(this.value);
                });

                const monthCalendarOverlay = document.getElementById('monthCalendarOverlay');
                const monthCalendarTitle = document.getElementById('monthCalendarTitle');
                const monthCalendarDays = document.getElementById('monthCalendarDays');
                const monthCalendarTitleText = document.getElementById('monthCalendarTitleText');
                const monthCalendarPanel = document.getElementById('monthCalendarPanel');

                let monthCalendarYear = new Date().getFullYear();
                let monthCalendarMonth = new Date().getMonth();

                function renderMonthCalendar() {
                    monthCalendarTitleText.textContent = monthCalendarYear + '年' + (monthCalendarMonth + 1) + '月';

                    var firstDay = new Date(monthCalendarYear, monthCalendarMonth, 1);
                    var lastDay = new Date(monthCalendarYear, monthCalendarMonth + 1, 0);
                    var daysInMonth = lastDay.getDate();
                    var startDayOfWeek = firstDay.getDay();

                    var prevMonthLastDay = new Date(monthCalendarYear, monthCalendarMonth, 0).getDate();

                    var html = '';

                    for (var i = startDayOfWeek - 1; i >= 0; i--) {
                        var d = prevMonthLastDay - i;
                        html += '<div class="month-calendar-day other-month">' +
                            '<span>' + d + '</span>' +
                        '</div>';
                    }

                    for (var d = 1; d <= daysInMonth; d++) {
                        var date = new Date(monthCalendarYear, monthCalendarMonth, d);
                        var holidayInfo = getHolidayInfo(date);
                        var festivalName = getFestivalName(date);
                        var classes = 'month-calendar-day';

                        var isToday = (date.getFullYear() === new Date().getFullYear() &&
                                       date.getMonth() === new Date().getMonth() &&
                                       date.getDate() === new Date().getDate());
                        var isSelected = (date.getFullYear() === selectedDate.getFullYear() &&
                                          date.getMonth() === selectedDate.getMonth() &&
                                          date.getDate() === selectedDate.getDate());

                        if (isToday) classes += ' today';
                        if (isSelected) classes += ' selected';
                        if (holidayInfo.type === 1) classes += ' holiday';
                        if (holidayInfo.type === 3) classes += ' workday';

                        var lunarText = '';
                        if (typeof Solar !== 'undefined') {
                            try {
                                var solar = Solar.fromDate(date);
                                var lunar = solar.getLunar();
                                lunarText = lunar.getDayInChinese();
                            } catch (e) {}
                        }

                        var tagHtml = '';
                        if (holidayInfo.type === 1) {
                            tagHtml = '<span class="day-tag rest">休</span>';
                        } else if (holidayInfo.type === 3) {
                            tagHtml = '<span class="day-tag work">班</span>';
                        }

                        /* 日期下面只有一行位置，按重要性取一个：
                           法定节假日 > 节气 / 传统节日 > 农历日
                           原来农历永远占着这行，节假日只能靠右上角那个"休"字，
                           等于没写名字 —— 用户要的就是把名字放上来 */
                        var holText = '';
                        var holClass = '';
                        if (holidayInfo.type === 1) {
                            holText = holidayInfo.name;
                            holClass = '';
                            // 连续假期只在第一天写全名，之后写「国庆」「清明」这种字头，
                            // 否则 10-01~10-07 会排出一整列一模一样的「国庆节」
                            if (d > 1) {
                                var prevInfo = getHolidayInfo(new Date(monthCalendarYear, monthCalendarMonth, d - 1));
                                if (prevInfo.name === holidayInfo.name && holText.length > 2) {
                                    holText = holText.slice(0, -1);
                                }
                            }
                        } else if (holidayInfo.type === 3) {
                            holText = '调休';
                            holClass = ' work';
                        }

                        var subHtml;
                        if (holText) {
                            classes += ' has-holiday';
                            subHtml = '<span class="day-holiday' + holClass + '">' + holText + '</span>';
                        } else {
                            subHtml = '<span class="day-lunar">' + lunarText + '</span>';
                        }

                        var festivalHtml = '';
                        if (festivalName && !holText) {
                            festivalHtml = '<span class="day-festival">' + festivalName + '</span>';
                        }

                        html += '<div class="' + classes + '" data-date="' + date.getTime() + '">' +
                            tagHtml +
                            '<span>' + d + '</span>' +
                            subHtml +
                            festivalHtml +
                        '</div>';
                    }

                    var totalCells = startDayOfWeek + daysInMonth;
                    var remaining = (7 - (totalCells % 7)) % 7;
                    for (var i = 1; i <= remaining; i++) {
                        html += '<div class="month-calendar-day other-month">' +
                            '<span>' + i + '</span>' +
                        '</div>';
                    }

                    monthCalendarDays.innerHTML = html;
                    renderMcHolidays(monthCalendarYear, monthCalendarMonth);

                    monthCalendarDays.querySelectorAll('.month-calendar-day[data-date]').forEach(function(el) {
                        el.addEventListener('click', function() {
                            var timestamp = parseInt(this.dataset.date);
                            selectedDate = new Date(timestamp);
                            isManualDate = true;
                            updateCalendar();
                            closeMonthCalendar();
                            showToastMsg('已切换到 ' + selectedDate.getFullYear() + '年' + (selectedDate.getMonth() + 1) + '月' + selectedDate.getDate() + '日');
                        });
                    });
                }

                /* 把某月里同类型（1=法定假 / 3=调休上班）的连续同名日期合并成区间。
                   例：10-01~10-07 全是「国庆节」→ 一条「国庆节 10月1日–7日 休 7 天」，
                   而不是列成七行。 */
                function collectHolRanges(year, month, type) {
                    var last = new Date(year, month + 1, 0).getDate();
                    var out = [], cur = null;
                    for (var d = 1; d <= last; d++) {
                        var info = getHolidayInfo(new Date(year, month, d));
                        if (info.type === type) {
                            if (cur && cur.name === info.name && cur.end === d - 1) {
                                cur.end = d;
                            } else {
                                if (cur) out.push(cur);
                                cur = { name: info.name, start: d, end: d };
                            }
                        } else if (cur) {
                            out.push(cur);
                            cur = null;
                        }
                    }
                    if (cur) out.push(cur);
                    return out;
                }

                function renderMcHolidays(year, month) {
                    var box = document.getElementById('mcHolidays');
                    if (!box) return;

                    if (year < 2026 || year > 2027) {
                        box.innerHTML = '<div class="mc-hol-title">法定节假日</div>' +
                            '<div class="mc-hol-empty">' + year + ' 年暂未内置节假日数据</div>';
                        return;
                    }

                    var rest = collectHolRanges(year, month, 1);
                    var work = collectHolRanges(year, month, 3);

                    if (!rest.length && !work.length) {
                        box.innerHTML = '<div class="mc-hol-title">法定节假日</div>' +
                            '<div class="mc-hol-empty">本月无法定节假日，按常规周末休息</div>';
                        return;
                    }

                    function rangeText(r) {
                        return (r.start === r.end)
                            ? (month + 1) + '月' + r.start + '日'
                            : (month + 1) + '月' + r.start + '日–' + r.end + '日';
                    }

                    var html = '<div class="mc-hol-title">法定节假日</div>';
                    rest.forEach(function (r) {
                        html += '<div class="mc-hol-row">' +
                            '<span class="mc-hol-name">' + r.name + '</span>' +
                            '<span class="mc-hol-range">' + rangeText(r) + '</span>' +
                            '<span class="mc-hol-days rest">休 ' + (r.end - r.start + 1) + ' 天</span>' +
                        '</div>';
                    });
                    work.forEach(function (r) {
                        html += '<div class="mc-hol-row">' +
                            '<span class="mc-hol-name">' + r.name + '</span>' +
                            '<span class="mc-hol-range">' + rangeText(r) + '</span>' +
                            '<span class="mc-hol-days work">上班</span>' +
                        '</div>';
                    });
                    box.innerHTML = html;
                }

                function openMonthCalendar() {
                    monthCalendarYear = selectedDate.getFullYear();
                    monthCalendarMonth = selectedDate.getMonth();
                    setMcPicking(false);
                    renderMonthCalendar();
                    uiPause(true);                       // §41 日历弹层里也要下雨下雪
                    monthCalendarOverlay.classList.add('show');
                }

                function closeMonthCalendar() {
                    monthCalendarOverlay.classList.remove('show');
                    uiResume();
                }

                document.getElementById('monthCalendarClose').addEventListener('click', closeMonthCalendar);

                monthCalendarOverlay.addEventListener('click', function(e) {
                    if (e.target === monthCalendarOverlay) closeMonthCalendar();
                });

                document.getElementById('monthPrevBtn').addEventListener('click', function() {
                    monthCalendarMonth--;
                    if (monthCalendarMonth < 0) {
                        monthCalendarMonth = 11;
                        monthCalendarYear--;
                    }
                    renderMonthCalendar();
                });

                document.getElementById('monthNextBtn').addEventListener('click', function() {
                    monthCalendarMonth++;
                    if (monthCalendarMonth > 11) {
                        monthCalendarMonth = 0;
                        monthCalendarYear++;
                    }
                    renderMonthCalendar();
                });

                /* ------------------------------------------------------------------
                   年月手动选择
                   点标题 → 日期网格换成「« ‹ 2026 年 › » + 12 个月」；
                   选月直接跳到该月并收起。« / » 是 ±10 年。
                   ------------------------------------------------------------------ */
                const mcMonths = document.getElementById('mcMonths');
                const mcYearLabel = document.getElementById('mcYearLabel');
                let mcPickYear = monthCalendarYear;

                function renderMcPicker() {
                    mcYearLabel.textContent = mcPickYear + ' 年';
                    var now = new Date();
                    var nowY = now.getFullYear(), nowM = now.getMonth();
                    var html = '';
                    for (var m = 0; m < 12; m++) {
                        var cls = 'mc-month';
                        if (mcPickYear === monthCalendarYear && m === monthCalendarMonth) cls += ' cur';
                        if (mcPickYear === nowY && m === nowM) cls += ' now';
                        html += '<button class="' + cls + '" type="button" data-m="' + m + '">' + (m + 1) + '月</button>';
                    }
                    mcMonths.innerHTML = html;
                }

                function setMcPicking(on) {
                    monthCalendarPanel.classList.toggle('picking', !!on);
                    if (on) {
                        mcPickYear = monthCalendarYear;
                        renderMcPicker();
                    }
                }

                monthCalendarTitle.addEventListener('click', function(e) {
                    e.stopPropagation();
                    setMcPicking(!monthCalendarPanel.classList.contains('picking'));
                });

                document.getElementById('mcYearPrev').addEventListener('click', function() {
                    mcPickYear--;
                    renderMcPicker();
                });
                document.getElementById('mcYearNext').addEventListener('click', function() {
                    mcPickYear++;
                    renderMcPicker();
                });
                document.getElementById('mcYearPrev10').addEventListener('click', function() {
                    mcPickYear -= 10;
                    renderMcPicker();
                });
                document.getElementById('mcYearNext10').addEventListener('click', function() {
                    mcPickYear += 10;
                    renderMcPicker();
                });

                mcMonths.addEventListener('click', function(e) {
                    var b = e.target.closest ? e.target.closest('.mc-month') : null;
                    if (!b) return;
                    monthCalendarYear = mcPickYear;
                    monthCalendarMonth = parseInt(b.getAttribute('data-m'), 10);
                    renderMonthCalendar();
                    setMcPicking(false);
                });

                var calendarLongPressTimer = null;
                var calendarLongPressTriggered = false;

                document.getElementById('calendarWidget').addEventListener('touchstart', function(e) {
                    calendarLongPressTriggered = false;
                    calendarLongPressTimer = setTimeout(function() {
                        calendarLongPressTriggered = true;
                        openMonthCalendar();
                    }, 500);
                }, { passive: true });

                document.getElementById('calendarWidget').addEventListener('touchend', function(e) {
                    clearTimeout(calendarLongPressTimer);
                });

                document.getElementById('calendarWidget').addEventListener('touchcancel', function(e) {
                    clearTimeout(calendarLongPressTimer);
                });

                document.getElementById('calendarWidget').addEventListener('contextmenu', function(e) {
                    e.preventDefault();
                    openMonthCalendar();
                });

                // 单击也打开月历（长按已触发过就不再重复）
                document.getElementById('calendarWidget').addEventListener('click', function(e) {
                    if (calendarLongPressTriggered) {
                        calendarLongPressTriggered = false;
                        return;
                    }
                    e.stopPropagation();
                    openMonthCalendar();
                });

                locateAndFetchWeather();
                startWxAutoRefresh();
                updateCalendar();

                /* ------------------------------------------------------------------
                   座右铭｜150 句，每 10 秒换一句（标题行是另一套静态文案，见第 7 节 fitGreetLine）
                   - 洗牌轮播：一轮之内不重复，150 句放完（约 25 分钟）再重洗
                   - 交给 TimerManager 调度，页面切后台自动停，不空跑定时器
                   - 换字先淡出再淡入，直接替换文字会因为渐变文字重绘而抖一下
                   新增句子：往 MOTTO_POOL 里按 150 项之后的格式追加即可
                   ------------------------------------------------------------------ */
                const MOTTO_POOL = [
                    '风乍起，吹皱一江春水',
                    '行到水穷处，坐看云起时',
                    '心之所向，素履以往',
                    '但行好事，莫问前程',
                    '此心安处是吾乡',
                    '一蓑烟雨任平生',
                    '人生如逆旅，我亦是行人',
                    '且将新火试新茶，诗酒趁年华',
                    '念念不忘，必有回响',
                    '热爱可抵岁月漫长',
                    '日拱一卒，功不唐捐',
                    '万物皆有裂痕，那是光照进来的地方',
                    '慢一点，也是在向前',
                    '与其抱怨黑暗，不如点亮一支蜡烛',
                    '山海自有归期，风雨自有相逢',
                    '把日子过成自己喜欢的样子',
                    '所有失去的，都会以另一种方式归来',
                    '愿有岁月可回首，且以深情共白头',
                    '长风破浪会有时，直挂云帆济沧海',
                    '千磨万击还坚劲，任尔东西南北风',
                    '会当凌绝顶，一览众山小',
                    '沉舟侧畔千帆过，病树前头万木春',
                    '山重水复疑无路，柳暗花明又一村',
                    '天生我材必有用，千金散尽还复来',
                    '仰天大笑出门去，我辈岂是蓬蒿人',
                    '莫愁前路无知己，天下谁人不识君',
                    '海内存知己，天涯若比邻',
                    '但愿人长久，千里共婵娟',
                    '落霞与孤鹜齐飞，秋水共长天一色',
                    '大鹏一日同风起，扶摇直上九万里',
                    '咬定青山不放松，立根原在破岩中',
                    '不经一番寒彻骨，怎得梅花扑鼻香',
                    '宝剑锋从磨砺出，梅花香自苦寒来',
                    '路漫漫其修远兮，吾将上下而求索',
                    '天行健，君子以自强不息',
                    '地势坤，君子以厚德载物',
                    '穷且益坚，不坠青云之志',
                    '老骥伏枥，志在千里',
                    '桃李不言，下自成蹊',
                    '静水流深，沧笙踏歌',
                    '无问西东，只问自由',
                    '岁月不居，时节如流',
                    '星光不问赶路人，时光不负有心人',
                    '愿你走出半生，归来仍是少年',
                    '生活明朗，万物可爱',
                    '万事胜意，来日可期',
                    '各自努力，顶峰相见',
                    '余生很长，何必慌张',
                    '前路浩浩荡荡，万物皆可期待',
                    '山高路远，看世界也找自己',
                    '你只管努力，剩下的交给时间',
                    '不驰于空想，不骛于虚声',
                    '少年负壮气，奋烈自有时',
                    '苔花如米小，也学牡丹开',
                    '白日不到处，青春恰自来',
                    '竹杖芒鞋轻胜马',
                    '回首向来萧瑟处，也无风雨也无晴',
                    '小舟从此逝，江海寄余生',
                    '为天地立心，为生民立命',
                    '知行合一，止于至善',
                    '君子藏器于身，待时而动',
                    '天将降大任于斯人也',
                    '生于忧患，死于安乐',
                    '千里之行，始于足下',
                    '不积跬步，无以至千里',
                    '锲而不舍，金石可镂',
                    '精诚所至，金石为开',
                    '有志者事竟成',
                    '山不辞土，故能成其高',
                    '海不辞水，故能成其深',
                    '上善若水，厚德载物',
                    '淡泊明志，宁静致远',
                    '非淡泊无以明志，非宁静无以致远',
                    '采菊东篱下，悠然见南山',
                    '结庐在人境，而无车马喧',
                    '明月松间照，清泉石上流',
                    '空山新雨后，天气晚来秋',
                    '江流天地外，山色有无中',
                    '山中何事，松花酿酒，春水煎茶',
                    '宠辱不惊，闲看庭前花开花落',
                    '去留无意，漫随天外云卷云舒',
                    '人间烟火气，最抚凡人心',
                    '一屋两人，三餐四季',
                    '三餐四季，温柔有趣',
                    '日子很滚烫，又暖又明亮',
                    '心有猛虎，细嗅蔷薇',
                    '你若盛开，清风自来',
                    '心若向阳，无谓悲伤',
                    '面朝大海，春暖花开',
                    '从明天起，做一个幸福的人',
                    '愿你以梦为马，不负韶华',
                    '岁月静好，现世安稳',
                    '时光不老，我们不散',
                    '愿你所愿，终能实现',
                    '得之坦然，失之淡然',
                    '争其必然，顺其自然',
                    '不乱于心，不困于情',
                    '不畏将来，不念过往',
                    '心之所愿，无所不成',
                    '一切都会好起来的',
                    '明天又是新的一天',
                    '慢慢来，比较快',
                    '先把眼前的事做好',
                    '专注当下，不负此刻',
                    '行动是治愈恐惧的良药',
                    '你的努力，时间看得见',
                    '越努力，越幸运',
                    '种一棵树最好的时间是十年前',
                    '星光不问赶路人',
                    '岁月不负有心人',
                    '所有的美好，都在路上',
                    '好事总会发生在下一个转弯',
                    '山有峰顶，海有彼岸',
                    '漫漫长路，终有回转',
                    '余味苦涩，终有回甘',
                    '关关难过关关过',
                    '前路漫漫亦灿灿',
                    '夜色难免黑凉，前行必有曙光',
                    '纵有疾风起，人生不言弃',
                    '逆风的方向，更适合飞翔',
                    '心有暖阳，何惧沧桑',
                    '心宽一寸，路宽一丈',
                    '心简单，世界就简单',
                    '快乐是自己给的',
                    '知足常乐，能忍自安',
                    '与其临渊羡鱼，不如退而结网',
                    '与其仰望，不如并肩',
                    '今天的努力，是明天的底气',
                    '走过的路，都算数',
                    '不问收获，但问耕耘',
                    '一分耕耘，一分收获',
                    '天道酬勤，厚积薄发',
                    '积水成渊，蛟龙生焉',
                    '积土成山，风雨兴焉',
                    '不鸣则已，一鸣惊人',
                    '三年不飞，一飞冲天',
                    '志之所趋，无远弗届',
                    '心之所向，无问西东',
                    '风物长宜放眼量',
                    '沉住气，慢慢赢',
                    '春有百花秋有月，夏有凉风冬有雪',
                    '若无闲事挂心头，便是人间好时节',
                    '人生天地间，忽如远行客',
                    '且听风吟，静待花开',
                    '心静自然凉',
                    '不为往事扰，只为余生笑',
                    '清茶淡饭，也有滋味',
                    '闲时立黄昏，笑问粥可温',
                    '岁月有痕，温柔有度',
                    '愿你所遇皆温柔'
                ];

                var mottoQueue = [];      // 本轮洗好的顺序
                var mottoIdx = 0;
                var mottoShown = '';      // 上一句，用来防连续重复

                /* Fisher-Yates 洗牌：保证一轮之内不撞同一句 */
                function mottoShuffle() {
                    var a = MOTTO_POOL.slice();
                    for (var i = a.length - 1; i > 0; i--) {
                        var j = Math.floor(Math.random() * (i + 1));
                        var t = a[i]; a[i] = a[j]; a[j] = t;
                    }
                    // 新一轮的第一句不能和上一轮最后一句一样
                    if (a.length > 1 && a[0] === mottoShown) {
                        var k = a[0]; a[0] = a[a.length - 1]; a[a.length - 1] = k;
                    }
                    mottoQueue = a;
                    mottoIdx = 0;
                }

                /* 真机字体（MiSans 等）比桌面宽，被 ellipsis 截断就降一档；
                   每句先还原，避免某句缩小后一直沿用 */
                function mottoFit(el) {
                    el.style.fontSize = '';
                    if (el.scrollWidth > el.clientWidth + 1) el.style.fontSize = '12.5px';
                }

                function mottoNext() {
                    var el = document.getElementById('mottoLine');
                    if (!el) return;
                    if (mottoIdx >= mottoQueue.length) mottoShuffle();
                    var text = mottoQueue[mottoIdx++];
                    if (text === mottoShown && mottoIdx < mottoQueue.length) text = mottoQueue[mottoIdx++];
                    mottoShown = text;
                    el.classList.add('motto-out');
                    setTimeout(function () {
                        el.textContent = text;
                        el.title = text;
                        mottoFit(el);
                        el.classList.remove('motto-out');
                    }, 340);
                }

                try {
                    mottoShuffle();
                    var _m = document.getElementById('mottoLine');
                    if (_m) {
                        mottoShown = mottoQueue[mottoIdx++];
                        _m.textContent = mottoShown;
                        _m.title = mottoShown;
                        mottoFit(_m);
                    }
                    TimerManager.add('motto', mottoNext, 10000, true);
                } catch (e) {}

                /* ------------------------------------------------------------------
                   座右铭池的云端补充（云服务 · 数据库模块）
                   本地这 150 句是兜底；云端 mottos 表是「追加池」——以后想加句子只改
                   云服务面板里那张表，不用再动这个文件。
                   合并规则：本地打底 → 云端按 sort_order 去重追加 → 重洗一轮。
                   任何一步失败（SDK 没下来、网络断、表读不到）都静默保留本地池，
                   轮播照常，不会卡住也不会留一条错误。
                   ！！配置值来自云服务激活时下发的 publicConfig：
                   endpoint 就是本站域名本身（域名已保留，不要改成别处），
                   publishableKey 只标识「哪个应用」，不含权限，可以放在前端。
                   ------------------------------------------------------------------ */
                var CLOUD_CFG = {
                    endpoint: 'https://hongdou-home.app.workbuddy.host',
                    oauthRelayBaseUrl: 'https://www.workbuddy.cn/v2/as/genie-baas/oauth',
                    publishableKey: 'wbpk_NPfWxeCeDgP5DWKEemapr7_fDWiJRFnK0e5D4EaE4agoqckA8Oc6HCX'
                };

                function mergeCloudMottos(rows) {
                    var seen = Object.create(null), merged = [], added = 0, i, t;
                    for (i = 0; i < MOTTO_POOL.length; i++) {
                        if (!seen[MOTTO_POOL[i]]) { seen[MOTTO_POOL[i]] = 1; merged.push(MOTTO_POOL[i]); }
                    }
                    for (i = 0; i < rows.length; i++) {
                        t = String((rows[i] && rows[i].content) || '').trim();
                        if (!t || seen[t]) continue;
                        seen[t] = 1; merged.push(t); added++;
                    }
                    if (!added) return 0;
                    MOTTO_POOL.length = 0;
                    Array.prototype.push.apply(MOTTO_POOL, merged);
                    mottoShuffle();          // 新句子并入后重洗，本轮剩下的顺序重排
                    return added;
                }

                (function syncMottosFromCloud() {
                    // 云端校验的是发布域名的 origin，file:// 下没有 origin，直接跳过
                    if (!/^https?:$/.test(location.protocol)) return;

                    /* 两条路，同一份数据：
                       ① SDK 实时读表 —— 只在应用保留域名下能过 origin 校验。
                          云服务端点是按 Origin 精确匹配的（实测 github.io 预检 403
                          access_denied），平台没有「加 origin 白名单」的接口，
                          所以别处访问时这条路必然失败，不是配置漏了。
                       ② 同源快照 mottos.json —— 由 perf/snapmottos.py 从云端抓下来
                          放进发布目录，同源 fetch 没有 CORS 限制，任何域名都能读。
                          代价是句子有滞后：云表改完要重跑脚本并重新发布。
                       SDK 成功就以实时数据为准（cloudWon 挡住快照）；2.5s 内没拿到
                       实时数据就上快照，保证 GitHub Pages 那边也有云端句子。 */
                    var cloudWon = false, snapTried = false;

                    function mergeList(list) {
                        if (!list || typeof list.length !== 'number') return 0;
                        var rows = [], i;
                        for (i = 0; i < list.length; i++) rows.push({ content: list[i] });
                        return mergeCloudMottos(rows);
                    }

                    /* 纪念日：同一朵云、同一个 SDK，单独读，失败不影响座右铭 */
                    function applyCdRows(rows) {
                        if (!rows || !rows.length) return 0;
                        var out = [];
                        for (var i = 0; i < rows.length; i++) {
                            var r = rows[i] || {};
                            var d = r.date instanceof Date ? r.date : new Date(String(r.date || r.target_date || '') + 'T00:00:00');
                            if (isNaN(d.getTime())) continue;
                            out.push({
                                title: String(r.title || '纪念日'),
                                date: d,
                                yearly: !!r.yearly,
                                month: d.getMonth() + 1,
                                day: d.getDate()
                            });
                        }
                        if (!out.length) return 0;
                        COUNTDOWN_ITEMS = out;
                        try { updateCountdown(selectedDate); } catch (eU) { }
                        window.__cdSource = { rows: out.length };
                        return out.length;
                    }

                    function fromSnapshot() {
                        if (cloudWon || snapTried) return;
                        snapTried = true;
                        try {
                            fetch('mottos.json', { cache: 'no-cache' }).then(function (r) {
                                return r.ok ? r.json() : null;
                            }).then(function (list) {
                                if (cloudWon) return;
                                var n = mergeList(list);
                                if (n) window.__mottoSnapshot = { rows: list.length, added: n };
                            }).catch(function () {});
                        } catch (e) {}
                        // 纪念日快照独立于座右铭：任何一边失败都不牵连另一边
                        try {
                            fetch('anniversaries.json', { cache: 'no-cache' }).then(function (r) {
                                return r.ok ? r.json() : null;
                            }).then(function (list) {
                                if (cloudWon || !list || !list.length) return;
                                window.__cdSnapshot = { applied: applyCdRows(list) };
                            }).catch(function () {});
                        } catch (e) {}
                    }

                    function run() {
                        try {
                            if (!window.WorkBuddyCloud || !window.WorkBuddyCloud.createWorkBuddyCloud) {
                                fromSnapshot(); return;
                            }
                            var cloud = window.WorkBuddyCloud.createWorkBuddyCloud(CLOUD_CFG);
                            cloud.database.from('mottos')
                                .select('content, sort_order')
                                .eq('active', true)
                                .order('sort_order', { ascending: true })
                                .limit(500)
                                .then(function (res) {
                                    if (!res || res.error) { fromSnapshot(); return; }
                                    cloudWon = true;
                                    var rows = res.data || [];
                                    window.__mottoCloud = { rows: rows.length, added: mergeCloudMottos(rows) };
                                }, function () { fromSnapshot(); });

                            cloud.database.from('anniversaries')
                                .select('title, target_date, yearly, sort_order')
                                .eq('active', true)
                                .order('sort_order', { ascending: true })
                                .limit(100)
                                .then(function (res) {
                                    var rows = (res && res.data) || [];
                                    window.__cdCloud = { rows: rows.length };
                                    applyCdRows(rows);
                                }, function () { });
                        } catch (e) { fromSnapshot(); }
                    }
                    var cs = document.createElement('script');
                    cs.src = 'https://cdn.jsdelivr.net/npm/@tencent-ai/workbuddy-cloud-sdk@dev/lib/index.global.js';
                    cs.async = true;
                    cs.onload = run;
                    cs.onerror = fromSnapshot;     // CDN 不通就上快照，再不行留本地池
                    document.head.appendChild(cs);
                    setTimeout(fromSnapshot, 2500); // SDK 迟迟不回也别干等
                })();

                TimerManager.add('weather', function() {
                    if (document.hidden) return;
                    if (!isManualCity) {
                        locateAndFetchWeather();
                    } else {
                        fetchWeather(currentLat, currentLon, currentCity);
                    }
                }, 1800000);

                TimerManager.add('calendar', function() {
                    if (document.hidden) return;
                    if (!isManualDate) {
                        selectedDate = new Date();
                        updateCalendar();
                    }
                }, 300000);

            })();

        })();
    