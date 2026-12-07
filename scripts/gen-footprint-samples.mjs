import fs from 'node:fs';

const dir = 'public/footprints/photos';
fs.mkdirSync(dir, { recursive: true });

// 16 幅不同构图的银盐底片/测绘等高线习作（无大字 SAMPLE 水印，贴合纸张暗房调性）
const palettes = [
  ['#ebe5d8', '#d7cfc0', '#b8ae9c', '#7d7466', '#4a453e'],
  ['#e8e2d5', '#d2cab9', '#afa593', '#756c5f', '#3f3b35'],
  ['#efeae0', '#dcd4c5', '#bfb5a3', '#857b6d', '#524c44'],
];

for (let i = 1; i <= 16; i++) {
  const [bg, mid1, mid2, dark, ink] = palettes[i % palettes.length];
  const seed = i * 37;
  const sunX = 180 + ((seed * 13) % 540);
  const sunY = 130 + ((seed * 7) % 110);
  const sunR = 26 + (i % 4) * 10;
  const h1 = 310 + ((seed * 5) % 90);
  const h2 = 380 + ((seed * 11) % 80);
  const p1 = `M0 ${h1} Q 240 ${h1 - 70 + (i % 5) * 22}, 480 ${h1 - 15} T 900 ${h1 - 35} L900 600 L0 600 Z`;
  const p2 = `M0 ${h2} C 260 ${h2 - 50}, 580 ${h2 + 45}, 900 ${h2 - 30} L900 600 L0 600 Z`;
  const contours = Array.from({ length: 5 }, (_, k) => {
    const y = 445 + k * 28;
    return `<path d="M0 ${y} Q ${300 + k * 40} ${y - 16 + (i % 3) * 8}, 900 ${y - 6}" fill="none" stroke="${bg}" stroke-width="1" opacity="0.45"/>`;
  }).join('\n  ');
  const grid = `<line x1="0" y1="${sunY}" x2="900" y2="${sunY}" stroke="${ink}" stroke-width="0.6" stroke-dasharray="3 5" opacity="0.18"/>
  <line x1="${sunX}" y1="0" x2="${sunX}" y2="600" stroke="${ink}" stroke-width="0.6" stroke-dasharray="3 5" opacity="0.18"/>`;

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 900 600" width="900" height="600">
  <rect width="900" height="600" fill="${bg}"/>
  ${grid}
  <circle cx="${sunX}" cy="${sunY}" r="${sunR}" fill="${mid1}" stroke="${dark}" stroke-width="1" opacity="0.85"/>
  <path d="${p1}" fill="${mid2}"/>
  <path d="${p2}" fill="${dark}"/>
  ${contours}
  <rect x="18" y="18" width="864" height="564" fill="none" stroke="${ink}" stroke-width="1" opacity="0.28"/>
</svg>\n`;
  fs.writeFileSync(`${dir}/sample-${i}.svg`, svg);
}

console.log('generated', fs.readdirSync(dir).filter((f) => f.startsWith('sample-')).length, 'sample plates');
