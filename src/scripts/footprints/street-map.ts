import 'maplibre-gl/dist/maplibre-gl.css';
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import type { Map as MLMap, StyleSpecification } from 'maplibre-gl';
import type { FootprintJourney, FootprintRecord } from './types';
import { boundsOfRings, createProjector, gcj02ToWgs84, ringsToPath } from './coords';

type TileProvider = 'amap' | 'carto' | 'offline';

interface DistrictFeature {
  name: string;
  center?: [number, number];
  rings: [number, number][][];
}

export interface StreetMapCallbacks {
  onSelectRecord: (recordId: string) => void;
  onReplayStep?: (recordId: string) => void;
  onReplayEnd?: () => void;
  onCoordMove?: (lat: number, lng: number, zoom: number) => void;
}

const buildRasterStyle = (provider: 'amap' | 'carto'): StyleSpecification => {
  const tiles =
    provider === 'amap'
      ? [1, 2, 3, 4].map(
          (n) => `https://webrd0${n}.is.autonavi.com/appmaptile?lang=zh_cn&size=1&scale=2&style=8&x={x}&y={y}&z={z}`,
        )
      : ['a', 'b', 'c', 'd'].map((s) => `https://${s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}@2x.png`);

  return {
    version: 8,
    sources: {
      streets: {
        type: 'raster',
        tiles,
        tileSize: 256,
        maxzoom: 18,
      },
    },
    layers: [
      {
        id: 'streets-layer',
        type: 'raster',
        source: 'streets',
        paint: { 'raster-fade-duration': 160 },
      },
    ],
  };
};

const NS = 'http://www.w3.org/2000/svg';
const svgNode = <K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number> = {}) => {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  return el;
};

export class StreetMapController {
  private host: HTMLElement;
  private glWrap: HTMLElement;
  private overlaySvg: SVGSVGElement;
  private pinsWrap: HTMLElement;
  private baseUrl: string;
  private cb: StreetMapCallbacks;
  private map: MLMap | null = null;
  private mlLib: typeof import('maplibre-gl') | null = null;
  private pinNodes: { el: HTMLButtonElement; rec: FootprintRecord }[] = [];
  private provider: TileProvider = 'amap';
  private providerHealthy = false;
  private tileErrors = 0;
  private districts: DistrictFeature[] = [];
  private loadedCity = '';
  private records: FootprintRecord[] = [];
  private activeRecordId = '';
  private trackPoints: [number, number, string?][] = [];
  private replayRaf = 0;
  private replayProgress = -1; // -1 表示未回放，0..1 表示回放进度
  private ro: ResizeObserver;

