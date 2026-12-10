// 把行迹 App 导出的 .xjpack 转成站点可用的足迹数据。
// 用法：
//   node scripts/import-xjpack.mjs <file.xjpack>          生成公开示例数据（脱敏/合成）
//   node scripts/import-xjpack.mjs <file.xjpack> --real   生成本地真实数据（不提交）
//
// 移植自 App 的 CoordinateConverter.kt / TrackSimplifier.kt：
//   包内坐标是 WGS84，站点边界与高德是 GCJ02，必须先转换。
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, readFile, mkdir, writeFile, rm } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

sharp.cache(false);

const run = promisify(execFile);
const ROOT = path.resolve(import.meta.dirname, '..');
const OUT = path.join(ROOT, 'public', 'footprints', 'data');
const PHOTOS = path.join(ROOT, 'public', 'footprints', 'photos');
const LOCAL_TMP = path.join(ROOT, '.local-imports');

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
const readJsonOpt = async (dir, name, fallback) => {
  try { return JSON.parse(await readFile(path.join(dir, name), 'utf8')); } catch { return fallback; }
};
const pad = (n) => String(n).padStart(2, '0');

// ---- 公开示例：合成数据，不含任何真实个人轨迹/照片，但使用真实城市街区坐标以便街道级预览 ----
const buildSample = () => {
  const provinces = [
    {
      name: '广东省',
      cities: [
        { name: '广州', spots: [['沙面岛江畔', 23.1066, 113.2438], ['东山口新河浦', 23.1235, 113.2966], ['海珠桥南岸', 23.1128, 113.2665]] },
        { name: '深圳', spots: [['深圳湾公园日出剧场', 22.4956, 113.9518], ['华侨城创意文化园', 22.5385, 113.9912], ['莲花山山顶广场', 22.5536, 114.0582]] },
        { name: '珠海', spots: [['情侣中路海滨泳场', 22.2568, 113.5825], ['野狸岛日月贝', 22.2902, 113.5812], ['香洲港防波堤', 22.2815, 113.5742]] },
      ],
    },
    {
      name: '浙江省',
      cities: [
        { name: '杭州', spots: [['北山街断桥残雪', 30.2588, 120.1516], ['南山路中国美院旁', 30.2422, 120.1592], ['满觉陇石屋洞', 30.2176, 120.1302]] },
        { name: '宁波', spots: [['老外滩三江口', 29.8806, 121.5572], ['天一阁月湖西岸', 29.8712, 121.5388], ['鼓楼沿历史街区', 29.8775, 121.5456]] },
      ],
    },
    {
      name: '四川省',
      cities: [
        { name: '成都', spots: [['人民公园鹤鸣茶社', 30.6582, 104.0568], ['玉林西路街口', 30.6295, 104.0598], ['望江楼锦江岸', 30.6312, 104.0906]] },
        { name: '乐山', spots: [['肖公嘴三江汇流处', 29.5516, 103.7655], ['张公桥老街', 29.5632, 103.7628], ['乌尤寺山径', 29.5398, 103.7735]] },
      ],
    },
    {
      name: '云南省',
      cities: [
        { name: '昆明', spots: [['翠湖公园九曲桥', 25.0492, 102.7036], ['文林街老书店旁', 25.0538, 102.7008], ['滇池海埂长堤', 24.9625, 102.6552]] },
        { name: '大理', spots: [['人民路东段街巷', 25.6942, 100.1658], ['龙龛码头洱海边', 25.6548, 100.1812], ['才村湿地栈道', 25.7016, 100.1876]] },
      ],
    },
    {
      name: '福建省',
      cities: [
        { name: '厦门', spots: [['沙坡尾避风坞', 24.4382, 118.0886], ['八市开禾路口', 24.4578, 118.0785], ['黄厝海滨环岛路', 24.4426, 118.1528]] },
        { name: '福州', spots: [['三坊七巷衣锦坊', 26.0852, 119.2962], ['烟台山乐群路', 26.0468, 119.3136], ['解放大桥闽江畔', 26.0518, 119.3102]] },
      ],
    },
  ];
  const titles = ['江畔暮色', '街巷穿行', '旧城寻访', '山径拾阶', '海岸漫步'];
  const notes = [
    '傍晚沿水岸慢走，退潮后的石阶还留着湿气，远处灯火次第亮起。',
    '穿过老街区的骑楼与树影，在转角小店停下来喝了一杯热茶。',
    '午后光线斜切过砖墙，街口行人不多，适合把步子放慢。',
    '顺着石板坡道往高处走，风穿过树梢，视野在半山处忽然开阔。',
    '沿着海岸步道一直走到尽头，海风微咸，云层压得很低。',
  ];
  const records = [];
  const journeys = [];
  provinces.forEach((p, pi) => {
    p.cities.forEach((cityObj, ci) => {
      const city = cityObj.name;
      const journeyId = `sample-${pi}-${ci}`;
      const trackPts = [];
      cityObj.spots.forEach(([spotName, lat, lng], k) => {
        const id = `${journeyId}-${k}`;
        const date = `2026-${pad(11 - pi)}-${pad(3 + ci * 4 + k * 2)}`;
        trackPts.push([lat, lng, `${date}T${pad(9 + k * 3)}:20:00+08:00`]);
        if (k < cityObj.spots.length - 1) {
          const next = cityObj.spots[k + 1];
          trackPts.push([
            Number(((lat + next[1]) / 2 + 0.003).toFixed(5)),
            Number(((lng + next[2]) / 2 - 0.002).toFixed(5)),
            `${date}T${pad(10 + k * 3)}:40:00+08:00`,
          ]);
        }
        records.push({
          id,
          journeyId,
          date,
          province: p.name,
          city,
          place: `${city} · ${spotName}`,
          title: titles[(pi * 2 + ci + k) % titles.length],
          note: notes[(pi + ci * 2 + k) % notes.length],
          category: ['SCENERY', 'FOOD', 'NOTE'][(pi + ci + k) % 3],
          lat,
          lng,
          photos: [`photos/sample-${((pi * 5 + ci * 3 + k) % 16) + 1}.svg`],
          source: 'sample',
        });
      });
      const jDate = `2026-${pad(11 - pi)}-${pad(3 + ci * 4)}`;
      journeys.push({ id: journeyId, date: jDate, title: `${city}行记`, destination: city, track: trackPts });
    });
  });
  const dateRange = (items) => {
    const sorted = items.map((r) => r.date.slice(0, 10)).filter(Boolean).sort();
    return [sorted[0] ?? '', sorted.at(-1) ?? ''];
  };
  const rollups = provinces.map((p) => {
    const provRecords = records.filter((r) => r.province === p.name);
    const [firstDate, lastDate] = dateRange(provRecords);
    return {
      name: p.name,
      count: provRecords.length,
      cityCount: p.cities.length,
      firstDate,
      lastDate,
      cities: p.cities.map((c) => c.name),
      cover: provRecords[0]?.photos[0] ?? '',
      summary: `收录 ${p.cities.map((c) => c.name).join('、')} 共 ${provRecords.length} 处现场记录。`,
      source: 'sample',
    };
  });
  return {
    schemaVersion: 2,
    coordinateSystem: 'GCJ02',
    sourceNote: '公开示例数据：合成路线与底片占位图，不含个人隐私轨迹。',
    privacy: 'public-sample',
    title: '足迹',
    subtitle: '山川与街巷的空间归档',
    intro: '按地理坐标与时间线整理的旅途现场记录。',
    provinces: rollups,
    records,
    journeys,
  };
};

