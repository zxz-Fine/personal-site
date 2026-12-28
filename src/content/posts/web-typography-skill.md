---
title: Web 字体排版与布局规范 Skill
description: 基于 cuvii.dev《字体排版》整理的可复用 AI Skill，涵盖层级亲密性、40ic 行宽、中英混排、断行控制、字号体系与零偏移字体加载。
date: 2026-12-28
tags:
  - skill
  - 排版
  - 设计
skillUrl: skills/cuvii-typography/SKILL.md
---

> 原文参考：[cuvii.dev · 字体排版](https://cuvii.dev/notes/zh/typography/)（延伸自 Oliver Reichenstein《Web Design is 95% Typography》、Matthew Butterick《Practical Typography》与 W3C《中文排版需求》）。

这份文档把原文中的核心排印原则整理成一份可直接交给 AI 使用的 **Web Typography Skill**。点击本页或列表中的「复制给 AI」按钮，即可复制安装提示词发送给你的编程助手。

## 层级与亲密性（内紧外松）

- 排版的本质是信息传递与注意力分配：先靠**间距与缩进**建立归属关系，再叠加字号、字重与颜色，不要在同一区域同时堆叠过多强调。
- **标题上方留白远大于下方留白**（例如 `h2` `margin: 56px 0 14px`、`h3` `margin: 34px 0 8px`），不用分隔线也能一眼分辨归属。
- 优先使用留白间距替代冗余分隔线，减少「AI 味」线条堆砌。

## 行宽、行高、字距与版面灰度

- **舒适行宽**：英文长文控制在 `45ch–65ch`；中文长文控制在约 `40ic`（随字号等比变化）。
- **相对行高**：一律用无单位倍数（正文 `1.6–1.85`，大标题收紧至 `1.1–1.28`）。避免在紧行高容器上滥用 `overflow: hidden` 裁切 `g/y/p/q/j` 降部。
- **字距（Tracking）**：字号越大越收紧（大标题 `letter-spacing: -0.02em` ~ `-0.03em`）；全大写小标签适当拉松（`+0.08em` ~ `+0.12em`）。
- **版面灰度（Typographic color）**：文字发重时，优先微调行高、字距或可变字体中间字重（如 `450`），不要盲目调淡文字颜色。
- **抗锯齿**：深色模式下关注 `-webkit-font-smoothing: antialiased` 与 `-moz-osx-font-smoothing: grayscale` 的视觉偏细效应。

## 段落断行与孤字控制

- 避免在大字号或窄栏强开 `text-align: justify`（易出现大词距「河流」）。
- 标题默认 `text-wrap: balance;` 让多行长度均衡；落地页短标题按句意手动换行。
- 正文段落开启 `text-wrap: pretty;` 自动减少行尾孤字（Runt）。
- 数值与单位间使用不换行空格 `&nbsp;`（如 `128&nbsp;GB`）。

## 字体选择与视觉大小对齐

- 小字号 UI 优先辨识度高的无衬线体（如 `Inter`、`Geist`），避免 `I/l/1` 与 `rn/m` 混淆。
- 数字纵向对齐场景使用 `font-variant-numeric: tabular-nums;`。
- 相同 `font-size` 不等于相同视觉大小：行内 `code` 应略小于正文（约 `0.85em–0.88em`），让版面灰度均匀协调。

## 中英混排细节

- 开启 `text-autospace: normal;`（Chrome 140 / Safari 18.4 / Firefox 145+），自动在汉字与西文/数字间留出约四分之一字宽，无需手动塞入空格。
- 全角标点（如句号）右侧自带半字宽留白；居中固定标题末尾带句号时注意视觉偏左。
- 固定文案可在多屏宽下给关键短词加 `white-space: nowrap;` 防断词；动态列表保持自然换行。

## 密集 UI 的字号体系

- 信息密集界面可将 `11px–16px` 细分（如 `11px / 13px / 14px / 15px`），不必只靠 `12 / 14 / 16px` 三档。
- 扫读型辅助信息用小字号 + 紧行高；阅读型正文用大字号 + 舒展行高。

## 字体加载与零偏移（CLS）

- 后备字体配合 `size-adjust`、`ascent-override`、`descent-override` 贴近网页字体度量，减少 `FOUT` 布局偏移。
- 中文字体按子集化（Subset）或 `unicode-range` 分片加载；单字切换按钮优先系统字体或 SVG。

## 推荐 CSS 基线

```css
body {
  text-autospace: normal;
  -webkit-font-smoothing: antialiased;
  -moz-osx-font-smoothing: grayscale;
}
h1, h2, h3 { text-wrap: balance; }
h1 { letter-spacing: -0.028em; line-height: 1.12; }
.prose p { text-wrap: pretty; line-height: 1.82; margin-bottom: 1.15em; }
.prose h2 { margin: 56px 0 14px; line-height: 1.28; }
.prose h3 { margin: 34px 0 8px; line-height: 1.35; }
.prose :not(pre) > code { font-size: 0.86em; }
.prose table { font-variant-numeric: tabular-nums; }
```

## 原始 Skill 文件

本页对应的原始可安装文件：[SKILL.md](/skills/cuvii-typography/SKILL.md)
