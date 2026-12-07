// 坐标系互转（GCJ-02 <-> WGS-84）与余弦等比修正测绘投影
const PI = Math.PI;
const A = 6378245.0;
const EE = 0.00669342162296594323;

export const outOfChina = (lat: number, lng: number): boolean =>
  lng < 72.004 || lng > 137.8347 || lat < 0.8293 || lat > 55.8271;

const transformLat = (x: number, y: number): number => {
  let r = -100 + 2 * x + 3 * y + 0.2 * y * y + 0.1 * x * y + 0.2 * Math.sqrt(Math.abs(x));
  r += ((20 * Math.sin(6 * x * PI) + 20 * Math.sin(2 * x * PI)) * 2) / 3;
  r += ((20 * Math.sin(y * PI) + 40 * Math.sin((y / 3) * PI)) * 2) / 3;
  r += ((160 * Math.sin((y / 12) * PI) + 320 * Math.sin((y * PI) / 30)) * 2) / 3;
  return r;
};

const transformLon = (x: number, y: number): number => {
  let r = 300 + x + 2 * y + 0.1 * x * x + 0.1 * x * y + 0.1 * Math.sqrt(Math.abs(x));
  r += ((20 * Math.sin(6 * x * PI) + 20 * Math.sin(2 * x * PI)) * 2) / 3;
  r += ((20 * Math.sin(x * PI) + 40 * Math.sin((x / 3) * PI)) * 2) / 3;
  r += ((150 * Math.sin((x / 12) * PI) + 300 * Math.sin((x / 30) * PI)) * 2) / 3;
  return r;
};

const gcjDelta = (lat: number, lng: number): [number, number] => {
  const dLat = transformLat(lng - 105, lat - 35);
  const dLng = transformLon(lng - 105, lat - 35);
  const radLat = (lat / 180) * PI;
  let magic = Math.sin(radLat);
  magic = 1 - EE * magic * magic;
  const sqrtMagic = Math.sqrt(magic);
  return [
    (dLat * 180) / (((A * (1 - EE)) / (magic * sqrtMagic)) * PI),
    (dLng * 180) / ((A / sqrtMagic) * Math.cos(radLat) * PI),
  ];
};

// 二次不动点迭代逆解 GCJ-02 -> WGS-84（误差 < 0.01 米），用于海外 WGS-84 街道底图对齐
export const gcj02ToWgs84 = (lat: number, lng: number): [number, number] => {
  if (outOfChina(lat, lng)) return [lat, lng];
  let wLat = lat;
  let wLng = lng;
  for (let i = 0; i < 2; i++) {
    const [dLat, dLng] = gcjDelta(wLat, wLng);
    wLat = lat - dLat;
    wLng = lng - dLng;
  }
  return [wLat, wLng];
};

export interface Bounds {
  minLng: number;
  maxLng: number;
  minLat: number;
  maxLat: number;
}

export interface Projector {
  (lng: number, lat: number): { x: number; y: number };
  invert: (x: number, y: number) => { lng: number; lat: number };
  bounds: Bounds;
  pxPerKm: number;
  viewW: number;
  viewH: number;
}

export const boundsOfRings = (rings: [number, number][][]): Bounds => {
  let minLng = Infinity, maxLng = -Infinity, minLat = Infinity, maxLat = -Infinity;
  for (const ring of rings) {
    for (const [lng, lat] of ring) {
      if (lng < minLng) minLng = lng;
      if (lng > maxLng) maxLng = lng;
      if (lat < minLat) minLat = lat;
      if (lat > maxLat) maxLat = lat;
    }
  }
  return { minLng, maxLng, minLat, maxLat };
};

export const createProjector = (b: Bounds, viewW = 1000, viewH = 680, pad = 44): Projector => {
  const midLng = (b.minLng + b.maxLng) / 2;
  const midLat = (b.minLat + b.maxLat) / 2;
  const cosLat = Math.cos((midLat * PI) / 180);
  const spanX = Math.max(0.02, (b.maxLng - b.minLng) * cosLat);
  const spanY = Math.max(0.02, b.maxLat - b.minLat);
  const scale = Math.min((viewW - pad * 2) / spanX, (viewH - pad * 2) / spanY);

  const fn = ((lng: number, lat: number) => ({
    x: viewW / 2 + (lng - midLng) * cosLat * scale,
    y: viewH / 2 - (lat - midLat) * scale,
  })) as Projector;

  fn.invert = (x: number, y: number) => ({
    lng: midLng + (x - viewW / 2) / (cosLat * scale),
    lat: midLat - (y - viewH / 2) / scale,
  });
  fn.bounds = b;
  fn.pxPerKm = scale / 111.13;
  fn.viewW = viewW;
  fn.viewH = viewH;
  return fn;
};

export const CHINA_BOUNDS: Bounds = { minLng: 73.4, maxLng: 135.2, minLat: 18.0, maxLat: 53.7 };

export const ringsToPath = (rings: [number, number][][], project: (lng: number, lat: number) => { x: number; y: number }): string =>
  rings
    .map(
      (ring) =>
        ring
          .map(([lng, lat], i) => {
            const p = project(lng, lat);
            return `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`;
          })
          .join(' ') + 'Z',
    )
    .join(' ');
