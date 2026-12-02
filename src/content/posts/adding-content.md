---
title: 添加一篇新内容
description: 最小发布流程：放文件、写 frontmatter、构建。
date: 2026-11-28
tags: ["用法"]
draft: false
---

## 1. 新建 Markdown

在 `src/content/posts/` 下新建文件，例如 `2026-12-03-a-day.md`。文件名就是 URL 里的 slug。

## 2. 写 frontmatter

```yaml
---
title: 今天
description: 一句话摘要
date: 2026-12-03
tags: ["日常"]
draft: false
---
```

`date` 用于排序和 RSS，`tags` 可以留空数组，`draft` 默认 `false`。

## 3. 本地看一眼

```bash
npm run dev
```

## 4. 发布

推送到仓库后，GitHub Pages 的 workflow 会自动构建部署。
