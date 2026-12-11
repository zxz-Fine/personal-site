// 实时天气获取（IP 静默定位 + Open-Meteo 免 Key）与零卡顿 Canvas 雨雪渲染器
// 仅在雨/雪天气运行 rAF，晴/阴/雾零动画帧；切后台与减弱动态自动暂停。

export type WeatherKind = 'clear' | 'cloudy' | 'rain' | 'snow' | 'fog';

export interface WeatherInfo {
  kind: WeatherKind;
  temp: number | null;
  city: string;
  fetchedAt: number;
}

export const WEATHER_LABELS: Record<WeatherKind, string> = {
  clear: '晴',
  cloudy: '阴',
  rain: '雨',
  snow: '雪',
  fog: '雾',
};

const CACHE_KEY = 'fine:weather:v1';
const OVERRIDE_KEY = 'fine:weather:override';
const CACHE_TTL = 20 * 60 * 1000;

export const mapWmoCode = (code: number): WeatherKind => {
  if (code === 45 || code === 48) return 'fog';
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'snow';
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82) || (code >= 95 && code <= 99)) return 'rain';
  if (code >= 2 && code <= 3) return 'cloudy';
  return 'clear';
};

const fetchJson = async (url: string, ms = 3500) => {
  const ctrl = new AbortController();
  const timer = window.setTimeout(() => ctrl.abort(), ms);
  try {
    const res = await fetch(url, { signal: ctrl.signal });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
  }
};

const resolveCoords = async (): Promise<{ lat: number; lon: number; city: string } | null> => {
  const g1 = await fetchJson('https://get.geojs.io/v1/ip/geo.json');
  if (g1 && g1.latitude && g1.longitude) {
    return { lat: Number(g1.latitude), lon: Number(g1.longitude), city: String(g1.city || '') };
  }
  const g2 = await fetchJson('https://ipwho.is/');
  if (g2 && g2.success !== false && g2.latitude != null && g2.longitude != null) {
    return { lat: Number(g2.latitude), lon: Number(g2.longitude), city: String(g2.city || '') };
  }
  return null;
};

export async function fetchVisitorWeather(): Promise<WeatherInfo | null> {
  try {
    const cached = JSON.parse(sessionStorage.getItem(CACHE_KEY) || 'null') as WeatherInfo | null;
    if (cached && Date.now() - cached.fetchedAt < CACHE_TTL) return cached;
  } catch {}

  const loc = await resolveCoords();
  if (!loc || !Number.isFinite(loc.lat) || !Number.isFinite(loc.lon)) return null;
  const api = `https://api.open-meteo.com/v1/forecast?latitude=${loc.lat.toFixed(3)}&longitude=${loc.lon.toFixed(3)}&current=weather_code,temperature_2m&timezone=auto`;
  const data = await fetchJson(api, 4000);
  const cur = data?.current;
  if (!cur || typeof cur.weather_code !== 'number') return null;

  const info: WeatherInfo = {
    kind: mapWmoCode(cur.weather_code),
    temp: typeof cur.temperature_2m === 'number' ? Math.round(cur.temperature_2m) : null,
    city: loc.city,
    fetchedAt: Date.now(),
  };
  try { sessionStorage.setItem(CACHE_KEY, JSON.stringify(info)); } catch {}
  return info;
}

export const getWeatherOverride = (): WeatherKind | '' => {
  try {
    const v = sessionStorage.getItem(OVERRIDE_KEY) || '';
    return v in WEATHER_LABELS ? (v as WeatherKind) : '';
  } catch { return ''; }
};

export const setWeatherOverride = (kind: WeatherKind | '') => {
  try {
    if (kind) sessionStorage.setItem(OVERRIDE_KEY, kind);
    else sessionStorage.removeItem(OVERRIDE_KEY);
  } catch {}
};

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  len: number;
  r: number;
  alpha: number;
  phase: number;
  rot: number;
  vrot: number;
  variant: number;
}

// 预绘制 3 种六角冰晶雪花离屏纹理（48×48px），每帧仅走 drawImage 零路径重算
const buildSnowSprites = (dark: boolean): HTMLCanvasElement[] => {
  const S = 48, C = S / 2, R = 19;
  const strokeCrystal = (g: CanvasRenderingContext2D, variant: number, color: string, width: number) => {
    g.strokeStyle = color;
    g.lineWidth = width;
    g.lineCap = 'round';
    g.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3;
      const cos = Math.cos(a), sin = Math.sin(a);
      g.moveTo(C, C);
      g.lineTo(C + cos * R, C + sin * R);
      const tiers = variant === 0 ? [0.46, 0.74] : variant === 1 ? [0.58] : [0.68];
      const barbLen = variant === 0 ? [5.4, 4.2] : variant === 1 ? [6.4] : [3.8];
      tiers.forEach((t, ti) => {
        const bx = C + cos * R * t, by = C + sin * R * t;
        for (const side of [-1, 1]) {
          const ba = a + side * 0.92;
          g.moveTo(bx, by);
          g.lineTo(bx + Math.cos(ba) * barbLen[ti], by + Math.sin(ba) * barbLen[ti]);
        }
      });
    }
    g.stroke();
    if (variant !== 2) {
      g.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = (i * Math.PI) / 3;
        const hx = C + Math.cos(a) * 4.2, hy = C + Math.sin(a) * 4.2;
        if (i === 0) g.moveTo(hx, hy);
        else g.lineTo(hx, hy);
      }
      g.closePath();
      g.stroke();
    }
  };
  return [0, 1, 2].map((variant) => {
    const off = document.createElement('canvas');
    off.width = S;
    off.height = S;
    const g = off.getContext('2d');
    if (g) {
      if (!dark) strokeCrystal(g, variant, 'rgba(68, 74, 82, 0.34)', 2.4);
      strokeCrystal(g, variant, dark ? 'rgba(243, 238, 228, 0.9)' : 'rgba(255, 254, 250, 0.96)', 1.35);
    }
    return off;
  });
};