  constructor(host: HTMLElement, baseUrl: string, cb: StreetMapCallbacks) {
    this.host = host;
    this.baseUrl = baseUrl;
    this.cb = cb;
    this.glWrap = document.createElement('div');
    this.glWrap.className = 'fp-gl-canvas-host';
    this.overlaySvg = svgNode('svg', { class: 'fp-street-overlay', 'aria-hidden': 'true' });
    this.pinsWrap = document.createElement('div');
    this.pinsWrap.className = 'fp-pins-layer';
    this.pinsWrap.addEventListener(
      'wheel',
      (e) => {
        if (!this.map) return;
        e.preventDefault();
        const rect = this.host.getBoundingClientRect();
        const around = this.map.unproject([e.clientX - rect.left, e.clientY - rect.top]);
        const step = -e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.0025);
        this.map.zoomTo(this.map.getZoom() + step, { around, duration: 0 });
      },
      { passive: false },
    );
    this.host.append(this.glWrap, this.overlaySvg, this.pinsWrap);
    this.ro = new ResizeObserver(() => {
      this.map?.resize();
      this.syncOverlay();
    });
    this.ro.observe(this.host);
  }

  private toMapLngLat(lat: number, lng: number): [number, number] {
    if (this.provider === 'carto') {
      const [wLat, wLng] = gcj02ToWgs84(lat, lng);
      return [wLng, wLat];
    }
    return [lng, lat];
  }

  async ensureMap(centerLat: number, centerLng: number): Promise<void> {
    if (this.map || this.provider === 'offline') return;
    try {
      this.mlLib = await import('maplibre-gl');
      this.mlLib.setWorkerUrl(maplibreWorkerUrl);
      const [lng, lat] = this.toMapLngLat(centerLat, centerLng);
      this.map = new this.mlLib.Map({
        container: this.glWrap,
        style: buildRasterStyle(this.provider),
        center: [lng, lat],
        zoom: 12.5,
        attributionControl: false,
        dragRotate: false,
        pitchWithRotate: false,
      });
      this.map.on('move', () => {
        this.syncOverlay();
        if (this.map && this.cb.onCoordMove) {
          const c = this.map.getCenter();
          this.cb.onCoordMove(c.lat, c.lng, this.map.getZoom());
        }
      });
      this.map.on('resize', () => this.syncOverlay());
      this.map.on('sourcedata', (ev) => {
        if (ev.sourceId === 'streets' && ev.isSourceLoaded) this.providerHealthy = true;
      });
      this.map.on('error', (ev) => {
        const msg = String(ev?.error?.message ?? '');
        if (ev?.error?.name === 'AbortError' || /abort|cancel/i.test(msg)) return;
        this.handleTileError();
      });
    } catch {
      this.provider = 'offline';
    }
  }

  private handleTileError(): void {
    if (this.providerHealthy) return;
    this.tileErrors += 1;
    if (this.tileErrors < 4) return;
    this.tileErrors = 0;
    if (this.provider === 'amap' && this.map) {
      this.provider = 'carto';
      this.map.setStyle(buildRasterStyle('carto'));
      this.rebuildMarkers();
      this.fitAll(false);
    } else if (this.provider === 'carto') {
      this.provider = 'offline';
      this.clearMarkers();
      this.map?.remove();
      this.map = null;
      this.glWrap.hidden = true;
      this.syncOverlay();
    }
  }

  async loadCityBoundary(city: string): Promise<void> {
    if (!city || city === this.loadedCity) return;
    this.loadedCity = city;
    this.districts = [];
    try {
      const res = await fetch(`${this.baseUrl}footprints/data/boundaries/${encodeURIComponent(city)}.json`);
      if (!res.ok) return;
      const geo = await res.json();
      for (const f of geo.features ?? []) {
        const rings: [number, number][][] = [];
        const geom = f.geometry ?? {};
        if (geom.type === 'Polygon') {
          for (const r of geom.coordinates ?? []) rings.push(r);
        } else if (geom.type === 'MultiPolygon') {
          for (const poly of geom.coordinates ?? []) for (const r of poly) rings.push(r);
        }
        if (rings.length) {
          this.districts.push({ name: f.properties?.name ?? '', center: f.properties?.center, rings });
        }
      }
    } catch {
      // 无离线边界文件时静默跳过
    }
  }

  async renderCity(city: string, records: FootprintRecord[], journey: FootprintJourney | null, activeId: string): Promise<void> {
    this.stopReplay();
    this.records = records.filter((r) => Number.isFinite(r.lat) && Number.isFinite(r.lng));
    this.activeRecordId = activeId;
    this.trackPoints =
      journey && journey.track && journey.track.length > 1
        ? journey.track
        : this.records.slice().sort((a, b) => a.date.localeCompare(b.date)).map((r) => [r.lat, r.lng, r.date]);

    const first = this.records[0];
    if (!first) return;
    await Promise.all([this.ensureMap(first.lat, first.lng), this.loadCityBoundary(city)]);
    this.map?.resize();
    this.rebuildMarkers();
    this.fitAll(false);
    this.syncOverlay();
  }

  private clearMarkers(): void {
    this.pinsWrap.textContent = '';
    this.pinNodes = [];
  }

  private rebuildMarkers(): void {
    this.clearMarkers();
    this.records.forEach((r, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `fp-street-pin${r.id === this.activeRecordId ? ' is-active' : ''}`;
      btn.dataset.recordId = r.id;
      btn.setAttribute('aria-label', `${r.title || r.place}`);
      const no = document.createElement('span');
      no.className = 'fp-street-pin-no';
      no.textContent = String(idx + 1).padStart(2, '0');
      const tip = document.createElement('span');
      tip.className = 'fp-street-pin-tip';
      tip.textContent = r.title || r.place;
      btn.append(no, tip);
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.cb.onSelectRecord(r.id);
      });
      this.pinsWrap.appendChild(btn);
      this.pinNodes.push({ el: btn, rec: r });
    });
  }

  setActiveRecord(recordId: string, panTo = true): void {
    this.activeRecordId = recordId;
    for (const { el } of this.pinNodes) {
      el.classList.toggle('is-active', el.dataset.recordId === recordId);
    }
    const rec = this.records.find((r) => r.id === recordId);
    if (rec && panTo && this.map) {
      const [lng, lat] = this.toMapLngLat(rec.lat, rec.lng);
      this.map.easeTo({ center: [lng, lat], zoom: Math.max(this.map.getZoom(), 14.5), duration: 420 });
    }
    this.syncOverlay();
  }

  fitAll(animate = true): void {
    if (!this.map || !this.mlLib || !this.records.length) {
      this.syncOverlay();
      return;
    }
    if (this.records.length === 1 && this.trackPoints.length <= 1) {
      const [lng, lat] = this.toMapLngLat(this.records[0].lat, this.records[0].lng);
      this.map.easeTo({ center: [lng, lat], zoom: 14, duration: animate ? 380 : 0 });
      return;
    }
    const bounds = new this.mlLib.LngLatBounds();
    for (const r of this.records) bounds.extend(this.toMapLngLat(r.lat, r.lng));
    for (const [lat, lng] of this.trackPoints) bounds.extend(this.toMapLngLat(lat, lng));
    this.map.fitBounds(bounds, { padding: 72, maxZoom: 15.2, duration: animate ? 420 : 0 });
  }

  zoomBy(delta: number): void {
    if (!this.map) return;
    this.map.easeTo({ zoom: this.map.getZoom() + delta, duration: 200 });
  }

  syncOverlay(): void {
    const w = this.host.clientWidth || 800;
    const h = this.host.clientHeight || 560;
    this.overlaySvg.setAttribute('viewBox', `0 0 ${w} ${h}`);
    this.overlaySvg.textContent = '';

    let project: (lng: number, lat: number) => { x: number; y: number };
    if (this.map) {
      project = (lng: number, lat: number) => {
        const [mLng, mLat] = this.toMapLngLat(lat, lng);
        return this.map!.project([mLng, mLat]);
      };
    } else {
      const allRings = this.districts.flatMap((d) => d.rings);
      const b = allRings.length
        ? boundsOfRings(allRings)
        : boundsOfRings([this.records.map((r) => [r.lng, r.lat] as [number, number])]);
      project = createProjector(b, w, h, 48);
    }

    // 区县边界轮廓：低对比虚线（离线兜底时同时加浅底填充）
    const distGroup = svgNode('g', { class: `fp-district-group${this.map ? '' : ' is-offline'}` });
    for (const d of this.districts) {
      distGroup.appendChild(svgNode('path', { d: ringsToPath(d.rings, project), class: 'fp-district-path' }));
    }
    this.overlaySvg.appendChild(distGroup);

    // GPX 旅迹线与回放游标
    if (this.trackPoints.length >= 2) {
      const pts = this.trackPoints.map(([lat, lng]) => project(lng, lat));
      const fullD = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
      this.overlaySvg.appendChild(svgNode('path', { d: fullD, class: 'fp-track-bg' }));

      const limit = this.replayProgress >= 0 ? this.replayProgress * (pts.length - 1) : pts.length - 1;
      const whole = Math.floor(limit);
      const frac = limit - whole;
      const drawn = pts.slice(0, whole + 1);
      if (whole < pts.length - 1 && frac > 0) {
        drawn.push({
          x: pts[whole].x + (pts[whole + 1].x - pts[whole].x) * frac,
          y: pts[whole].y + (pts[whole + 1].y - pts[whole].y) * frac,
        });
      }
      if (drawn.length >= 2) {
        const activeD = drawn.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
        this.overlaySvg.appendChild(svgNode('path', { d: activeD, class: 'fp-track-line' }));
      }
      if (this.replayProgress >= 0 && drawn.length) {
        const head = drawn[drawn.length - 1];
        this.overlaySvg.appendChild(svgNode('circle', { cx: head.x.toFixed(1), cy: head.y.toFixed(1), r: 5.5, class: 'fp-playhead' }));
      }
    }

    // 编号打点与轨迹线共用同一 project(lng, lat) 逐帧同步，缩放/平移零偏移（在线与离线统一）
    for (const { el, rec } of this.pinNodes) {
      const p = project(rec.lng, rec.lat);
      el.style.transform = `translate3d(${p.x.toFixed(2)}px, ${p.y.toFixed(2)}px, 0) translate(-50%, -50%)`;
    }
  }

  isReplaying(): boolean {
    return this.replayRaf !== 0;
  }

  stopReplay(): void {
    if (this.replayRaf) {
      cancelAnimationFrame(this.replayRaf);
      this.replayRaf = 0;
    }
    if (this.replayProgress >= 0) {
      this.replayProgress = -1;
      this.syncOverlay();
      this.cb.onReplayEnd?.();
    }
  }

  toggleReplay(): boolean {
    if (this.replayRaf) {
      this.stopReplay();
      return false;
    }
    if (this.trackPoints.length < 2) return false;
    this.fitAll(false);
    const durationMs = Math.min(7200, Math.max(3000, this.trackPoints.length * 420));
    const start = performance.now();
    let lastNotified = '';

    const step = (now: number) => {
      const t = Math.min(1, (now - start) / durationMs);
      this.replayProgress = t;
      const idx = Math.floor(t * (this.trackPoints.length - 1));
      const curTime = this.trackPoints[idx]?.[2];
      if (curTime) {
        const reached = this.records.filter((r) => r.date <= curTime.slice(0, 10)).at(-1);
        if (reached && reached.id !== lastNotified) {
          lastNotified = reached.id;
          this.cb.onReplayStep?.(reached.id);
        }
      }
      this.syncOverlay();
      if (t < 1) {
        this.replayRaf = requestAnimationFrame(step);
      } else {
        this.replayRaf = 0;
        this.replayProgress = -1;
        this.syncOverlay();
        this.cb.onReplayEnd?.();
      }
    };
    this.replayRaf = requestAnimationFrame(step);
    return true;
  }

  destroy(): void {
    this.ro.disconnect();
    this.stopReplay();
    this.clearMarkers();
    this.map?.remove();
    this.map = null;
  }
}