// ---- 真实数据：本地私有构建使用 ----
const buildReal = async (srcDir) => {
  const manifest = await readJsonOpt(srcDir, 'manifest.json', { deviceId: 'unknown', exportType: 'trip', exportedAt: new Date().toISOString() });
  const plans = await readJsonOpt(srcDir, 'plans.json', []);
  const journeysRaw = await readJsonOpt(srcDir, 'journeys.json', []);
  const recordsRaw = await readJsonOpt(srcDir, 'records.json', []);
  const photosRaw = await readJsonOpt(srcDir, 'photos.json', []);
  const gpx = await readFile(path.join(srcDir, 'tracks.gpx'), 'utf8').catch(() => '');
  const tracks = parseGpx(gpx);

  const planTitle = new Map(plans.map((p) => [p.id, p.title]));
  const photoByRecord = new Map();
  for (const p of photosRaw.filter((x) => !x.deleted)) {
    if (!photoByRecord.has(p.recordId)) photoByRecord.set(p.recordId, []);
    photoByRecord.get(p.recordId).push(p.filePath);
  }

  const records = [];
  for (const r of recordsRaw.filter((x) => !x.deleted && x.lat != null && x.lng != null)) {
    const [lat, lng] = wgs84ToGcj02(r.lat, r.lng);
    const files = photoByRecord.get(r.id) ?? [];
    const photos = [];
    for (const file of files) {
      const name = `${r.id}-${path.basename(file, path.extname(file))}.webp`;
      const source = path.join(srcDir, file);
      try {
        const buf = await readFile(source);
        await sharp(buf).rotate().resize({ width: 1100, withoutEnlargement: true }).webp({ quality: 72 }).toFile(path.join(PHOTOS, name));
        photos.push(`photos/${name}`);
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
        const [glat, glng] = wgs84ToGcj02(lat, lng);
        return [glat, glng, time];
      }),
    };
  });

  return {
    exportType: manifest.exportType || 'trip',
    payload: {
      schemaVersion: 2,
      coordinateSystem: 'GCJ02',
      sourceNote: `来自 ${manifest.deviceId} 的 ${manifest.exportType || 'trip'} 导出，导出时间 ${manifest.exportedAt}`,
      privacy: 'private-local-only',
      title: '足迹',
      subtitle: '山川与街巷的空间归档',
      intro: '',
      provinces: rollupProvinces(records),
      records,
      journeys,
    },
  };
};

