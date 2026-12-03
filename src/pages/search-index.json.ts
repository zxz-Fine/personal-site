import { getCollection } from 'astro:content';
import type { APIRoute } from 'astro';

// Pagefind 的中文分词对单字查询不返回结果，这里导出一份纯文本索引做兜底。
export const GET: APIRoute = async () => {
  const base = import.meta.env.BASE_URL;
  const visible = ({ data }: { data: { draft: boolean } }) => !data.draft;

  const posts = (await getCollection('posts', visible)).map((p) => ({
    title: p.data.title,
    url: `${base}blog/${p.id}/`,
    text: (p.body ?? '').replace(/\s+/g, ' '),
  }));
  const notes = (await getCollection('notes', visible)).map((n) => ({
    title: n.data.title,
    url: `${base}notes/${n.id}/`,
    text: (n.body ?? '').replace(/\s+/g, ' '),
  }));

  return new Response(JSON.stringify([...posts, ...notes]), {
    headers: { 'content-type': 'application/json; charset=utf-8' },
  });
};
