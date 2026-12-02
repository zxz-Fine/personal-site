import rss from '@astrojs/rss';
import { getCollection } from 'astro:content';
import { SITE } from '../consts';
import { sortByDate } from '../utils/format';

export async function GET(context) {
  const posts = sortByDate(await getCollection('posts', ({ data }) => !data.draft));

  // 项目站部署在 /<repo>/ 子路径时，context.site 只含 origin、不含 base。
  // channel link 与 item link 都显式拼成绝对 URL，避免订阅地址落到站点根。
  const base = import.meta.env.BASE_URL; // '/personal-site/' 或 '/'
  const origin = context.site ?? new URL('http://localhost:4321');
  const siteUrl = new URL(base, origin).toString();
  const absolute = (path) => new URL(path, origin).toString();

  return rss({
    title: SITE.title,
    description: SITE.description,
    site: siteUrl,
    items: posts.map((p) => ({
      title: p.data.title,
      description: p.data.description,
      pubDate: p.data.date,
      link: absolute(`${base}blog/${p.id}/`),
    })),
  });
}
