// 把行迹 App 导出的 .xjpack 转成站点可用的足迹数据。
// 用法：
//   node scripts/import-xjpack.mjs <file.xjpack>          生成公开示例数据（脱敏/合成）
//   node scripts/import-xjpack.mjs <file.xjpack> --real   生成本地真实数据（不提交）
//
// 移植自 App 的 CoordinateConverter.kt / TrackSimplifier.kt：
//   包内坐标是 WGS84，站点边界与高德是 GCJ02，必须先转换。
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, readdir, readFile, mkdir, writeFile, rm, access } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import sharp from 'sharp';

const run = promisify(execFile);
const ROOT = path.resolve(import.meta.dirname, '..');
const OUT = path.join(ROOT, 'public', 'footprints', 'data');
const PHOTOS = path.join(ROOT, 'public', 'footprints', 'photos');

// ---- WGS84 -> GCJ02（与 App 完全一致）----
const PI = Math.PI;
const A = 6378245.0;
const EE = 0.00669342162296594323;

const outOfChina = (lat, lng) => lng < 72.004 || lng > 137.8347 || lat < 0.8293 || lat > 55.8271;
const transformLat = (x, y) => {
  let r = -100 + 2 * x + 3 * y + 0.2 * y * y + 0.1 * x * y + 0.2 * Math.sqrt(Math.abs(x));
  r += ((20 * Math.sin(6 * x * PI) + 20 * Math.sin(2 * x * PI)) * 2) / 3;
  r += ((20 * Math.sin(y * PI) + 40 * Math.sin((y / 3) * PI)) * 2) / 3;
  r += ((160 * Math.sin((y / 12) * PI) + 320 * Math.sin((y * PI) / 30)) * 2) / 3;
  return r;
};
const transformLon = (x, y) => {
  let r = 300 + x + 2 * y + 0.1 * x * x + 0.1 * x * y + 0.1 * Math.sqrt(Math.abs(x));
  r += ((20 * Math.sin(6 * x * PI) + 20 * Math.sin(2 * x * PI)) * 2) / 3;
  r += ((20 * Math.sin(x * PI) + 40 * Math.sin((x / 3) * PI)) * 2) / 3;
  r += ((150 * Math.sin((x / 12) * PI) + 300 * Math.sin((x / 30) * PI)) * 2) / 3;
  return r;
};
const delta = (lat, lng) => {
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
const wgs84ToGcj02 = (lat, lng) => {
  if (outOfChina(lat, lng)) return [lat, lng];
  const [dLat, dLng] = delta(lat, lng);
  return [lat + dLat, lng + dLng];
};

// ---- Douglas-Peucker 抽稀（与 App 一致，10m）----
const perpendicularDistance = (p, a, b) => {
  const kx = Math.cos((p[0] * PI) / 180) * 111320;
  const ky = 110540;
  const ax = a[1] * kx, ay = a[0] * ky;
  const bx = b[1] * kx, by = b[0] * ky;
  const px = p[1] * kx, py = p[0] * ky;
  const dx = bx - ax, dy = by - ay;
  if (!dx && !dy) return Math.hypot(px - ax, py - ay);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
};
const simplify = (points, epsilon = 10) => {
  if (points.length <= 2) return points;
  const keep = new Array(points.length).fill(false);
  keep[0] = true;
  keep[points.length - 1] = true;
  const segment = (start, end) => {
    if (end <= start + 1) return;
    let farthest = -1, index = -1;
    for (let i = start + 1; i < end; i++) {
      const d = perpendicularDistance(points[i], points[start], points[end]);
      if (d > farthest) { farthest = d; index = i; }
    }
    if (farthest > epsilon && index > start) {
      keep[index] = true;
      segment(start, index);
      segment(index, end);
    }
  };
  segment(0, points.length - 1);
  return points.filter((_, i) => keep[i]);
};

// ---- GPX 轨道解析 ----
const parseGpx = (xml) => {
  const tracks = [];
  for (const match of xml.matchAll(/<trk>([\s\S]*?)<\/trk>/g)) {
    const name = match[1].match(/<name>([\s\S]*?)<\/name>/)?.[1] ?? '';
    const points = [...match[1].matchAll(/<trkpt\s+lat="([^"]+)"\s+lon="([^"]+)"[^>]*>[\s\S]*?<time>([^<]+)<\/time>/g)]
      .map((m) => [Number(m[2]), Number(m[1]), m[3]]);
    tracks.push({ name, points });
  }
  return tracks;
};

const readJson = async (dir, name) => JSON.parse(await readFile(path.join(dir, name), 'utf8'));
const pad = (n) => String(n).padStart(2, '0');

// ---- 公开示例：合成数据，不含任何真实坐标/文案/照片 ----
const buildSample = () => {
  const provinces = [
    { name: '广东省', center: [113.4, 23.3], cities: ['广州', '深圳', '珠海'] },
    { name: '浙江省', center: [120.2, 29.2], cities: ['杭州', '宁波'] },
    { name: '四川省', center: [102.7, 30.6], cities: ['成都', '乐山'] },
    { name: '云南省', center: [101.5, 25.0], cities: ['昆明', '大理'] },
    { name: '福建省', center: [118.0, 26.0], cities: ['厦门', '福州'] },
  ];
  const notes = ['海边日落', '街巷小吃', '山路徒步', '旧城散步', '夜里赶路'];
  const records = [];
  const journeys = [];
  provinces.forEach((p, pi) => {
    p.cities.forEach((city, ci) => {
      const id = `sample-${pi}-${ci}`;
      const date = `2026-${pad(11 - pi)}-${pad(3 + ci * 4)}`;
      const lng = p.center[0] + ci * 0.3;
      const lat = p.center[1] + pi * 0.1;
      records.push({
        id,
        journeyId: id,
        date,
        province: p.name,
        city,
        place: `${city}·示例地点`,
        title: notes[(pi + ci) % notes.length],
        note: '示例记录，用于展示足迹模块的排版与交互。',
        category: ['SCENERY', 'FOOD', 'NOTE'][(pi + ci) % 3],
        lat, lng,
        photos: [`footprints/photos/sample-${((pi + ci) % 8) + 1}.svg`],
        source: 'sample',
      });
      journeys.push({
        id,
        date,
        title: `${city}一日`,
        destination: city,
        track: [[lng, lat, `${date}T08:00:00+08:00`], [lng + 0.2, lat + 0.1, `${date}T10:00:00+08:00`]],
      });
    });
  });
  const rollups = provinces.map((p) => ({
    name: p.name,
    count: records.filter((r) => r.province === p.name).length,
    cityCount: p.cities.length,
    firstDate: records.filter((r) => r.province === p.name).at(-1)?.date ?? '',
    lastDate: records.filter((r) => r.province === p.name)[0]?.date ?? '',
    cities: p.cities,
    cover: records.find((r) => r.province === p.name)?.photos[0] ?? '',
    summary: `${p.name}的示例足迹，展示地图、照片墙与旅迹回放。`,
    source: 'sample',
  }));
  return {
    schemaVersion: 2,
    coordinateSystem: 'GCJ02',
    sourceNote: '公开示例数据：合成内容，不含真实位置或个人照片。',
    privacy: 'public-sample',
    title: '行迹',
    subtitle: '把走过的路，摊开成一张纸',
    intro: '这是用于展示的示例足迹。',
    provinces: rollups,
    records,
    journeys,
  };
};

// ---- 真实数据：本地私有构建使用 ----
const buildReal = async (srcDir) => {
  const manifest = await readJson(srcDir, 'manifest.json');
  const plans = await readJson(srcDir, 'plans.json');
  const journeysRaw = await readJson(srcDir, 'journeys.json');
  const recordsRaw = await readJson(srcDir, 'records.json');
  const photosRaw = await readJson(srcDir, 'photos.json');
  const gpx = await readFile(path.join(srcDir, 'tracks.gpx'), 'utf8');
  const tracks = parseGpx(gpx);

  const planTitle = new Map(plans.map((p) => [p.id, p.title]));
  const photoByRecord = new Map();
  for (const p of photosRaw.filter((x) => !x.deleted)) {
    if (!photoByRecord.has(p.recordId)) photoByRecord.set(p.recordId, []);
    photoByRecord.get(p.recordId).push(p.filePath);
  }

  const records = [];
  for (const r of recordsRaw.filter((x) => !x.deleted && x.lat != null && x.lng != null)) {
    const [lng, lat] = wgs84ToGcj02(r.lat, r.lng);
    const files = photoByRecord.get(r.id) ?? [];
    const photos = [];
    for (const file of files) {
      const name = `${r.id}-${path.basename(file, path.extname(file))}.webp`;
      const source = path.join(srcDir, file);
      try {
        await sharp(source).rotate().resize({ width: 1100, withoutEnlargement: true }).webp({ quality: 72 }).toFile(path.join(PHOTOS, name));
        photos.push(`footprints/photos/${name}`);
      } catch (err) {
        console.error(`图片处理失败 ${source}: ${err.message}`);
      }
    }
    records.push({
      id: r.id,
      journeyId: r.journeyId,
      date: r.occurredAt,
      province: r.province || '广东省',
      city: r.city || '',
      place: r.placeName || r.title || '',
      title: r.title || r.placeName || '',
      note: r.note || '',
      category: r.category,
      lat,
      lng,
      photos,
      source: 'real',
    });
  }

  const journeys = journeysRaw.filter((j) => !j.deleted).map((j) => {
    const name = `${j.localDate} (${j.id})`;
    const raw = tracks.find((t) => t.name === name)?.points ?? [];
    const points = raw.filter((p) => Number.isFinite(p[0]) && Number.isFinite(p[1]));
    const simplified = simplify(points);
    return {
      id: j.id,
      date: j.localDate,
      title: planTitle.get(j.planId) || j.localDate,
      destination: '',
      track: simplified.map(([lng, lat, time]) => {
        const [glng, glat] = wgs84ToGcj02(lat, lng);
        return [glng, glat, time];
      }),
    };
  });

  const provinces = [];
  for (const [name, items] of Map.groupBy(records, (r) => r.province)) {
    provinces.push({
      name,
      count: items.length,
      cityCount: new Set(items.map((r) => r.city)).size,
      firstDate: items.at(-1)?.date ?? '',
      lastDate: items[0]?.date ?? '',
      cities: [...new Set(items.map((r) => r.city))],
      cover: items.find((r) => r.photos.length)?.photos[0] ?? '',
      summary: '',
      source: 'real',
    });
  }

  return {
    schemaVersion: 2,
    coordinateSystem: 'GCJ02',
    sourceNote: `来自 ${manifest.deviceId} 的 ${manifest.exportType} 导出，导出时间 ${manifest.exportedAt}`,
    privacy: 'private-local-only',
    title: '行迹',
    subtitle: '把走过的路，摊开成一张纸',
    intro: '',
    provinces,
    records,
    journeys,
  };
};

async function main() {
  const [input, ...flags] = process.argv.slice(2);
  if (!input) {
    console.error('用法：node scripts/import-xjpack.mjs <file.xjpack> [--real]');
    process.exitCode = 1;
    return;
  }
  const real = flags.includes('--real');
  const tmp = await mkdtemp(path.join(tmpdir(), 'xjpack-'));
  try {
    await run('tar', ['-xf', path.resolve(input), '-C', tmp]);
    await mkdir(OUT, { recursive: true });
    await mkdir(PHOTOS, { recursive: true });
    const data = real ? await buildReal(tmp) : buildSample();
    const target = path.join(OUT, real ? 'footprints.real.json' : 'footprints.json');
    await writeFile(target, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
    console.log(`生成 ${path.relative(ROOT, target)}：${data.provinces.length} 省 / ${data.records.length} 记录 / ${data.journeys.length} 旅迹`);
    if (!real) console.log('公开示例为合成数据，不含真实位置与个人照片。');
    else console.log('真实数据仅供本地构建，请勿提交 public/footprints/photos/ 与 footprints.real.json。');
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
