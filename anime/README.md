# 肥鱼天堂（Web 版 · iPad 可直接用）

一个纯静态的番剧浏览 + 播放站，不需要服务器、不需要数据库，扔到 GitHub Pages 就能用。
iPad 上 Safari 打开，点「分享 → 添加到主屏幕」，就有一个独立图标的全屏 App 体验。

## 功能

- 目录搜索：3800+ 部番剧，本地过滤，输入即搜（离线也能搜，第一次加载后走缓存）
- 分类：类型 / 年份 / 状态 三轴筛选（类型标签来自源站 vod_class）
- 详情页：海报、年份、季度、评分、简介、多线路分集
- 播放：直连 mp4（HLS 源在 iPad 上用系统原生播放），支持续播记忆、上下集、全屏、AirPlay
- 收藏：存在浏览器本地
- 数据每 6 小时由 GitHub Action 自动重抓一次（`tools/crawl_catalog.py`）

## 目录结构

```
anime/
├── index.html
├── app.js
├── style.css
├── manifest.webmanifest     # 添加到主屏幕用的清单
├── icon-180.png / 192 / 512
├── data/
│   ├── index.json           # 目录索引（名字/海报/年份/评分/集数）
│   ├── meta.json            # 更新时间与总数
│   └── d/<id>.json          # 每部剧的分集与简介，按需加载
└── tools/crawl_catalog.py   # 抓取脚本（Actions 里跑）
```

## 为什么是「预先抓取」而不是前端调接口

番剧源站的接口没有开 CORS，浏览器直接 fetch 会被拦；公共 CORS 代理（allorigins / corsproxy 等）
实测又经常 401/522。所以改成：GitHub Action 定期在服务端把目录和剧集列表抓成静态 JSON，
前端只读自己域名的文件——没有跨域问题，也没有代理挂掉的风险。视频本身是直链 mp4，`<video>` 直接播。

## 部署

仓库 `1bleach/linealgebra-1000` 已开 Pages，本站放在 `/anime/` 子目录：

```
https://1bleach.github.io/linealgebra-1000/anime/
```

改完推到 `main`，Pages 大约 30 秒重建完成。想换独立仓库就把 `anime/` 整个目录搬过去，
仓库 Settings → Pages 选 `main` 分支根目录即可。

## 更新数据

- 自动：`.github/workflows/refresh-anime-catalog.yml`，每 6 小时一次，也可以手动 Run workflow
- 本地：

```bash
cd anime
python tools/crawl_catalog.py
```

脚本没有第三方依赖，只用标准库；约 3800 部、8 并发，10 分钟以内跑完。

## 注意

- 视频与图片都来自第三方站点（girigirilove 系），本站只做索引，版权归原站与原制作方；
  仅供学习交流，喜欢请支持正版。
- 源站改版或跑路会导致部分剧集失效，重跑抓取脚本即可刷新；彻底失效就得换源。
