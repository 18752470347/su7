#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
把云服务里的两张公开只读表抓成本地同源快照：
  · mottos         → mottos.json        座右铭池
  · anniversaries  → anniversaries.json  纪念日倒数

为什么要快照：云服务端点是按 Origin 精确匹配的，只认应用保留域名
(hongdou-home.app.workbuddy.host)。GitHub Pages 的 origin 是
18752470347.github.io，预检直接 403，SDK 读不到表；平台没有
「加 origin 白名单」的接口（cloud_service / genie-baas 均无此能力）。
服务端请求不带 Origin 头，是 200，所以在这里由构建侧抓。

用法：python tools/snapmottos.py
输出：mottos.json / anniversaries.json，根目录与 site/ 各一份
"""
import json
import sys
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
ENDPOINT = "https://hongdou-home.app.workbuddy.host"
KEY = "wbpk_NPfWxeCeDgP5DWKEemapr7_fDWiJRFnK0e5D4EaE4agoqckA8Oc6HCX"


def fetch(query):
    req = urllib.request.Request(
        ENDPOINT + query,
        headers={"x-wb-webapp-access-key": KEY, "Accept": "application/json"},
    )
    with urllib.request.urlopen(req, timeout=25) as r:
        return json.loads(r.read().decode("utf-8"))


def write(name, payload):
    text = json.dumps(payload, ensure_ascii=False, indent=0).replace("\n", "") + "\n"
    for p in (ROOT / name, ROOT / "site" / name):
        p.write_text(text, encoding="utf-8", newline="\n")
    print("  %-20s %d 项" % (name, len(payload)))


def main():
    ok = True

    # ① 座右铭
    try:
        rows = fetch("/.cloud/database/rest/mottos?select=content,sort_order&active=eq.true"
                     "&order=sort_order.asc&limit=500")
        out, seen = [], set()
        for row in rows or []:
            t = str((row or {}).get("content") or "").strip()
            if t and t not in seen:
                seen.add(t)
                out.append(t)
        write("mottos.json", out)
    except Exception as e:
        print("  mottos 抓取失败：%s" % e)
        ok = False

    # ② 纪念日
    try:
        rows = fetch("/.cloud/database/rest/anniversaries?select=title,target_date,yearly,sort_order"
                     "&active=eq.true&order=sort_order.asc&limit=100")
        out = []
        for row in rows or []:
            r = row or {}
            title = str(r.get("title") or "").strip()
            date = str(r.get("target_date") or "").strip()
            if not title or not date:
                continue
            out.append({"title": title, "target_date": date, "yearly": bool(r.get("yearly"))})
        write("anniversaries.json", out)
    except Exception as e:
        print("  anniversaries 抓取失败：%s" % e)
        ok = False

    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
