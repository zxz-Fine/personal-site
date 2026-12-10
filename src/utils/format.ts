// 全站共用的日期与排序，避免每个页面重复实现。
export function formatDate(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function sortByDate<T extends { data: { date: Date } }>(items: T[]): T[] {
  return [...items].sort((a, b) => b.data.date.valueOf() - a.data.date.valueOf());
}

export function isVisible<T extends { data: { draft: boolean } }>(entry: T): boolean {
  return !entry.data.draft;
}

// 共享元素名称：中文等字符转成码点，保证 CSS 标识唯一
export function vtName(id: string): string {
  return String(id).replace(/[^a-zA-Z0-9_-]/g, (c) => `-${c.charCodeAt(0).toString(16)}`);
}

// 统计文章/笔记字数与预估阅读时长（用于杂志化列表与导读栏）
export function readingStats(body?: string): { words: number; minutes: number } {
  if (!body) return { words: 0, minutes: 1 };
  const plain = body
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`[^`]*`/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[#>*_|~`-]/g, ' ');
  const cjk = (plain.match(/[\u4e00-\u9fff]/g) ?? []).length;
  const latin = (plain.match(/[A-Za-z0-9]+/g) ?? []).length;
  const words = cjk + latin;
  const minutes = Math.max(1, Math.round(words / 360));
  return { words, minutes };
}

// 拼接单张照片的胶片边码规格（如 "35mm · f/2.8 · 1/125s · ISO 400"）
export function formatPhotoSpecs(data: {
  focalLength?: number;
  aperture?: number;
  shutter?: string;
  iso?: number;
  camera?: string;
}): string {
  const parts: string[] = [];
  if (data.focalLength) parts.push(`${data.focalLength}mm`);
  if (data.aperture) parts.push(`f/${data.aperture}`);
  if (data.shutter) parts.push(data.shutter);
  if (data.iso) parts.push(`ISO ${data.iso}`);
  if (parts.length === 0 && data.camera) parts.push(data.camera);
  return parts.join(' · ');
}
