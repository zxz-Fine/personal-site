// 轻量共享动效工具（纯 transform / opacity / clip-path，遵循 prefers-reduced-motion）
export const EASE_OUT = 'cubic-bezier(.32, .72, 0, 1)';
export const EASE_SOFT = 'cubic-bezier(.22, 1, .36, 1)';

export const prefersReducedMotion = (): boolean =>
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export const isMobileViewport = (): boolean =>
  window.matchMedia('(max-width: 640px)').matches;

// 滑动指示条（用于主导航与标签筛选）：前缘先走、后缘跟进，途中轻度伸展后收拢
export function moveSlider(
  bar: HTMLElement | null,
  container: HTMLElement,
  target: HTMLElement | null,
  opts?: { instant?: boolean; duration?: number },
) {
  if (!bar) return;
  if (!target) {
    bar.style.opacity = '0';
    return;
  }
  const cRect = container.getBoundingClientRect();
  const tRect = target.getBoundingClientRect();
  const left = tRect.left - cRect.left;
  const width = tRect.width;
  const prevX = Number(bar.dataset.x ?? left);
  const prevW = Number(bar.dataset.w ?? width);

  bar.dataset.x = String(left);
  bar.dataset.w = String(width);
  bar.style.opacity = '1';

  const setFinal = () => {
    bar.style.width = `${width.toFixed(1)}px`;
    bar.style.transform = `translate3d(${left.toFixed(1)}px, 0, 0)`;
  };

  if (opts?.instant || prefersReducedMotion() || !Number.isFinite(prevX) || prevW === 0) {
    bar.getAnimations().forEach((a) => a.cancel());
    setFinal();
    return;
  }

  bar.getAnimations().forEach((a) => a.cancel());
  const dur = opts?.duration ?? (isMobileViewport() ? 280 : 210);
  const dist = left - prevX;
  const stretchW = Math.min(width * 1.28 + Math.abs(dist) * 0.18, Math.max(width, prevW) + Math.abs(dist) * 0.45);
  const midX = dist >= 0 ? prevX + dist * 0.24 : left + Math.abs(dist) * 0.16;
  const baseW = Math.max(1, width);

  bar.style.width = `${baseW.toFixed(1)}px`;
  bar.animate(
    [
      { transform: `translate3d(${prevX.toFixed(1)}px, 0, 0) scale(${(prevW / baseW).toFixed(3)}, 1)` },
      { transform: `translate3d(${midX.toFixed(1)}px, 0, 0) scale(${(stretchW / baseW).toFixed(3)}, 0.8)`, offset: 0.44 },
      { transform: `translate3d(${left.toFixed(1)}px, 0, 0) scale(1, 1)` },
    ],
    { duration: dur, easing: EASE_OUT },
  );
  bar.style.transform = `translate3d(${left.toFixed(1)}px, 0, 0)`;
}

// 通用照片 FLIP 原地破框展开（从源照片矩形平滑飞向灯箱大图终点矩形）
export function flipImageToTarget(
  img: HTMLElement,
  sourceEl: HTMLElement | null,
  opts?: { duration?: number; closing?: boolean; onFinish?: () => void },
) {
  if (!sourceEl || prefersReducedMotion()) {
    opts?.onFinish?.();
    return;
  }
  const srcRect = sourceEl.getBoundingClientRect();
  const dstRect = img.getBoundingClientRect();
  if (!srcRect.width || !srcRect.height || !dstRect.width || !dstRect.height) {
    opts?.onFinish?.();
    return;
  }
  const dx = srcRect.left + srcRect.width / 2 - (dstRect.left + dstRect.width / 2);
  const dy = srcRect.top + srcRect.height / 2 - (dstRect.top + dstRect.height / 2);
  const sx = srcRect.width / dstRect.width;
  const sy = srcRect.height / dstRect.height;
  const dur = opts?.duration ?? (isMobileViewport() ? 420 : 300);

  img.getAnimations().forEach((a) => a.cancel());
  const from = `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0) scale(${sx.toFixed(4)}, ${sy.toFixed(4)})`;
  const anim = img.animate(
    opts?.closing
      ? [{ transform: 'none', opacity: 1 }, { transform: from, opacity: 0.92 }]
      : [{ transform: from, opacity: 0.92 }, { transform: 'none', opacity: 1 }],
    { duration: dur, easing: EASE_OUT, fill: opts?.closing ? 'forwards' : 'none' },
  );
  anim.onfinish = () => opts?.onFinish?.();
  anim.oncancel = () => opts?.onFinish?.();
}
