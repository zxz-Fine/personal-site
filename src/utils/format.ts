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
