# 部署到 Cloudflare Pages

项目侧已准备好：

- `public/_headers`：构建时会被复制到 `dist/_headers`，用于设置缓存和安全响应头。
- `astro.config.mjs`：仍只依赖 `SITE_URL` 与 `BASE_PATH` 两个环境变量，不绑定托管商。

GitHub Pages 的 workflow 可以保留，两边互不冲突。

## 第 1 步：创建 Pages 项目

1. 登录 Cloudflare Dashboard → **Workers & Pages** → **Create**。注意界面会同时提供 **Workers** 和 **Pages**，必须选 **Pages**。
   - 判别方法：如果配置页出现「部署命令 `npx wrangler deploy`」「API 令牌」「预览命令 `npx wrangler preview`」，说明你选的是 **Workers**，这个流程不适合本静态站，请返回重选 Pages。
2. 选择 **Connect to Git**，选中 GitHub 仓库 `zxz-Fine/personal-site`，点 **Begin setup**。
3. 构建设置：

| 项目 | 值 |
| --- | --- |
| Framework preset | Astro |
| Build command | `npm run build` |
| Build output directory | `dist` |
| Root directory | `/` |

> Cloudflare 会在 `npm run build` 后自动执行 `package.json` 里的 `postbuild`（Pagefind 建索引），无需额外配置。

## 第 2 步：环境变量

在 **Settings → Environment variables** 中添加（Production 和 Preview 都加）：

| 变量 | 根路径部署（推荐） | 说明 |
| --- | --- | --- |
| `SITE_URL` | `https://<项目名>.pages.dev` | 绑定自定义域名后改成该域名 |
| `BASE_PATH` | `/` | 根路径部署；子路径才写 `/xxx/` |
| `NODE_VERSION` | `22.22.0` | Astro 7 要求 Node ≥ 22.22；不设置会用平台默认版本，可能直接构建失败 |

`<项目名>` 是你在 Cloudflare 创建项目时填的名字，部署后地址是 `https://<项目名>.pages.dev`。若用自定义域名，`SITE_URL` 设为 `https://你的域名`，然后重新部署一次，让 sitemap 与站内链接更新。

## 第 3 步：部署与验证

1. 点 **Save and Deploy**，等待首次构建完成。
2. 打开 `https://<项目名>.pages.dev` 检查页面、图片、搜索。
3. 用命令确认缓存头生效：

```bash
curl -I https://<项目名>.pages.dev/
curl -I https://<项目名>.pages.dev/_astro/xxx.css
```

预期：

- HTML：`cache-control: public, max-age=0, must-revalidate`（新部署立即生效）
- `_astro/*` 与 `pagefind/*`：`cache-control: public, max-age=31536000, immutable`

## 第 4 步（可选）：自定义域名

1. Cloudflare DNS → 添加 `CNAME`：名称 `www`（或 `@`），目标 `<项目名>.pages.dev`。
2. Pages 项目 → **Custom domains** → 添加该域名，按提示完成验证。
3. 把环境变量 `SITE_URL` 改为自定义域名并重新部署。

## 注意事项

- Cloudflare Pages 免费版：无限带宽/请求、500 次构建/月、单文件 ≤25MiB。本项目是纯静态站、不用 Functions，成本为 $0。
- 国内访问 Cloudflare Pages 不一定比 GitHub Pages 快或稳定；若访问速度不理想，可保留 GitHub Pages 作为备用。
- 部署后新版本会立即生效；但已打开的标签页因为 ClientRouter 会预取并缓存页面，可能需要刷新一次才能看到最新内容。

## 常见失败：误用 Workers 流程

如果构建日志出现：

```
Caught error rendering /photos: Error: Failed to prerender http://localhost:4321/photos/:
Module not found: file:///bundle/chunks/sharp
```

说明创建的是 **Workers** 项目：`wrangler` 会自动启用 `@astrojs/cloudflare` 适配器，以服务端输出模式预渲染页面，试图把原生模块 `sharp` 打进 Workers bundle，而 Workers 不支持它。本站是纯静态站，不需要也不是按服务端输出设计的。解决方式只有一个：删除/忽略该 Workers 项目，重新创建 **Pages** 项目并按上面的构建设置部署。
