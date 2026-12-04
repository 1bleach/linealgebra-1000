# -*- coding: utf-8 -*-
"""抓取番剧目录，生成静态索引 + 每部剧集详情（gzip）。

输出（相对本文件所在目录的 ../data/）：
  data/index.json.gz    目录索引：[{i,n,p,y,a,s,r,e}]
  data/meta.json        更新时间与总数
  data/d/<id>.json.gz   单部剧的分集与简介

只依赖标准库。用法：python tools/crawl_catalog.py
"""
import urllib.request, ssl, json, os, time, gzip, threading
from concurrent.futures import ThreadPoolExecutor, as_completed

ctx = ssl.create_default_context(); ctx.check_hostname = False; ctx.verify_mode = ssl.CERT_NONE
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36"
API = "https://m3u8.girigirilove.com/api.php/Vod/"
PIC = "https://jpg.girigirilove.com/"
HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.normpath(os.path.join(HERE, "..", "data"))
lock = threading.Lock()
done = [0]

def get_json(url, retry=3):
    for i in range(retry):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA})
            with urllib.request.urlopen(req, timeout=25, context=ctx) as r:
                return json.loads(r.read().decode("utf-8", "replace"))
        except Exception:
            if i == retry - 1:
                return None
            time.sleep(1.5 * (i + 1))
    return None

def pic_url(p):
    if not p:
        return ""
    return p if p.startswith("http") else PIC + p.lstrip("/")

def write_gz(path, obj):
    raw = json.dumps(obj, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    with gzip.GzipFile(path, "wb", compresslevel=9, mtime=0) as f:
        f.write(raw)

def fetch_all_rows():
    rows, seen = [], set()
    offset, limit, total = 0, 50, None
    while True:
        j = get_json(f"{API}get_list?offset={offset}&limit={limit}")
        info = (j or {}).get("info") or {}
        batch = info.get("rows") or []
        if not batch:
            break
        total = info.get("total") or total
        for r in batch:
            vid = r.get("vod_id")
            if vid not in seen:
                seen.add(vid)
                rows.append(r)
        offset += limit
        print(f"list {len(rows)}/{total}", flush=True)
        if total and len(rows) >= total:
            break
        time.sleep(0.3)
    return rows

def detail_to_json(vid):
    j = get_json(f"{API}get_detail?vod_id={vid}")
    info = (j or {}).get("info") or {}
    if not info:
        return None
    froms = (info.get("vod_play_from") or "").split("$$$")
    plays = (info.get("vod_play_url") or "").split("$$$")
    roads = []
    for fi, blob in enumerate(plays):
        eps = []
        for item in blob.split("#"):
            if not item.strip():
                continue
            parts = item.split("$")
            if len(parts) >= 2:
                eps.append({"n": parts[0].strip(), "u": parts[-1].strip()})
        if eps:
            roads.append({"s": froms[fi] if fi < len(froms) else f"源{fi+1}", "e": eps})
    if not roads:
        return None
    content = (info.get("vod_content") or "").replace("<p>", "").replace("</p>", "\n").strip()
    return {
        "i": vid,
        "n": info.get("vod_name", ""),
        "p": pic_url(info.get("vod_pic", "")),
        "y": str(info.get("vod_year") or ""),
        "a": str(info.get("vod_area") or ""),
        "s": str(info.get("vod_score") or ""),
        "r": str(info.get("vod_remarks") or ""),
        "b": (info.get("vod_blurb") or "").strip(),
        "c": content[:800],
        "g": roads,
    }

def load_previous():
    """读上一版 index.json.gz：id -> {t: 更新时间戳, e: 集数, ...}，用来跳过没变的剧集。"""
    p = os.path.join(OUT, "index.json.gz")
    if not os.path.exists(p):
        return {}
    try:
        with gzip.open(p, "rb") as f:
            arr = json.loads(f.read().decode("utf-8"))
        return {str(x["i"]): x for x in arr}
    except Exception:
        return {}

def main():
    os.makedirs(os.path.join(OUT, "d"), exist_ok=True)
    prev = load_previous()
    rows = fetch_all_rows()
    print(f"collected {len(rows)} rows", flush=True)
    todo = []
    index = []
    for r in rows:
        vid = r.get("vod_id")
        t = str(r.get("vod_time") or "")
        old = prev.get(str(vid))
        detail_path = os.path.join(OUT, "d", f"{vid}.json.gz")
        if old and old.get("t") and old.get("t") == t and os.path.exists(detail_path):
            index.append({k: old[k] for k in ("i", "n", "p", "y", "a", "s", "r", "e")} | {"t": t})
        else:
            todo.append((vid, t))
    print(f"skip {len(index)} unchanged, fetch {len(todo)} details", flush=True)
    with ThreadPoolExecutor(max_workers=8) as ex:
        futs = {ex.submit(detail_to_json, vid): (vid, t) for vid, t in todo}
        for f in as_completed(futs):
            vid, t = futs[f]
            try:
                d = f.result()
            except Exception as e:
                d = None
                print("detail err", e, flush=True)
            if d:
                write_gz(os.path.join(OUT, "d", f"{d['i']}.json.gz"), d)
                index.append({
                    "i": d["i"], "n": d["n"], "p": d["p"], "y": d["y"],
                    "a": d["a"], "s": d["s"], "r": d["r"],
                    "e": sum(len(g["e"]) for g in d["g"]), "t": t,
                })
            elif prev.get(str(vid)):
                old = prev[str(vid)]
                index.append({k: old[k] for k in ("i", "n", "p", "y", "a", "s", "r", "e")} | {"t": t or old.get("t", "")})
            with lock:
                done[0] += 1
                if done[0] % 200 == 0:
                    print(f"detail {done[0]}/{len(todo)}", flush=True)
    index.sort(key=lambda x: x["n"])
    write_gz(os.path.join(OUT, "index.json.gz"), index)
    meta = {"updated": time.strftime("%Y-%m-%d %H:%M:%S"), "count": len(index), "source": "girigirilove"}
    with open(os.path.join(OUT, "meta.json"), "w", encoding="utf-8") as fp:
        json.dump(meta, fp, ensure_ascii=False)
    print("DONE", len(index), flush=True)

if __name__ == "__main__":
    main()