export function createWeatherCanvas(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext('2d');
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  let kind: WeatherKind = 'clear';
  let w = 0, h = 0, dpr = 1;
  let rafId = 0;
  let windTarget = 0, wind = 0;
  let particles: Particle[] = [];
  let snowLight: HTMLCanvasElement[] | null = null;
  let snowDark: HTMLCanvasElement[] | null = null;

  const resize = () => {
    dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    w = window.innerWidth;
    h = window.innerHeight;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    if (ctx) ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };

  const seed = (mode: 'rain' | 'snow') => {
    const mobile = w < 640;
    const count = mode === 'rain' ? (mobile ? 30 : 54) : (mobile ? 22 : 38);
    particles = Array.from({ length: count }, (_, idx) => {
      const depth = 0.42 + Math.random() * 0.58;
      return mode === 'rain'
        ? { x: Math.random() * w, y: Math.random() * h, vx: -1.4 * depth, vy: (8.5 + Math.random() * 5.5) * depth, len: 14 + 14 * depth, r: 0.75 + 0.45 * depth, alpha: 0.1 + 0.14 * depth, phase: 0, rot: 0, vrot: 0, variant: 0 }
        : { x: Math.random() * w, y: Math.random() * h, vx: (Math.random() - 0.5) * 0.35, vy: (0.48 + Math.random() * 0.78) * depth, len: 0, r: 10 + 13 * depth, alpha: 0.36 + 0.46 * depth, phase: Math.random() * Math.PI * 2, rot: Math.random() * Math.PI * 2, vrot: (Math.random() - 0.5) * 0.014, variant: idx % 3 };
    });
  };

  const drawFrame = (animate: boolean) => {
    if (!ctx) return;
    ctx.clearRect(0, 0, w, h);
    if (kind !== 'rain' && kind !== 'snow') return;
    const dark = document.documentElement.getAttribute('data-color-mode') === 'dark';
    wind += (windTarget - wind) * 0.05;

    if (kind === 'rain') {
      ctx.lineCap = 'round';
      for (const p of particles) {
        if (animate) {
          p.x += p.vx + wind * 2.4;
          p.y += p.vy;
          if (p.y > h + 24) { p.y = -24; p.x = Math.random() * (w + 160) - 80; }
          if (p.x < -80) p.x = w + 60;
          else if (p.x > w + 80) p.x = -60;
        }
        ctx.strokeStyle = dark ? `rgba(218, 212, 200, ${p.alpha})` : `rgba(58, 52, 44, ${p.alpha})`;
        ctx.lineWidth = p.r;
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x + (p.vx + wind * 2.4) * 1.9, p.y + p.len);
        ctx.stroke();
      }
    } else {
      const sprites = dark ? (snowDark ??= buildSnowSprites(true)) : (snowLight ??= buildSnowSprites(false));
      for (const p of particles) {
        if (animate) {
          p.phase += 0.014;
          p.rot += p.vrot;
          p.x += p.vx + Math.sin(p.phase) * 0.38 + wind * 1.1;
          p.y += p.vy;
          if (p.y > h + 24) { p.y = -24; p.x = Math.random() * w; }
          if (p.x < -24) p.x = w + 24;
          else if (p.x > w + 24) p.x = -24;
        }
        ctx.save();
        ctx.globalAlpha = dark ? p.alpha * 0.78 : p.alpha;
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.drawImage(sprites[p.variant], -p.r / 2, -p.r / 2, p.r, p.r);
        ctx.restore();
      }
    }
  };

  const loop = () => {
    rafId = 0;
    if (document.hidden || (kind !== 'rain' && kind !== 'snow')) return;
    drawFrame(true);
    rafId = window.requestAnimationFrame(loop);
  };

  const stop = () => {
    if (rafId) { window.cancelAnimationFrame(rafId); rafId = 0; }
  };

  const setWeather = (next: WeatherKind) => {
    kind = next;
    stop();
    resize();
    if (kind === 'rain' || kind === 'snow') {
      seed(kind);
      if (reduced.matches) drawFrame(false);
      else if (!document.hidden) rafId = window.requestAnimationFrame(loop);
    } else if (ctx) {
      ctx.clearRect(0, 0, w, h);
    }
  };

  const setWind = (normX: number) => { windTarget = normX; };

  window.addEventListener('resize', () => { resize(); if (kind === 'rain' || kind === 'snow') seed(kind); }, { passive: true });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stop();
    else if ((kind === 'rain' || kind === 'snow') && !reduced.matches && !rafId) rafId = window.requestAnimationFrame(loop);
  });

  resize();
  return { setWeather, setWind };
}
