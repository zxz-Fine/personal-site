---
name: web-typography
description: 基于《Web Design is 95% Typography》与中文排印实践的网页字体排版与布局规范 Skill。用于审查、设计或重构任何网页、博客、文档与产品界面的层级、间距、中英混排、断行、字号体系与字体加载。
---

# Web 字体排版与布局规范（Web Typography Skill）

> 整理自：[cuvii.dev · 字体排版](https://cuvii.dev/notes/zh/typography/)（致敬 Oliver Reichenstein《Web Design is 95% Typography》、Matthew Butterick《Practical Typography》与 W3C《中文排版需求》）。

当设计、编写或审查网页与 UI 界面时，按以下 7 条核心规则执行检查与优化。

## 1. 层级与亲密性（内紧外松）
- 排版的本质是信息传递与注意力分配：先靠**间距与缩进**建立归属关系，再叠加字号、字重与颜色；不要在同一区域同时堆叠过多强调。
- **标题上方间距远大于下方间距**（例如 `h2` `margin: 56px 0 14px`、`h3` `margin: 34px 0 8px`）。
- 优先使用**留白间距**替代多余的水平/垂直分隔线，减少「AI 味」线条堆砌（设置项内部名称与说明间距 `4px`，相邻分组间隔 `24px`）。

## 2. 行宽、行高、字距与版面灰度
- **舒适行宽**：英文长文控制在 `45ch–65ch`（参考 `Tailwind Typography` `65ch`）；中文长文控制在约 `40ic`（字号变化时行宽等比缩放）。
- **相对行高**：一律使用无单位倍数（正文 `1.6–1.85`，大标题收紧至 `1.1–1.28`）。行宽越长，行高适当加大；避免对紧行高容器滥用 `overflow: hidden`，防止英文字母降部（`g/y/p/q/j`）被裁切。
- **字距（Tracking）**：字号越大越收紧（大标题 `letter-spacing: -0.02em` ~ `-0.03em`）；全大写小标签适当拉松（`+0.08em` ~ `+0.12em`）。
- **版面灰度（Typographic color）**：觉得文字发重时，优先微调行高、字距或可变字体中间字重（如 `450`），不要盲目把颜色改得很浅。
- **抗锯齿**：macOS 深色背景注意 `-webkit-font-smoothing: antialiased` 与 `-moz-osx-font-smoothing: grayscale` 的视觉偏细效应。

## 3. 段落断行与孤字控制
- 左对齐段落避免严重凹槽或阶梯状 **Rag**；避免在大字号或窄栏强开 `text-align: justify`（容易产生河流状大词距）。
- 标题默认使用 `text-wrap: balance;` 让多行长度均衡；落地页短标题按句意手动换行，不拆散短语。
- 正文段落使用 `text-wrap: pretty;` 自动减少行尾孤字（Runt）。
- 数值与单位、固定词组间使用不换行空格 `&nbsp;`（如 `128&nbsp;GB`）。

## 4. 字体选择与视觉大小对齐
- 小字号 UI 优先辨识度高的无衬线体（如 `Inter`、`Geist`），避免 `I/l/1` 与 `rn/m` 混淆。
- 代码、快捷键、版本号用等宽字体；比例字体里的数字需要纵向对齐时使用 `font-variant-numeric: tabular-nums;`。
- 相同 `font-size` 不等于相同视觉大小：x 字高不同的字体混排时需校准字号；行内 `code` 应略小于正文（约 `0.85em–0.88em`），避免显得笨重抢眼。

## 5. 中英混排细节
- 开启 `text-autospace: normal;`（Chrome 140 / Safari 18.4 / Firefox 145+），由浏览器在汉字与西文/数字间自动留出约四分之一字宽，不在源码中强塞多余空格。
- 全角标点（如末尾句号）右侧自带半字宽留白；固定居中标题末尾带句号时，留意视觉偏左问题。
- 固定文案可在宽/中/窄屏下给关键短词加 `white-space: nowrap;` 防断词；动态列表与用户输入内容保持自然换行。

## 6. 密集 UI 的细粒度字号体系
- 信息密集的界面可将 `11px–16px` 细分（如 `11px` / `13px` / `14px` / `15px`），而不是只依赖 `12/14/16px` 三档。
- 扫描型辅助信息用更小字号 + 紧凑行高；阅读型正文用更大字号 + 舒展行高。

## 7. 字体加载与零偏移（CLS）
- 对后备字体使用 `size-adjust`、`ascent-override`、`descent-override` 贴近网页字体度量，减少 `FOUT` 重排。
- 中文字体按字符子集化（Subset）或 `unicode-range` 分片按需加载；单字切换按钮（如「中」）优先系统字体或 SVG。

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
