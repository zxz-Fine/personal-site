---
title: 站点骨架已搭好
description: 随骨架附带的示例文章，确认构建与页面渲染正常，可直接删除。
date: 2026-12-02
tags: ["建站", "示例"]
draft: false
---

这是骨架自带的示例文章，用来验证内容集合、详情页路由和 RSS 都能正常工作。

## 内容放在哪里

- 博客 / 日常 → `src/content/posts/`
- 笔记 → `src/content/notes/`
- 摄影 → `src/content/photos/`，每篇一条记录，图片放 `public/photos/`

三类内容都是普通 Markdown，新建一个文件就是新增一条内容，不需要改代码。

## 想临时藏起来

在 frontmatter 里写 `draft: true`，构建时会自动过滤掉，本地开发时仍可预览。
