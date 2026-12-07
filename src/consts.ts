// 站点级常量集中在此，改文案/导航只需改这一个文件。
export const SITE = {
  title: 'Fine',
  subtitle: '日常 · 摄影 · 足迹 · 博客 · 笔记',
  description: '记录日常、摄影、足迹、博客与笔记的个人站点。',
  author: 'zxz',
  // href 相对 base，不带前导斜杠；布局里统一拼 import.meta.env.BASE_URL
  nav: [
    { label: '首页', href: '' },
    { label: '博客', href: 'blog/' },
    { label: '摄影', href: 'photos/' },
    { label: '足迹', href: 'footprints/' },
    { label: '笔记', href: 'notes/' },
  ],
} as const;
