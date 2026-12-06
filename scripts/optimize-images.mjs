// 图片批处理：读 EXIF、按「型号_时间」重命名、生成缩略图与照片 md。
// 用法：npm run images:optimize
//
// 扫描三个目录：
//   src/images/raw/        原图，压缩成 WebP
//   src/content/photos/    已整理好的图片，原样复制到 public/photos
//   public/photos/         已在站点里的图片，按需重命名并补 md
//
// 增量判断：src/content/photos/<名字>.md 是否存在，或图片已被某个 md 的 image 引用；两者任一命中就跳过。
// 一一对应：md 记录正图的 sha256。删掉 public/photos 里的照片会同时删掉对应 md；
// 哈希对不上则按新文件重读拍摄参数、重建缩略图和放大图，手写字段与正文保留。
import exifr from 'exifr';
import sharp from 'sharp';
import { readdir, mkdir, copyFile, rename, writeFile, readFile, access, unlink } from 'node:fs/promises';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const RAW = path.join(ROOT, 'src/images/raw');
const CONTENT = path.join(ROOT, 'src/content/photos');
const PUBLIC = path.join(ROOT, 'public/photos');
const THUMBS = path.join(PUBLIC, 'thumbs');
const DISPLAY = path.join(PUBLIC, 'display');

const QUALITY = Number(process.env.IMAGES_QUALITY || 82);
const THUMB_WIDTH = Number(process.env.IMAGES_THUMB_WIDTH || 640);
const EXTS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.tif', '.tiff', '.avif', '.heic']);
const isImage = (f) => EXTS.has(path.extname(f).toLowerCase());

async function listFiles(dir) {
  try {
    return (await readdir(dir)).filter(isImage).map((f) => path.join(dir, f));
  } catch {
    return [];
  }
}

async function sha1(file) {
  return crypto.createHash('sha1').update(await readFile(file)).digest('hex');
}

async function sha256(file) {
  return crypto.createHash('sha256').update(await readFile(file)).digest('hex');
}

