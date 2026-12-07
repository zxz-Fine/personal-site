import fs from 'node:fs';
const dir = 'public/footprints/photos';
fs.mkdirSync(dir, { recursive: true });
for (let i = 1; i <= 8; i++) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="900" height="600">
<rect width="900" height="600" fill="#e9e3d7"/>
<path d="M0 420 L200 260 L360 400 L540 220 L720 380 L900 250 L900 600 L0 600 Z" fill="#c8bdad"/>
<circle cx="720" cy="140" r="60" fill="#f5efe3"/>
<text x="40" y="70" font-family="serif" font-size="44" fill="#5e554a">SAMPLE ${String(i).padStart(2, '0')}</text>
<text x="40" y="560" font-family="serif" font-size="24" fill="#7b7266">示例影像 · 非真实足迹</text>
</svg>`;
  fs.writeFileSync(`${dir}/sample-${i}.svg`, svg);
}
console.log('generated', fs.readdirSync(dir).length, 'sample images');
