import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';

// 三类内容集合，结构一致：一篇内容 = 一个 Markdown 文件。
// 新增内容只需往对应目录放文件，不需要改任何代码。
const posts = defineCollection({
  loader: glob({ base: './src/content/posts', pattern: '**/*.md' }),
  schema: z.object({
    title: z.string(),
    description: z.string().optional(),
    date: z.coerce.date(),
    tags: z.array(z.string()).default([]),
    skillUrl: z.string().optional(),
    draft: z.boolean().default(false),
  }),
});

const notes = defineCollection({
  loader: glob({ base: './src/content/notes', pattern: '**/*.md' }),
  schema: z.object({
    title: z.string(),
    description: z.string().optional(),
    date: z.coerce.date(),
    tags: z.array(z.string()).default([]),
    draft: z.boolean().default(false),
  }),
});

const photos = defineCollection({
  loader: glob({ base: './src/content/photos', pattern: '**/*.md' }),
  schema: z.object({
    title: z.string(),
    image: z.string(), // 相对 public/ 的路径，例如 photos/01.webp
    sourceHash: z.string().optional(), // 正图的 sha256，用于检测照片是否被替换
    thumb: z.string().optional(), // 缩略图，缺省时直接用 image
    alt: z.string(),
    date: z.coerce.date(),
    location: z.string().optional(),
    camera: z.string().optional(),
    lens: z.string().optional(),
    aperture: z.number().optional(),
    shutter: z.string().optional(),
    iso: z.number().optional(),
    focalLength: z.number().optional(),
    draft: z.boolean().default(false),
  }),
});

export const collections = { posts, notes, photos };