// 只解析 frontmatter 顶层的简单 key: value，足够本项目使用
function frontmatterMap(text) {
  const map = {};
  const lines = text.split(/\r?\n/);
  if (lines[0]?.trim() !== '---') return map;
  for (let i = 1; i < lines.length && lines[i].trim() !== '---'; i += 1) {
    const m = lines[i].match(/^([A-Za-z][\w-]*):\s*(.*)$/);
    if (m) map[m[1]] = m[2].trim().replace(/^['"]|['"]$/g, '');
  }
  return map;
}

// 只改/加 frontmatter 的某个字段，正文和手写的其他字段原样保留
function setField(text, key, value) {
  const nl = text.includes('\r\n') ? '\r\n' : '\n';
  const lines = text.split(/\r?\n/);
  const end = lines.findIndex((line, i) => i > 0 && line.trim() === '---');
  if (end < 0) return text;
  const re = new RegExp(`^${key}:\\s*`);
  const idx = lines.findIndex((line, i) => i > 0 && i < end && re.test(line));
  if (idx >= 0) lines[idx] = `${key}: ${value}`;
  else lines.splice(end, 0, `${key}: ${value}`);
  return lines.join(nl);
}

async function mdExists(base) {
  try {
    await access(path.join(CONTENT, `${base}.md`));
    return true;
  } catch {
    return false;
  }
}

// 已被任何 md 引用的图片不再处理，避免重命名弄断手写的条目
async function referencedImages() {
  const refs = new Set();
  for (const file of await listMdFiles()) {
    try {
      const text = await readFile(file, 'utf8');
      for (const key of ['image', 'thumb']) {
        const match = text.match(new RegExp(`^${key}:\\s*"?([^"\\n]+)"?\\s*$`, 'm'));
        if (match) refs.add(match[1].trim().replace(/^\//, ''));
      }
    } catch {}
  }
  return refs;
}

async function listMdFiles() {
  try {
    return (await readdir(CONTENT))
      .filter((f) => f.endsWith('.md'))
      .map((f) => path.join(CONTENT, f));
  } catch {
    return [];
  }
}

// Lightroom 导出的 JPEG 常把 Make/Model/光圈/焦距写进 XMP 而不是 EXIF，
// 手机相册能读到这些字段就是因为这个。这里直接从 APP1 的 XMP 包里取。
async function readXmp(file) {
  const { open } = await import('node:fs/promises');
  let handle;
  try {
    handle = await open(file, 'r');
    const size = Math.min((await handle.stat()).size, 512 * 1024);
    const buffer = Buffer.alloc(size);
    await handle.read(buffer, 0, size, 0);
    const text = buffer.toString('latin1');
    const packet = text.match(/<x:xmpmeta[\s\S]*?<\/x:xmpmeta>/)?.[0] ?? '';
    const attr = (name) => {
      const value = packet.match(new RegExp(`${name}\\s*=\\s*"([^"]*)"`))?.[1];
      return value ? value.trim() : '';
    };
    const apex = Number(attr('stCamera:ApertureValue'));
    return {
      make: attr('stCamera:Make'),
      model: attr('stCamera:Model') || attr('stCamera:UniqueCameraModel'),
      lens: attr('exifEX:LensModel') || attr('stCamera:LensPrettyName') || attr('stCamera:Lens'),
      focal: Number(attr('stCamera:FocalLength')) || null,
      aperture: apex > 0 ? Math.round(Math.pow(2, apex / 2) * 10) / 10 : null,
      date: attr('photoshop:DateCreated'),
    };
  } catch {
    return {};
  } finally {
    await handle?.close();
  }
}

function pad(n) { return String(n).padStart(2, '0'); }

function dateParts(value) {
  let d = value instanceof Date ? value : null;
  if (!d && typeof value === 'string') {
    const parsed = new Date(value.replace(/^(\d{4}):(\d{2}):(\d{2})/, '$1-$2-$3').replace(' ', 'T'));
    if (!Number.isNaN(parsed.getTime())) d = parsed;
  }
  if (!d) d = new Date();
  return {
    compact: `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`,
    iso: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`,
    time: `${pad(d.getHours())}:${pad(d.getMinutes())}`,
  };
}

function formatShutter(v) {
  if (typeof v === 'string' && v.includes('/')) return `${v}s`;
  const n = Number(v);
  if (!n || !Number.isFinite(n)) return '';
  return n < 1 ? `1/${Math.round(1 / n)}s` : `${Math.round(n * 10) / 10}s`;
}

// APEX 值：光圈 N = 2^(AV/2)，快门 t = 2^(-SV)
function fromApexAperture(v) {
  const n = Number(v);
  return n ? Math.round(Math.pow(2, n / 2) * 10) / 10 : null;
}
function fromApexShutter(v) {
  const n = Number(v);
  return n ? formatShutter(Math.pow(2, -n)) : '';
}

async function readMeta(file) {
  let exif = {};
  try {
    exif = await exifr.parse(file, {
      tiff: true,
      exif: true,
      gps: true,
      makernote: true,
      translateValues: true,
      pick: [
        'DateTimeOriginal', 'CreateDate', 'Make', 'Model', 'LensModel',
        'FNumber', 'ApertureValue', 'ExposureTime', 'ShutterSpeedValue',
        'ISO', 'ISOSpeedRatings', 'PhotographicSensitivity', 'RecommendedExposureIndex',
        'FocalLength', 'ImageDescription', 'latitude', 'longitude',
      ],
    }) || {};
  } catch {
    // 没有 EXIF 的图片照常处理，只用文件时间
  }
  const { stat } = await import('node:fs/promises');
  const xmp = await readXmp(file);
  const taken = exif.DateTimeOriginal || exif.CreateDate || xmp.date;
  const dates = dateParts(taken ?? (await stat(file)).mtime);
  const model = String(exif.Model || xmp.model || '').trim();
  const make = String(exif.Make || xmp.make || '').trim();
  return {
    dates,
    nameModel: model || make || 'IMG',
    titleModel: model || '照片',
    camera: [make, model].filter(Boolean).join(' ').trim(),
    lens: String(exif.LensModel || xmp.lens || '').trim(),
    aperture: Number(exif.FNumber) || xmp.aperture || fromApexAperture(exif.ApertureValue),
    shutter: formatShutter(exif.ExposureTime) || fromApexShutter(exif.ShutterSpeedValue),
    iso: String(exif.ISO || exif.ISOSpeedRatings || exif.PhotographicSensitivity || exif.RecommendedExposureIndex || ''),
    focal: Number(exif.FocalLength) || xmp.focal,
    location: Number.isFinite(exif.latitude) && Number.isFinite(exif.longitude)
      ? `${exif.latitude.toFixed(4)}, ${exif.longitude.toFixed(4)}`
      : '',
  };
}

function safeName(s) {
  return String(s).replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'IMG';
}

function q(s) {
  return `"${String(s ?? '').replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, ' ')}"`;
}

function frontmatter(meta, image, thumb, hash) {
  const params = [
    meta.lens && `镜头 ${meta.lens}`,
    meta.aperture && `光圈 f/${meta.aperture}`,
    meta.shutter && `快门 ${meta.shutter}`,
    meta.iso && `ISO ${meta.iso}`,
    meta.focal && `焦距 ${meta.focal}mm`,
  ].filter(Boolean).join('，');

  return [
    '---',
    `title: ${q(`${meta.titleModel} · ${meta.dates.iso}`)}`,
    `image: ${q(image)}`,
    `thumb: ${q(thumb)}`,
    hash && `sourceHash: ${q(hash)}`,
    `alt: ${q(`${meta.camera || '照片'} 拍摄于 ${meta.dates.iso}`)}`,
    `date: ${meta.dates.iso}`,
    meta.camera && `camera: ${q(meta.camera)}`,
    meta.lens && `lens: ${q(meta.lens)}`,
    meta.aperture && `aperture: ${meta.aperture}`,
    meta.shutter && `shutter: ${q(meta.shutter)}`,
    meta.iso && Number(meta.iso) > 0 && `iso: ${Number(meta.iso)}`,
    meta.focal && `focalLength: ${meta.focal}`,
    meta.location && `location: ${q(meta.location)}`,
    'draft: false',
    '---',
    '',
    `拍摄于 ${meta.dates.iso} ${meta.dates.time}${params ? `，${params}` : ''}。`,
    '',
  ].filter(Boolean).join('\n');
}

async function makeThumb(file, out) {
  await sharp(file).rotate().resize({ width: THUMB_WIDTH, withoutEnlargement: true }).webp({ quality: 72 }).toFile(out);
}

async function makeDisplay(file, out) {
  await sharp(file).rotate().resize({ width: 1600, withoutEnlargement: true }).webp({ quality: 82 }).toFile(out);
}

// 照片 ←→ md 一一对应校准：
//   md 指向的照片被删掉 → 连同 md 一起清理（用户删图 = 不想发布这张）；
//   照片哈希与 md 里记录的不一致 → 用新文件重读元数据、刷新 md 并重建缩略图/放大图。
// 手写字段（title/alt/date/location/draft 等）和正文一律保留，只刷新文件决定的拍摄参数。
async function reconcile() {
  let removed = 0;
  let refreshed = 0;
  let backfilled = 0;
  const guard = async (label, fn) => {
    try {
      await fn();
      return true;
    } catch (err) {
      console.error(`跳过 ${label}: ${err.message}`);
      return false;
    }
  };

  for (const file of await listMdFiles()) {
    const text = await readFile(file, 'utf8');
    const fields = frontmatterMap(text);
    const imageRef = fields.image;
    if (!imageRef) continue;

    const imagePath = path.join(ROOT, 'public', imageRef.replace(/^\//, ''));
    const base = path.basename(file, '.md');
    let exists = true;
    try {
      await access(imagePath);
    } catch {
      exists = false;
    }

    if (!exists) {
      await unlink(file);
      removed += 1;
      console.log(`删除失效条目：${path.relative(ROOT, file)}（照片 ${imageRef} 已不存在）`);
      for (const dir of [THUMBS, DISPLAY]) {
        await unlink(path.join(dir, `${base}.webp`)).catch(() => {});
      }
      continue;
    }

    const hash = await sha256(imagePath);
    if (fields.sourceHash === hash) continue;

    if (!fields.sourceHash) {
      await writeFile(file, setField(text, 'sourceHash', q(hash)), 'utf8');
      backfilled += 1;
      console.log(`补记哈希：${path.relative(ROOT, file)}`);
      continue;
    }

    const meta = await readMeta(imagePath);
    const auto = {
      camera: meta.camera,
      lens: meta.lens,
      aperture: meta.aperture,
      shutter: meta.shutter,
      iso: Number(meta.iso) > 0 ? Number(meta.iso) : '',
      focalLength: meta.focal,
    };
    let updated = text;
    for (const [key, value] of Object.entries(auto)) {
      if (value) updated = setField(updated, key, typeof value === 'number' ? String(value) : q(value));
    }

    const thumbPath = path.join(ROOT, 'public', (fields.thumb || `photos/thumbs/${base}.webp`).replace(/^\//, ''));
    const okThumb = await guard(path.relative(ROOT, imagePath), () => makeThumb(imagePath, thumbPath));
    const okDisplay = await guard(path.relative(ROOT, imagePath), () => makeDisplay(imagePath, path.join(DISPLAY, `${base}.webp`)));

    // 派生图成功后再写哈希：失败时下次运行仍会重试，不会留下过期缩略图
    if (okThumb && okDisplay) {
      await writeFile(file, setField(updated, 'sourceHash', q(hash)), 'utf8');
      refreshed += 1;
      console.log(`照片变动，已刷新：${path.relative(ROOT, file)}`);
    } else {
      console.warn(`照片已变动但派生图生成失败，md 未更新，下次会重试：${path.relative(ROOT, file)}`);
    }
  }
  return { removed, refreshed, backfilled };
}

async function main() {
  await mkdir(PUBLIC, { recursive: true });
  await mkdir(THUMBS, { recursive: true });
  await mkdir(DISPLAY, { recursive: true });
  await mkdir(CONTENT, { recursive: true });

  const changes = await reconcile();
  const sources = [
    { dir: RAW, mode: 'compress' },
    { dir: CONTENT, mode: 'copy' },
    { dir: PUBLIC, mode: 'inplace' },
  ];
  const referenced = await referencedImages();

  let processed = 0;
  let skipped = 0;
  let removed = changes.removed;
  let failed = 0;
  const created = [];

  const guard = async (label, fn) => {
    try {
      await fn();
      return true;
    } catch (err) {
      console.error(`跳过 ${label}: ${err.message}`);
      failed += 1;
      return false;
    }
  };

  for (const { dir, mode } of sources) {
    for (const file of await listFiles(dir)) {
      if (referenced.has(`photos/${path.basename(file)}`)) {
        skipped += 1;
        continue;
      }
      const meta = await readMeta(file);
      const base = `${safeName(meta.nameModel)}_${meta.dates.compact}`;
      if (await mdExists(base)) {
        const ext = path.extname(file).toLowerCase();
        const target = path.join(PUBLIC, `${base}${ext}`);
        // 已按规则重命名过：若旧命名文件与目标文件内容一致，删掉重复副本
        if (mode === 'inplace' && path.resolve(file) !== path.resolve(target)) {
          try {
            await access(target);
            if (await sha1(file) === await sha1(target)) {
              if (process.env.IMAGES_PRUNE_DUPLICATES === '1') {
                await unlink(file);
                removed += 1;
              } else {
                console.log(`重复副本（设置 IMAGES_PRUNE_DUPLICATES=1 可清理）：${path.relative(ROOT, file)}`);
              }
            }
          } catch {}
        }
        skipped += 1;
        continue;
      }

      const ext = path.extname(file).toLowerCase();
      const image = `photos/${base}${mode === 'compress' ? '.webp' : ext}`;
      const thumb = `photos/thumbs/${base}.webp`;
      let current = file;

      if (mode === 'compress') {
        const ok = await guard(path.relative(ROOT, file), async () => {
          await sharp(file).rotate().webp({ quality: QUALITY }).toFile(path.join(PUBLIC, `${base}.webp`));
        });
        if (!ok) continue;
      } else if (mode === 'copy') {
        const target = path.join(PUBLIC, `${base}${ext}`);
        const ok = await guard(path.relative(ROOT, file), () => copyFile(file, target));
        if (!ok) continue;
      } else if (path.basename(file) !== `${base}${ext}`) {
        // public 里的图片统一改成「型号_时间」，避免 md 指向不存在的路径
        const target = path.join(PUBLIC, `${base}${ext}`);
        try {
          await rename(file, target);
          current = target;
        } catch {
          try {
            await access(target);
            if (await sha1(file) !== await sha1(target)) {
              console.warn(`跳过 ${path.relative(ROOT, file)}：目标 ${base}${ext} 已存在且内容不同`);
              skipped += 1;
              continue;
            }
            current = target; // 内容相同，直接用目标文件生成缩略图
          } catch {
            current = file; // 目标不存在，按原文件处理
          }
        }
      }

      const thumbOk = await guard(path.relative(ROOT, current), () => makeThumb(current, path.join(THUMBS, `${base}.webp`)));
      if (!thumbOk) continue;
      const hash = await sha256(path.join(ROOT, 'public', image));
      await writeFile(path.join(CONTENT, `${base}.md`), frontmatter(meta, image, thumb, hash), 'utf8');
      created.push(path.relative(ROOT, path.join(CONTENT, `${base}.md`)));
      processed += 1;
    }
  }

  // 无论 md 是否已存在，都为每张公开图片准备好适合放大的中等尺寸图
  let displays = 0;
  for (const file of await listFiles(PUBLIC)) {
    const base = path.basename(file, path.extname(file));
    const target = path.join(DISPLAY, `${base}.webp`);
    try {
      await access(target);
      continue;
    } catch {}
    const ok = await guard(path.relative(ROOT, file), () => makeDisplay(file, target));
    if (ok) displays += 1;
  }

  if (process.env.IMAGES_PRUNE_ORPHANS === '1') {
    const keep = await referencedImages();
    for (const sub of ['display', 'thumbs']) {
      const dir = path.join(PUBLIC, sub);
      for (const name of await readdir(dir).catch(() => [])) {
        const rel = `photos/${sub}/${name}`;
        if (!keep.has(rel)) {
          await unlink(path.join(dir, name));
          removed += 1;
        }
      }
    }
  }

  console.log(`处理完成：新建 ${processed} 条，刷新 ${changes.refreshed} 条，补记哈希 ${changes.backfilled} 条，跳过 ${skipped} 条，失败 ${failed} 条，清理 ${removed} 张，补生成放大图 ${displays} 张。`);
  if (created.length) console.log(`生成的 md：\n  ${created.join('\n  ')}`);
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
