---
title: 站点结构备忘
description: 三类内容集合的字段与扩展点，方便以后加功能时不用重新翻代码。
date: 2026-12-02
tags: ["建站", "备忘"]
draft: false
---

## 内容集合

定义在 `src/content.config.ts`，用 `glob()` loader 扫描三个目录：

| 集合 | 目录 | 特有字段 |
| --- | --- | --- |
| posts | `src/content/posts/` | tags |
| notes | `src/content/notes/` | tags |
| photos | `src/content/photos/` | image / thumb / alt / location / camera |

## 已配置但默认未启用的扩展点

- 自定义域名：设置 `SITE_URL`，并在 `public/` 放 `CNAME`（GitHub Pages）。
- 图片批处理：`npm run images:optimize`，把原图放 `src/images/raw/`。
- 搜索 / 双链 / 对象存储：需要时再接入，不预建。

## 部署平台

`astro.config.mjs` 只读 `SITE_URL` 与 `BASE_PATH` 两个环境变量，不绑定任何托管商。
