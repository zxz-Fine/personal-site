// 全站共用的日期与排序，避免每个页面重复实现。
export function formatDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export function sortByDate<T extends { data: { date: Date } }>(items: T[]): T[] {
  return [...items].sort((a, b) => b.data.date.valueOf() - a.data.date.valueOf());
}
