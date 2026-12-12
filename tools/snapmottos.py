#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
把云服务 mottos 表抓成本地同源快照 mottos.json。

为什么需要它：云服务端点是按 Origin 精确匹配的，只认应用保留域名
(hongdou-home.app.workbuddy.host)。GitHub Pages 的 origin 是
18752470347.github.io，预检直接 403，SDK 读不到表。
平台没有「加 origin 白名单」的接口（cloud_service / genie-baas 均无此能力），
所以在构建侧抓一份快照，让非保留域名也能显示云端句子。

服务端请求不带 Origin 头（curl/脚本场景）是 200，可以直接取。

用法：python perf/snapmottos.py
输出：mottos.json（仓库根）与 site/mottos.json，两处内容一致
"""
import json
import sys
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
ENDPOINT = "https://hongdou-home.app.workbuddy.host"
KEY = "wbpk_NPfWxeCeDgP5DWKEemapr7_fDWiJRFnK0e5D4EaE4agoqckA8Oc6HCX"
QUERY = "/.cloud/database/rest/mottos?select=content,sort_order&active=eq.true&order=sort_order.asc&limit=500"


def main():
    req = urllib.request.Request(
        ENDPOINT + QUERY,
        headers={"x-wb-webapp-access-key": KEY, "Accept": "application/json"},
    )
    try:
        with urllib.request.urlopen(req, timeout=25) as r:
            rows = json.loads(r.read().decode("utf-8"))
    except Exception as e:
        print("抓取失败：%s" % e)
        return 1

    if not isinstance(rows, list):
        print("返回不是数组：%r" % (rows,))
        return 1

    out, seen = [], set()
    for row in rows:
        t = str((row or {}).get("content") or "").strip()
        if not t or t in seen:
            continue
        seen.add(t)
        out.append(t)

    payload = json.dumps(out, ensure_ascii=False, indent=0).replace("\n", "")
    for p in (ROOT / "mottos.json", ROOT / "site" / "mottos.json"):
        p.write_text(payload + "\n", encoding="utf-8", newline="\n")
        print("写入 %s" % p.relative_to(ROOT))
    print("共 %d 句" % len(out))
    return 0


if __name__ == "__main__":
    sys.exit(main())