const rollupProvinces = (records) => {
  const provinces = [];
  for (const [name, items] of Map.groupBy(records, (r) => r.province || '未知')) {
    const dates = items.map((r) => String(r.date || '').slice(0, 10)).filter(Boolean).sort();
    provinces.push({
      name,
      count: items.length,
      cityCount: new Set(items.map((r) => r.city).filter(Boolean)).size,
      firstDate: dates[0] ?? '',
      lastDate: dates.at(-1) ?? '',
      cities: [...new Set(items.map((r) => r.city).filter(Boolean))],
      cover: items.find((r) => r.photos?.length)?.photos[0] ?? '',
      summary: '',
      source: 'real',
    });
  }
  return provinces;
};

const mergeRealPayload = (existing, incoming) => {
  const recMap = new Map((existing.records ?? []).map((r) => [r.id, r]));
  for (const r of incoming.records ?? []) recMap.set(r.id, r);
  const records = [...recMap.values()].sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));

  const jMap = new Map((existing.journeys ?? []).map((j) => [j.id, j]));
  for (const j of incoming.journeys ?? []) jMap.set(j.id, j);
  const journeys = [...jMap.values()].sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));

  return {
    ...existing,
    ...incoming,
    provinces: rollupProvinces(records),
    records,
    journeys,
  };
};

async function main() {
  const args = process.argv.slice(2);
  if (args.includes('--sample')) {
    await mkdir(OUT, { recursive: true });
    const data = buildSample();
    const target = path.join(OUT, 'footprints.json');
    await writeFile(target, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
    console.log(`生成 ${path.relative(ROOT, target)}：${data.provinces.length} 省 / ${data.records.length} 记录 / ${data.journeys.length} 旅迹`);
    return;
  }
  const [input, ...flags] = args;
  if (!input) {
    console.error('用法：node scripts/import-xjpack.mjs <file.xjpack> [--real] [--replace] | --sample');
    process.exitCode = 1;
    return;
  }
  const real = flags.includes('--real');
  const replace = flags.includes('--replace');
  await mkdir(LOCAL_TMP, { recursive: true });
  const tmp = await mkdtemp(path.join(LOCAL_TMP, '.tmp-xjpack-'));
  try {
    await run('tar', ['-xf', path.resolve(input), '-C', tmp]);
    await mkdir(OUT, { recursive: true });
    await mkdir(PHOTOS, { recursive: true });
    const target = path.join(OUT, real ? 'footprints.real.json' : 'footprints.json');
    let data;
    let modeNote = '';
    if (real) {
      const { exportType, payload } = await buildReal(tmp);
      const shouldMerge = !replace && exportType !== 'full';
      const existing = shouldMerge ? await readJsonOpt(OUT, 'footprints.real.json', null) : null;
      if (existing) {
        data = mergeRealPayload(existing, payload);
        modeNote = `（单行程 ${exportType} 已增量合并：本次 ${payload.records.length} 记录 / ${payload.journeys.length} 旅迹）`;
      } else {
        data = payload;
        modeNote = `（${exportType === 'full' ? '全量覆盖' : `单行程 ${exportType} 首次导入`}）`;
      }
    } else {
      data = buildSample();
    }
    await writeFile(target, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
    console.log(`生成 ${path.relative(ROOT, target)}${modeNote}：共 ${data.provinces.length} 省 / ${data.records.length} 记录 / ${data.journeys.length} 旅迹`);
    if (!real) console.log('公开示例为合成数据，不含真实位置与个人照片。');
    else console.log('真实数据仅供本地构建，请勿提交 public/footprints/photos/ 与 footprints.real.json。');
  } finally {
    await rm(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 120 }).catch(() => {});
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
