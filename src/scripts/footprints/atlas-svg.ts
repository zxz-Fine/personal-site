import type { ChinaGeoPayload, FootprintProvince, FootprintRecord, ProvinceGeo } from './types';
import { boundsOfRings, CHINA_BOUNDS, createProjector, ringsToPath, type Projector } from './coords';

const NS = 'http://www.w3.org/2000/svg';
const el = <K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number> = {}) => {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
  return n;
};

const shortProvName = (name: string): string =>
  name.replace(/(壮族自治区|回族自治区|维吾尔自治区|自治区|特别行政区|省|市)$/, '');

const drawGraticules = (svg: SVGSVGElement, proj: Projector, stepLng: number, stepLat: number) => {
  const g = el('g', { class: 'fp-graticule' });
  const { minLng, maxLng, minLat, maxLat } = proj.bounds;
  const padLng = (maxLng - minLng) * 0.35;
  const padLat = (maxLat - minLat) * 0.35;
  const startLng = Math.ceil((minLng - padLng) / stepLng) * stepLng;
  const endLng = Math.floor((maxLng + padLng) / stepLng) * stepLng;
  const startLat = Math.ceil((minLat - padLat) / stepLat) * stepLat;
  const endLat = Math.floor((maxLat + padLat) / stepLat) * stepLat;

  for (let lng = startLng; lng <= endLng + 1e-6; lng += stepLng) {
    const pTop = proj(lng, maxLat + padLat);
    const pBot = proj(lng, minLat - padLat);
    if (pTop.x < 24 || pTop.x > proj.viewW - 24) continue;
    g.appendChild(el('line', { x1: pTop.x.toFixed(1), y1: 0, x2: pBot.x.toFixed(1), y2: proj.viewH }));
    const label = el('text', { x: (pTop.x + 4).toFixed(1), y: 15 });
    label.textContent = `${Number(lng.toFixed(1))}°E`;
    g.appendChild(label);
  }
  for (let lat = startLat; lat <= endLat + 1e-6; lat += stepLat) {
    const pLeft = proj(minLng - padLng, lat);
    const pRight = proj(maxLng + padLng, lat);
    if (pLeft.y < 22 || pLeft.y > proj.viewH - 22) continue;
    g.appendChild(el('line', { x1: 0, y1: pLeft.y.toFixed(1), x2: proj.viewW, y2: pRight.y.toFixed(1) }));
    const label = el('text', { x: 8, y: (pLeft.y - 4).toFixed(1) });
    label.textContent = `${Number(lat.toFixed(1))}°N`;
    g.appendChild(label);
  }
  svg.appendChild(g);
};

export const pickScaleBar = (pxPerKm: number): { km: number; px: number } => {
  const candidates = [5, 10, 20, 50, 100, 200, 500, 1000];
  for (const km of candidates) {
    const px = km * pxPerKm;
    if (px >= 54 && px <= 140) return { km, px };
  }
  return { km: 500, px: Math.max(48, Math.min(130, 500 * pxPerKm)) };
};

const appendDefs = (svg: SVGSVGElement) => {
  const defs = el('defs');
  const pat = el('pattern', {
    id: 'fp-visited-hatch',
    width: 7,
    height: 7,
    patternTransform: 'rotate(38)',
    patternUnits: 'userSpaceOnUse',
  });
  pat.appendChild(el('rect', { width: 7, height: 7, class: 'fp-hatch-bg' }));
  pat.appendChild(el('line', { x1: 0, y1: 0, x2: 0, y2: 7, class: 'fp-hatch-line' }));
  defs.appendChild(pat);
  svg.appendChild(defs);
};

