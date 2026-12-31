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
  tools: [
    {
      label: '动字工坊',
      desc: '剪辑师文字特效动画工作台',
      tag: 'MOTION',
      href: 'https://text-motion-studio.pages.dev/',
    },
    {
      label: '代码印相室',
      desc: '代码转语法高亮高清图片',
      tag: 'CODE→IMG',
      href: 'https://code-image-studio.pages.dev/',
    },
    {
      label: 'Kinetix 3D',
      desc: '创意物理动效 Studio',
      tag: '3D·FX',
      href: 'https://zxz-fine.github.io/kinetix-3d-studio/',
    },
  ],
} as const;
