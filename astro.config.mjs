import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';

// 部署平台做成可替换配置：不写死任何托管商。
// 本地预览：不设环境变量 -> http://localhost:4321 , base = /
// GitHub Pages 项目站：SITE_URL=https://<owner>.github.io  BASE_PATH=/<repo>
// GitHub Pages 用户站 / 自定义域名：SITE_URL=https://<域名>  BASE_PATH=/
// Cloudflare Pages：SITE_URL=https://<project>.pages.dev  BASE_PATH=/
const SITE_URL = process.env.SITE_URL || 'http://localhost:4321';
// 统一补尾部斜杠：Astro 的 import.meta.env.BASE_URL 原样返回 base，
// 若为 '/personal-site' 则页面中 `${base}blog/` 会拼成 '/personal-siteblog/'。
const rawBase = process.env.BASE_PATH || '/';
const BASE_PATH = rawBase === '/' ? '/' : `${rawBase.replace(/\/+$/, '')}/`;

export default defineConfig({
  site: SITE_URL,
  base: BASE_PATH,
  output: 'static',
  // 站内导航：链接进入视口就预取目标页，点击近乎瞬时。
  // ClientRouter 默认 prefetchAll:true 用 hover 策略，但本站 TTFB 高，hover 来不及完成。
  prefetch: { defaultStrategy: 'viewport' },
  // 代码块跟随站点明暗模式，避免默认深色主题与纸张配色冲突
  markdown: {
    shikiConfig: {
      themes: { light: 'github-light', dark: 'github-dark' },
    },
  },
  // 仅保留静态站基础能力。以下为后续扩展点，默认不启用（需要时再接入）：
  //   @astrojs/mdx / Pagefind 搜索 / R2 图床 / Quartz 双链笔记 / 自定义域名 CNAME
  integrations: [sitemap()],
});
