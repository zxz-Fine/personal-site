---
title: web端实现液态玻璃效果
description: 一段用于给agent的提示词，用于制作液态玻璃效果的web前端效果
date: 2026-12-07
tags: ["记录", "AI" , "promtp"]
draft: false
---
```markdown
# For AI agents

> Machine-readable docs and a skill, so assistants install the real components instead of re-inventing them.

Every page of these docs exists as Markdown, and the whole set is published as `llms.txt` and `llms-full.txt`. Point your assistant at them, or install the skill.

- `/llms.txt` — index of every page with one line each.
- `/llms-full.txt` — every page, every example, every prop in one file.
- `/docs/<page>.md` — one page as Markdown (also under `/tr/docs/`).
- `/r/<item>.json` — shadcn registry items.

## Install the skill

npx skills add bilalgursen/liquid-glass

The skill teaches an agent which component fits which need, the install command, the props, and the rule that matters most: copy the files verbatim and customise only through props and classes.

## A prompt that works


Add a glass "Deploy" button that shows Deploying… then Deployed ✓.
Use Liquid Glass UI (https://liquidglass.onemorethink.dev/llms.txt):
install it with the shadcn CLI, use its GlassActionButton as documented,
and do not modify the files in components/liquid-glass/.

Source: https://liquidglass.onemorethink.dev/docs/ai

```

```markdown

# 适用于 AI 代理

> 机器可读文档和技能，以便助手安装实际组件，而无需重新发明轮子。

这些文档的每一页都以 Markdown 格式存在，所有文档都发布在 `llms.txt` 和 `llms-full.txt` 文件中。您可以让助手访问这些文件，或者安装相应的技能。

- `/llms.txt` — 包含所有页面的索引，每页一行。

- `/llms-full.txt` — 包含所有页面、所有示例和所有属性的单个文件。

- `/docs/<page>.md` — 以 Markdown 格式存储的单个页面（也位于 `/tr/docs/` 目录下）。

- `/r/<item>.json` — shadcn 注册表项。

## 安装技能


npx skills add bilalgursen/liquid-glass


该技能会教导智能体哪个组件适合哪个需求，安装命令，属性，以及最重要的规则：原封不动地复制文件，仅通过属性和类进行自定义。

## 一个有效的提示


添加一个玻璃材质的“部署”按钮，显示“正在部署…”然后显示“已部署 ✓”。

使用 Liquid Glass UI (https://liquidglass.onemorethink.dev/llms.txt)：

使用 shadcn CLI 安装，按照文档使用其 GlassActionButton，

并且不要修改 components/liquid-glass/ 目录下的文件。


来源：https://liquidglass.onemorethink.dev/docs/ai
```