const drawSouthChinaSea = (svg: SVGSVGElement, rings?: [number, number][][]) => {
  if (!rings?.length) return;
  const x = 868, y = 496, w = 112, h = 164;
  const g = el('g', { class: 'fp-sea-inset' });
  g.appendChild(el('rect', { x, y, width: w, height: h, class: 'fp-sea-box' }));
  const b = boundsOfRings(rings);
  const proj = createProjector(b, w, h - 22, 8);
  const shifted = (lng: number, lat: number) => {
    const p = proj(lng, lat);
    return { x: x + p.x, y: y + p.y + 4 };
  };
  for (const ring of rings) {
    g.appendChild(el('path', { d: ringsToPath([ring], shifted), class: 'fp-sea-path' }));
  }
  const t = el('text', { x: x + w / 2, y: y + h - 7, 'text-anchor': 'middle', class: 'fp-sea-label' });
  t.textContent = '南海诸岛';
  g.appendChild(t);
  svg.appendChild(g);
};

export const renderNationalSvg = (
  svg: SVGSVGElement,
  geo: ChinaGeoPayload,
  visited: FootprintProvince[],
  onSelectProvince: (name: string) => void,
  onHoverProvince?: (prov: FootprintProvince | null, ev?: PointerEvent) => void,
): Projector => {
  const W = 1000, H = 680;
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.textContent = '';
  appendDefs(svg);
  const proj = createProjector(CHINA_BOUNDS, W, H, 36);
  drawGraticules(svg, proj, 10, 10);

  const visitedMap = new Map(visited.map((p) => [p.name, p]));
  const provLayer = el('g', { class: 'fp-prov-layer' });
  const geoByName = new Map<string, ProvinceGeo>();

  for (const p of geo.provinces) {
    geoByName.set(p.name, p);
    const hit = visitedMap.get(p.name);
    const path = el('path', {
      d: ringsToPath(p.rings, proj),
      class: `fp-prov-path${hit ? ' is-visited' : ''}`,
      'data-province': p.name,
    });
    if (hit) {
      path.setAttribute('tabindex', '0');
      path.setAttribute('role', 'button');
      path.setAttribute('aria-label', `${p.name}，${hit.cityCount} 座城市，${hit.count} 条记录`);
      path.addEventListener('click', () => onSelectProvince(p.name));
      path.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelectProvince(p.name); }
      });
      path.addEventListener('pointermove', (e) => onHoverProvince?.(hit, e));
      path.addEventListener('pointerleave', () => onHoverProvince?.(null));
    }
    provLayer.appendChild(path);
  }
  svg.appendChild(provLayer);

  // 按最早到访日期串联各省测绘锚点
  const ordered = visited
    .slice()
    .sort((a, b) => (a.firstDate || '').localeCompare(b.firstDate || ''))
    .map((v) => ({ v, center: geoByName.get(v.name)?.center }))
    .filter((x): x is { v: FootprintProvince; center: [number, number] } => !!x.center);

  if (ordered.length > 1) {
    const d = ordered.map(({ center }, i) => {
      const p = proj(center[0], center[1]);
      return `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`;
    }).join(' ');
    svg.appendChild(el('path', { d, class: 'fp-national-route' }));
  }

  const markerLayer = el('g', { class: 'fp-national-markers' });
  ordered.forEach(({ v, center }) => {
    const p = proj(center[0], center[1]);
    const g = el('g', { class: 'fp-atlas-pin', transform: `translate(${p.x.toFixed(1)},${p.y.toFixed(1)})` });
    g.appendChild(el('circle', { r: 6.5, class: 'fp-pin-ring' }));
    g.appendChild(el('circle', { r: 2.8, class: 'fp-pin-core' }));
    const label = el('text', { x: 10, y: 4, class: 'fp-pin-label' });
    label.textContent = shortProvName(v.name);
    g.appendChild(label);
    g.addEventListener('click', () => onSelectProvince(v.name));
    markerLayer.appendChild(g);
  });
  svg.appendChild(markerLayer);
  drawSouthChinaSea(svg, geo.seaIslands);
  return proj;
};

