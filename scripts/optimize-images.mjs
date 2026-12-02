// 可选扩展能力：把原图批量转成 WebP + 缩略图。
// 用法：把照片放进 src/images/raw/，然后 npm run images:optimize
// 本机与树莓派（arm64）均可运行；默认不自动执行，避免往 SD 卡持续写入。
import sharp from 'sharp';
import { readdir, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.resolve(process.env.IMAGES_SRC || path.join(root, 'src/images/raw'));
const OUT = path.resolve(process.env.IMAGES_OUT || path.join(root, 'public/photos'));
const THUMBS = path.join(OUT, 'thumbs');
const QUALITY = Number(process.env.IMAGES_QUALITY || 82);
const THUMB_WIDTH = Number(process.env.IMAGES_THUMB_WIDTH || 640);
const EXTS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.tif', '.tiff', '.avif']);

async function main() {
  let files;
  try {
    files = await readdir(SRC);
  } catch {
    console.log(`没有原图目录 ${SRC}，跳过。`);
    return;
  }

  const images = files.filter((f) => EXTS.has(path.extname(f).toLowerCase()));
  if (images.length === 0) {
    console.log('src/images/raw/ 里没有可处理的图片，跳过。');
    return;
  }

  await mkdir(OUT, { recursive: true });
  await mkdir(THUMBS, { recursive: true });

  let ok = 0;
  let fail = 0;
  for (const f of images) {
    const name = path.basename(f, path.extname(f));
    const input = path.join(SRC, f);
    try {
      await sharp(input).rotate().webp({ quality: QUALITY }).toFile(path.join(OUT, `${name}.webp`));
      await sharp(input)
        .rotate()
        .resize({ width: THUMB_WIDTH, withoutEnlargement: true })
        .webp({ quality: 72 })
        .toFile(path.join(THUMBS, `${name}.webp`));
      ok += 1;
    } catch (err) {
      console.error(`跳过 ${f}: ${err.message}`);
      fail += 1;
    }
  }

  console.log(`完成：${ok} 张 -> ${OUT}；缩略图 -> ${THUMBS}；失败 ${fail} 张。`);
  console.log('接着在 src/content/photos/ 新建 md：image 填 photos/<名字>.webp，thumb 填 photos/thumbs/<名字>.webp');
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
