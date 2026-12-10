---
title: 这个网站怎么用：完整操作手册
description: 从零开始写博客、记笔记、传照片、加新板块的详细步骤，以及发布流程和常见问题。
date: 2026-12-02
tags: ["建站", "教程", "备忘"]
draft: false
---

这是一份面向"以后自己回来看"的操作手册。网站是 Astro 生成的纯静态站，所有内容都是 `src/content/` 下的 Markdown 文件，**写内容不需要改代码**。本文按顺序讲清楚每一件事怎么做。

## 目录

- [目录](#目录)
- [1. 先理解整体结构](#1-先理解整体结构)
- [2. 本地开发与预览](#2-本地开发与预览)
- [3. 发布到 GitHub Pages](#3-发布到-github-pages)
- [4. 写一篇博客](#4-写一篇博客)
- [5. 记一条笔记](#5-记一条笔记)
- [6. 添加照片（一步完成）](#6-添加照片一步完成)
- [7. 开拓一个新板块](#7-开拓一个新板块)
- [8. 修改站点名称、导航等文案](#8-修改站点名称导航等文案)
- [9. 足迹数据导入](#9-足迹数据导入)
- [10. 常见问题与注意事项](#10-常见问题与注意事项)

## 1. 先理解整体结构

平时只会碰到下面这些位置：

| 位置 | 作用 | 要不要经常动 |
| --- | --- | --- |
| `src/content/posts/` | 博客文章（一篇一个 `.md`） | 经常 |
| `src/content/notes/` | 笔记（一篇一个 `.md`） | 经常 |
| `src/content/photos/` | 照片条目（一张一个 `.md`） | 经常 |
| `public/photos/` | 真正的图片文件 | 传照片时 |
| `src/images/raw/` | 原图暂存（不上传 Git） | 走压缩流程时 |
| `public/footprints/data/` | 足迹省市数据与行政区划边界 | 导入新足迹包时 |
| `src/consts.ts` | 站点标题、描述、作者、导航 | 偶尔 |
| `src/content.config.ts` | 定义每类内容的字段 | 加新板块时 |
| `src/pages/` | 页面模板（含列表页、详情页与足迹页） | 加新板块时 |
| `src/styles/` | 全站与足迹模块样式（`global.css` / `footprints.css`） | 想换外观时 |

其余文件（构建配置、部署脚本）保持原样即可。

内容对应关系一句话记住：

> **一个 Markdown 文件 = 一个页面，文件名 = 网址。**
> 例如 `src/content/posts/hello.md` 对应 `博客 → /blog/hello/`。

## 2. 本地开发与预览

**第 1 步：安装依赖**（只在第一次或换电脑后需要）

```bash
npm install
```

**第 2 步：启动开发服务器**

```bash
npm run dev
```

浏览器打开 `http://localhost:4321`。修改 Markdown 或样式后页面会自动刷新，不用重启。

**第 3 步：检查构建是否正常**（发布前建议做一次）

```bash
npm run build
```

构建产物在 `dist/`。如果字段写错、引用了不存在的图片路径，这里会直接报错，比线上失败更容易排查。

**第 4 步：预览构建结果**

```bash
npm run preview
```

> 说明：`dist/`、`.astro/` 都已被 Git 忽略，不需要也不应该手动提交。

## 3. 发布到 GitHub Pages

发布完全自动，不需要手动上传文件：

1. 改完内容后，像平常一样提交：
   ```bash
   git add .
   git commit -m "添加新笔记"
   git push origin main
   ```
2. 打开 GitHub 仓库的 **Actions** 标签页，可以看到名为 `Deploy to GitHub Pages` 的任务正在运行。
3. 任务成功后，等待几十秒到几分钟，访问站点地址即可看到更新：
   - 用户站：`https://<你的用户名>.github.io`
   - 项目站：`https://<你的用户名>.github.io/<仓库名>`
4. 也可以手动触发：Actions 页面 → `Deploy to GitHub Pages` → `Run workflow`。

部署流程做了什么（不用手动做，了解即可）：检出一个干净副本 → 安装 Node 24 和依赖 → 根据仓库名自动计算站点地址和子路径 → `npm run build` → 把 `dist/` 上传并发布到 Pages。

> 如果改了内容但线上没变化：先确认 push 到了 `main` 分支，再看 Actions 是否失败；浏览器缓存也可能导致旧页面，强制刷新（Ctrl+F5）试试。

## 4. 写一篇博客

**第 1 步：新建文件**

在 `src/content/posts/` 下新建一个 `.md` 文件，例如 `my-first-post.md`。文件名只能用英文、数字、连字符，它就是网址的一部分：`/blog/my-first-post/`。

**第 2 步：写头部信息（frontmatter）**

文件最上面必须用 `---` 包住一段配置：

```markdown
---
title: 我的第一篇文章
description: 这是显示在列表页的一句话摘要。
date: 2026-12-02
tags: ["生活", "随笔"]
draft: false
---
```

字段说明：

| 字段 | 必填 | 说明 |
| --- | --- | --- |
| `title` | 是 | 文章标题，显示在列表和详情页 |
| `date` | 是 | 日期，写成 `2026-12-02` 这种格式即可 |
| `description` | 否 | 摘要，显示在首页和列表页标题下方 |
| `tags` | 否 | 标签数组，写成 `["标签一", "标签二"]`，不填就是空数组 |
| `draft` | 否 | `true` 表示草稿：不出现在列表，也不生成页面。不填默认为 `false` |

**第 3 步：写正文**

在第二个 `---` 下面写标准 Markdown：

```markdown
## 小标题

正文段落。**加粗**、*斜体*、`行内代码` 都支持。

- 列表项一
- 列表项二

 ```javascript
console.log('代码块也有样式');
 ```(表示代码块)
```

> 注意： Markdown 里嵌套代码块时，外层用四个反引号更稳妥，避免和内层三个反引号冲突。

**第 4 步：本地检查**

保存后开发服务器会自动刷新，打开 `/blog/my-first-post/` 确认标题、日期、标签、正文都正确。

**第 5 步：发布**

执行第 3 节的 `git add / commit / push` 流程。

**草稿怎么用**：先把 `draft: true`，写完确认没问题后改成 `false` 再发布。草稿文件会留在仓库里，不会被访问到。

## 5. 记一条笔记

和写博客完全一样，只有两点不同：

1. 文件放在 `src/content/notes/`，网址是 `/notes/<文件名>/`；
2. 字段相同：`title`、`date`、`description`、`tags`、`draft`。

例如新建 `src/content/notes/reading-notes.md`：

```markdown
---
title: 读书笔记：某某书
description: 一些摘抄和想法。
date: 2026-12-02
tags: ["阅读"]
draft: false
---

这里写正文。
```

> 博客和笔记目前功能上没区别，只是分成了两个栏目。想改栏目名称或字段，见第 7、8 节。

## 6. 添加照片（一步完成）

现在只需要把图片放进目录，跑一条命令，脚本会读 EXIF 和 XMP、按「型号_时间」重命名、生成缩略图，并自动写好 md，**不用再一张张手写**。Lightroom 导出的照片常把型号/镜头/光圈/焦距写进 XMP 而不是 EXIF，脚本会兜底读取；快门和 ISO 若文件中确实没有，就无法生成。

**第 1 步：放图片**

| 放到哪里 | 含义 | 脚本怎么处理 |
| --- | --- | --- |
| `src/images/raw/` | 原图，需要压缩 | 转成 WebP + 缩略图；原图留在本地 |
| `src/content/photos/` | 已整理好的图片 | 原样复制到 `public/photos/` + 生成缩略图 |
| `public/photos/` | 已在站点里的图片 | 按「型号_时间」重命名 + 生成缩略图和 md |

**第 2 步：运行脚本**

```bash
npm run images:optimize
```

也可以直接双击项目根目录的 `images-optimize.bat`，效果和上面这条命令一样（窗口会停在结果上，方便看日志）。

**第 3 步：检查生成结果**

- `public/photos/<MODEL>_<YYYYMMDD_HHMMSS>.<ext>` —— 正图
- `public/photos/thumbs/<MODEL>_<YYYYMMDD_HHMMSS>.webp` —— 缩略图（宽 640）
- `public/photos/display/<MODEL>_<YYYYMMDD_HHMMSS>.webp` —— 放大查看用的中等尺寸图（宽 1600，点击放大时按需加载）
- `src/content/photos/<MODEL>_<YYYYMMDD_HHMMSS>.md` —— 自动生成的条目

生成规则：

- 文件名取 EXIF/XMP 里的型号 + 拍摄时间，例如 `NIKON_Z_30_20261121_170747.jpg`；没有型号时用 `IMG`。
- md 自动填入 `title` / `image` / `thumb` / `sourceHash` / `alt` / `date` / `camera` / `lens` / `aperture` / `shutter` / `iso` / `focalLength` / `location`（有 EXIF 才写对应字段）。
- md 与照片一一对应：`sourceHash` 记录正图的 sha256。**从 `public/photos/` 删掉照片，再跑脚本会同时删掉对应 md**（表示不想发布这张）。
- 照片被替换（哈希对不上）时，脚本会用新文件重读拍摄参数并重建缩略图/放大图；手写的标题、正文、地点等不会被覆盖，新文件读不到的字段也保留原值。
- 不会重复处理同一张图：脚本按 `src/content/photos/<名字>.md` 是否存在判断，md 不存在才会转换；已被任何 md 引用的图片（比如手写的条目）也不会被重命名。
- `public/photos/` 里还没有 md 的图片也会被扫描：自动按规则重命名并补齐 md。
- 想改压缩质量或缩略图宽度，设置 `IMAGES_QUALITY`、`IMAGES_THUMB_WIDTH` 环境变量后再运行。
- 清理旧命名的重复副本与孤立缩略图/放大图：显式加 `IMAGES_PRUNE_DUPLICATES=1`、`IMAGES_PRUNE_ORPHANS=1`，默认只提示不删除。

**字段说明**：

| 字段 | 必填 | 说明 |
| --- | --- | --- |
| `title` | 是 | 照片标题，脚本默认用「型号 · 日期」 |
| `image` | 是 | 正图路径，相对 `public/`，以 `photos/` 开头 |
| `alt` | 是 | 图片文字描述（无障碍与加载失败提示） |
| `date` | 是 | 拍摄日期，来自 EXIF |
| `thumb` | 否 | 缩略图路径，列表优先用它 |
| `camera` / `lens` | 否 | 相机与镜头型号 |
| `aperture` / `shutter` / `iso` / `focalLength` | 否 | 光圈、快门、感光度、焦距，点击放大后可见 |
| `location` | 否 | 拍摄地点；有 GPS 时脚本写入经纬度 |
| `draft` | 否 | 草稿开关 |

**摄影页**：图片按原始比例完整显示、不裁切；点击图片（或聚焦后按 Enter / 空格）放大查看大图与拍摄参数，按 Esc、点背景或「关闭」返回。

> 注意：`src/images/raw/` 被 Git 忽略，原图不会上传，请自行备份。上传的是 `public/photos/` 里的图片和 `src/content/photos/` 里的 md。

## 7. 开拓一个新板块

以新增"书影音"板块（网址 `/media/`）为例，照着做 5 步：

**第 1 步：定义内容字段**

打开 `src/content.config.ts`，在 `export const collections` 之前新增一段（复制 `posts` 那段再改）：

```ts
const media = defineCollection({
  loader: glob({ base: './src/content/media', pattern: '**/*.md' }),
  schema: z.object({
    title: z.string(),
    date: z.coerce.date(),
    rating: z.number().optional(),
    draft: z.boolean().default(false),
  }),
});
```

然后在最后一行的导出里加上它，**这步很容易忘**：

```ts
export const collections = { posts, notes, photos, media };
```

字段类型可选：`z.string()` 文本、`z.number()` 数字、`z.coerce.date()` 日期、`z.boolean()` 布尔值、`.optional()` 表示选填、`.default(...)` 表示缺省值。

**第 2 步：建内容目录**

新建 `src/content/media/`，往里放 md 文件，例如 `a-book.md`：

```markdown
---
title: 《某本书》
date: 2026-12-02
rating: 5
draft: false
---

读后感正文。
```

**第 3 步：建列表页**

新建 `src/pages/media/index.astro`，内容可以复制 `src/pages/notes/index.astro`，然后改两处：

```astro
---
import { getCollection } from 'astro:content';
// ...原有 import 不变
const media = sortByDate(await getCollection('media', ({ data }) => !data.draft));
---

<BaseLayout title="书影音">
  <div class="section-head"><h1>书影音</h1></div>
  <!-- 下面照抄 notes/index.astro 的列表渲染，变量名改成 media -->
</BaseLayout>
```

**第 4 步：建详情页**

新建 `src/pages/media/[...slug].astro`，复制 `src/pages/notes/[...slug].astro`，把集合名 `notes` 改成 `media`、变量名改成 `media`、返回链接改成 `media/`。重点是这两处：

```astro
const mediaList = await getCollection('media', ({ data }) => !data.draft);
// ...
const { Content } = await render(media);
```

**第 5 步：加入导航**

打开 `src/consts.ts`，在 `nav` 数组里加一行：

```ts
{ label: '书影音', href: 'media/' },
```

`href` 不要写开头的 `/`，布局会自动拼接站点基础路径。

**第 6 步（可选）：首页展示**

打开 `src/pages/index.astro`，照着"最近的博客"那段复制一个 `<section>`，把集合名换成 `media`、标题换成"最近的书影音"、链接换成 `${base}media/`。

完成后运行 `npm run build`，没报错就成功了。以后新增这个板块的内容，重复第 2 步即可。

## 8. 修改站点名称、导航等文案

所有站点级文案集中在 `src/consts.ts`，改这一个文件全站生效：

```ts
export const SITE = {
  title: 'Fine',                       // 站名 / Logo 文字
  subtitle: '日常 · 摄影 · 博客 · 笔记',  // 站名下方的小字
  description: '记录日常、摄影、博客与笔记的个人站点。', // 首页简介 / SEO 描述
  author: 'zxz',                       // 页脚版权署名
  nav: [ /* 导航项，见第 7 步 */ ],
};
```

想调整配色、字体、宽度等外观，改 `src/styles/global.css` 顶部的 `:root` CSS 变量，整站样式会一起变。

## 9. 足迹数据导入

足迹模块位于 `/footprints/`（页面模板 `src/pages/footprints/index.astro`，交互与测绘脚本位于 `src/scripts/footprints/`），采用「全国/省域离线矢量测绘 + 城市街道级相纸双色调详图 + 下方旅迹现场归档」架构，支持轨迹回放、暗房灯箱与亮暗双色主题。

数据来自手机行迹 App 导出的 `.xjpack` 包（本质是一个 ZIP，含 `manifest.json`、`records.json`、`photos.json`、`journeys.json`、`plans.json`、`tracks.gpx` 和 `media/`）。常用命令：

```bash
# 方式一（推荐）：双击项目根目录的「导入足迹.bat」或运行下方命令
# 自动启动局域网接收服务并弹出二维码，同 Wi-Fi 下手机扫码上传 .xjpack 后自动解包导入
npm run footprints:receive

# 方式二：手动命令行导入本地已拷贝的 .xjpack（写入本地私有文件，已被 Git 忽略）
node scripts/import-xjpack.mjs <导出的.xjpack> --real

# 2. 重新生成公开脱敏示例数据（直接写回 public/footprints/data/footprints.json，可安全提交）
node scripts/import-xjpack.mjs --sample

# 3. 重新生成 16 幅银盐等高线示例底片占位图
node scripts/gen-footprint-samples.mjs
```

- **构建读取优先级**：`npm run dev` 或 `npm run build` 时，若本地存在 `public/footprints/data/footprints.real.json` 则自动采用真实数据；不存在时自动回退至公开示例 `footprints.json`（GitHub Pages / Cloudflare Pages 线上构建始终使用脱敏示例，确保个人真实轨迹不外泄）。
- **坐标与底图容灾**：导入脚本将包内 `WGS-84` 坐标统一转换为 `GCJ-02` 并对 GPX 轨迹做 10 米 Douglas-Peucker 抽稀；城市街道层主源使用原生 `GCJ-02` 中文 `@2x` 街道瓦片，海外环境自动切换 CARTO `@2x` 并执行 `GCJ-02 → WGS-84` 逆向纠偏，离线环境自动降级为本地 `boundaries/*.json` 区县轮廓。

## 10. 常见问题与注意事项

**Q：为什么新文章没出现在列表里？**
检查：① `draft` 是不是 `true`；② 文件是否放在正确的 `src/content/` 子目录；③ 日期格式是否正确；④ 是否执行了 `npm run build` 且没有报错。

**Q：字段写错了会怎样？**
构建时会报错，并指出哪个文件的哪个字段不符合要求（比如 `date` 不是日期、必填字段缺失）。按提示改回去即可。

**Q：网址里的文件名可以中文吗？**
技术上可以，但不建议：中文文件名在 URL 里会被编码，容易出转义问题。用英文、数字、连字符最稳妥。

**Q：支持 MDX（在 Markdown 里用组件）吗？**
目前不支持，只能写标准 Markdown。需要用 JSX 组件时，要在 `astro.config.mjs` 里接入 `@astrojs/mdx` 插件。

**Q：站内搜索有吗？**
有。页头左侧的「搜索」按钮或 `Ctrl / ⌘ + K` 可打开搜索，支持中文关键词，搜索博客和笔记内容。索引由 Pagefind 在构建时生成（`npm run build` 会自动执行 `postbuild`），新增内容后重新构建即可被搜到。

**Q：想绑定自己的域名？**
设置环境变量 `SITE_URL` 为你的域名，并在 `public/` 目录放一个名为 `CNAME` 的文件（内容就是域名），然后 push 触发部署。

**Q：换部署平台（如 Cloudflare Pages）要改代码吗？**
不用。`astro.config.mjs` 只读取 `SITE_URL` 和 `BASE_PATH` 两个环境变量，按新平台的要求设置即可。

**Q：删除内容怎么删？**
直接删除对应的 `.md` 文件（照片还要删 `public/photos/` 里的图片文件），然后 push。草稿文件可以留着不删。