export const renderProvinceSvg = (
  svg: SVGSVGElement,
  geo: ChinaGeoPayload,
  provinceName: string,
  records: FootprintRecord[],
  onSelectCity: (city: string) => void,
): Projector | null => {
  const W = 1000, H = 680;
  const target = geo.provinces.find((p) => p.name === provinceName);
  if (!target) return null;
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.textContent = '';
  appendDefs(svg);

  const b = boundsOfRings(target.rings);
  const proj = createProjector(b, W, H, 68);
  const span = Math.max(b.maxLng - b.minLng, b.maxLat - b.minLat);
  const step = span > 8 ? 2 : span > 3.5 ? 1 : 0.5;
  drawGraticules(svg, proj, step, step);

  // 邻省浅色轮廓提供地理参照，当前省用测绘斜线填充凸显
  const neighbors = el('g', { class: 'fp-prov-neighbors' });
  for (const p of geo.provinces) {
    if (p.name === provinceName) continue;
    neighbors.appendChild(el('path', { d: ringsToPath(p.rings, proj), class: 'fp-neighbor-path' }));
  }
  svg.appendChild(neighbors);
  svg.appendChild(el('path', { d: ringsToPath(target.rings, proj), class: 'fp-prov-focus' }));

  const cityMap = new Map<string, { lat: number; lng: number; count: number; firstDate: string }>();
  for (const r of records) {
    if (!r.city || !Number.isFinite(r.lat) || !Number.isFinite(r.lng)) continue;
    const prev = cityMap.get(r.city);
    if (!prev) cityMap.set(r.city, { lat: r.lat, lng: r.lng, count: 1, firstDate: r.date });
    else {
      prev.lat += r.lat;
      prev.lng += r.lng;
      prev.count += 1;
      if (r.date < prev.firstDate) prev.firstDate = r.date;
    }
  }
  const cities = [...cityMap.entries()]
    .map(([city, c]) => ({ city, lat: c.lat / c.count, lng: c.lng / c.count, count: c.count, firstDate: c.firstDate }))
    .sort((a, b) => a.firstDate.localeCompare(b.firstDate));

  if (cities.length > 1) {
    const d = cities.map((c, i) => {
      const p = proj(c.lng, c.lat);
      return `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`;
    }).join(' ');
    svg.appendChild(el('path', { d, class: 'fp-national-route' }));
  }

  const cityLayer = el('g', { class: 'fp-city-markers' });
  const placed: { x: number; y: number }[] = [];
  cities.forEach((c) => {
    const p = proj(c.lng, c.lat);
    let labelDx = 0;
    let labelDy = -13;
    let anchor = 'middle';
    for (const prev of placed) {
      if (Math.hypot(p.x - prev.x, p.y - prev.y) < 72) {
        labelDx = p.x >= prev.x ? 12 : -12;
        labelDy = p.y >= prev.y ? 16 : -10;
        anchor = p.x >= prev.x ? 'start' : 'end';
      }
    }
    placed.push(p);

    const g = el('g', {
      class: 'fp-atlas-pin is-city',
      transform: `translate(${p.x.toFixed(1)},${p.y.toFixed(1)})`,
      tabindex: '0',
      role: 'button',
      'aria-label': `${c.city}，${c.count} 条记录`,
    });
    g.appendChild(el('circle', { r: 8.5, class: 'fp-pin-ring' }));
    g.appendChild(el('circle', { r: 3.5, class: 'fp-pin-core' }));
    const label = el('text', { x: labelDx, y: labelDy, 'text-anchor': anchor, class: 'fp-city-pin-label' });
    label.textContent = `${c.city} (${String(c.count).padStart(2, '0')})`;
    g.appendChild(label);
    g.addEventListener('click', () => onSelectCity(c.city));
    g.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelectCity(c.city); }
    });
    cityLayer.appendChild(g);
  });
  svg.appendChild(cityLayer);
  return proj;
};
