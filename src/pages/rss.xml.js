import rss from '@astrojs/rss';
import { getCollection } from 'astro:content';
import { SITE } from '../consts';
import { sortByDate } from '../utils/format';

export async function GET(context) {
  const posts = sortByDate(await getCollection('posts', ({ data }) => !data.draft));
  const base = import.meta.env.BASE_URL;

  return rss({
    title: SITE.title,
    description: SITE.description,
    site: context.site,
    items: posts.map((p) => ({
      title: p.data.title,
      description: p.data.description,
      pubDate: p.data.date,
      link: `${base}blog/${p.id}/`,
    })),
  });
}
