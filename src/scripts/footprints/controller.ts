import type {
  ChinaGeoPayload,
  FootprintJourney,
  FootprintProvince,
  FootprintRecord,
  FootprintsPayload,
  ScopeState,
} from './types';
import { categoryLabel, fmtCoord, fmtDate, fmtDateSpan } from './types';
import { pickScaleBar, renderNationalSvg, renderProvinceSvg } from './atlas-svg';
import { StreetMapController } from './street-map';
import type { Projector } from './coords';
import { EASE_OUT, flipImageToTarget, isMobileViewport, prefersReducedMotion } from '../motion';

const esc = (s?: string): string =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c);

interface PhotoEntry {
  src: string;
  record: FootprintRecord;
  journeyTitle: string;
}

export const mountFootprintsApp = (root: HTMLElement, data: FootprintsPayload, baseUrl: string): (() => void) => {
  const qs = <T extends HTMLElement>(sel: string) => root.querySelector<T>(sel)!;
  const crumbsEl = qs('#fp-crumbs');
  const coordEl = qs('#fp-coord-readout');
  const cityToolsEl = qs('#fp-city-tools');
  const atlasWrap = qs('#fp-atlas-wrap');
  const atlasSvg = root.querySelector<SVGSVGElement>('#fp-atlas-svg')!;
  const hoverTip = qs('#fp-hover-tip');
  const scaleLine = qs('#fp-scale-line');
  const scaleLabel = qs('#fp-scale-label');
  const streetWrap = qs('#fp-street-wrap');
  const streetHost = qs('#fp-street-host');
  const ledgerTitle = qs('#fp-ledger-title');
  const ledgerSub = qs('#fp-ledger-sub');
  const ledgerCount = qs('#fp-ledger-count');
  const ledgerUnit = qs('#fp-ledger-unit');
  const ledgerTabs = qs('#fp-ledger-tabs');
  const ledgerList = qs('#fp-ledger-list');
  const inspector = qs('#fp-inspector');
  const archiveTitle = qs('#fp-archive-title');
  const archiveReset = qs<HTMLButtonElement>('#fp-archive-reset');
  const archiveGroups = qs('#fp-archive-groups');
  const replayBtn = qs<HTMLButtonElement>('#fp-replay-btn');
  const fitBtn = qs<HTMLButtonElement>('#fp-fit-btn');
  const zoomInBtn = qs<HTMLButtonElement>('#fp-zoom-in');
  const zoomOutBtn = qs<HTMLButtonElement>('#fp-zoom-out');
  const dialog = document.getElementById('fp-lightbox') as HTMLDialogElement | null;

  const journeyById = new Map<string, FootprintJourney>(data.journeys.map((j) => [j.id, j]));
  const resolvePhoto = (p: string) => (p.startsWith('http') || p.startsWith('/') ? p : `${baseUrl}footprints/${p.replace(/^\/+/, '')}`);

  let geo: ChinaGeoPayload | null = null;
  let activeProj: Projector | null = null;
  let disposed = false;
  let lightboxPool: PhotoEntry[] = [];
  let lightboxIdx = 0;

  const state: ScopeState = { level: 'country', province: '', city: '', journeyId: '', recordId: '' };

  const streetCtrl = new StreetMapController(streetHost, baseUrl, {
    onSelectRecord: (recId) => selectRecord(recId, true),
    onReplayStep: (recId) => selectRecord(recId, false),
    onReplayEnd: () => {
      replayBtn.textContent = '轨迹回放';
      replayBtn.classList.remove('is-playing');
    },
    onCoordMove: (lat, lng, zoom) => {
      if (state.level !== 'city') return;
      coordEl.textContent = `${fmtCoord(lat, lng)} · Z${zoom.toFixed(1)}`;
    },
  });

  const pushUrl = (push: boolean) => {
    if (!push) return;
    const p = new URLSearchParams();
    if (state.province) p.set('province', state.province);
    if (state.city) p.set('city', state.city);
    if (state.journeyId) p.set('journey', state.journeyId);
    const qsStr = p.toString();
    history.pushState({ ...state }, '', qsStr ? `?${qsStr}` : location.pathname);
  };

  const updateScale = (proj: Projector | null) => {
    if (!proj) return;
    const { km, px } = pickScaleBar(proj.pxPerKm);
    scaleLine.style.width = `${px.toFixed(0)}px`;
    scaleLabel.textContent = `${km} km`;
  };

  const renderBreadcrumbs = () => {
    const parts: string[] = [
      `<button type="button" class="fp-crumb${state.level === 'country' ? ' is-current' : ''}" data-nav="country">全国总览</button>`,
    ];
    if (state.province) {
      parts.push(`<span class="fp-crumb-sep" aria-hidden="true">/</span>`);
      parts.push(
        `<button type="button" class="fp-crumb${state.level === 'province' ? ' is-current' : ''}" data-nav="province">${esc(state.province)}</button>`,
      );
    }
    if (state.city) {
      parts.push(`<span class="fp-crumb-sep" aria-hidden="true">/</span>`);
      parts.push(`<span class="fp-crumb is-current">${esc(state.city)}</span>`);
    }
    if (state.level !== 'country') {
      parts.push(`<button type="button" class="fp-back-step" data-nav="up">← 返回上一级</button>`);
    }
    crumbsEl.innerHTML = parts.join('');
  };

  const renderInspector = (rec?: FootprintRecord) => {
    if (!rec) {
      inspector.hidden = true;
      inspector.innerHTML = '';
      return;
    }
    const jTitle = journeyById.get(rec.journeyId)?.title ?? '';
    const thumbs = (rec.photos ?? [])
      .map(
        (src, idx) =>
          `<button type="button" class="fp-inspect-photo" data-open-photo="${esc(rec.id)}" data-photo-idx="${idx}" aria-label="查看照片：${esc(rec.title)}">
            <img src="${esc(resolvePhoto(src))}" alt="${esc(rec.title)}" loading="lazy" />
            <span class="no">${String(idx + 1).padStart(2, '0')}</span>
          </button>`,
      )
      .join('');

    inspector.hidden = false;
    inspector.innerHTML = `
      <div class="fp-inspect-head">
        <span class="fp-inspect-meta">${esc(categoryLabel(rec.category))} · ${esc(fmtDate(rec.date))}${jTitle ? ` · ${esc(jTitle)}` : ''}</span>
        <span class="fp-inspect-coord">${esc(fmtCoord(rec.lat, rec.lng))}</span>
      </div>
      <h3 class="fp-inspect-title">${esc(rec.title || rec.place)}</h3>
      ${rec.place && rec.place !== rec.title ? `<p class="fp-inspect-place">${esc(rec.place)}</p>` : ''}
      ${rec.note ? `<p class="fp-inspect-note">${esc(rec.note)}</p>` : ''}
      ${thumbs ? `<div class="fp-inspect-grid">${thumbs}</div>` : ''}
    `;
    if (!prefersReducedMotion()) {
      inspector.getAnimations().forEach((a) => a.cancel());
      inspector.animate(
        [{ opacity: 0.4, transform: 'translate3d(0, 6px, 0)' }, { opacity: 1, transform: 'none' }],
        { duration: 200, easing: EASE_OUT },
      );
    }
  };

  const animateStageEnter = (el: HTMLElement, dir: 'in' | 'out') => {
    if (prefersReducedMotion()) return;
    el.getAnimations().forEach((a) => a.cancel());
    // 避免缩放多顶点矢量地图或 WebGL 画布触发逐帧软栅格化；改用轻盈位移 + 透明度
    const dy = dir === 'in' ? 12 : -10;
    el.animate(
      [{ opacity: 0.2, transform: `translate3d(0, ${dy}px, 0)` }, { opacity: 1, transform: 'none' }],
      { duration: isMobileViewport() ? 300 : 220, easing: EASE_OUT },
    );
  };

  const renderArchive = () => {
    const scoped = data.records
      .filter((r) => (!state.province || r.province === state.province) && (!state.city || r.city === state.city))
      .filter((r) => !state.journeyId || r.journeyId === state.journeyId)
      .slice()
      .sort((a, b) => b.date.localeCompare(a.date));

    const scopeLabel = state.city ? `${state.province} · ${state.city}` : state.province ? state.province : '全国全部';
    archiveTitle.textContent = state.level === 'country' ? '旅途现场归档' : `现场归档 · ${scopeLabel}`;
    archiveReset.hidden = state.level === 'country';

    lightboxPool = [];
    const groups = new Map<string, FootprintRecord[]>();
    for (const r of scoped) {
      const key = r.journeyId || r.date.slice(0, 10);
      const list = groups.get(key);
      if (list) list.push(r);
      else groups.set(key, [r]);
    }

    if (!groups.size) {
      archiveGroups.innerHTML = `<p class="empty">当前筛选范围内暂无记录。</p>`;
      return;
    }

    const html: string[] = [];
    for (const [jKey, items] of groups) {
      const j = journeyById.get(jKey);
      const first = items[0];
      const gTitle = j?.title || `${first.city || first.province}记录`;
      const gDate = fmtDate(j?.date || first.date);
      const canLocate = Boolean(first.province && first.city);

      const cards = items
        .map((r, idx) => {
          const photoHtml = (r.photos ?? [])
            .map((src) => {
              const resolved = resolvePhoto(src);
              const poolIdx = lightboxPool.length;
              lightboxPool.push({ src: resolved, record: r, journeyTitle: gTitle });
              return `<figure class="fp-archive-photo" role="button" tabindex="0" data-pool-idx="${poolIdx}" aria-label="查看大图：${esc(r.title || r.place)}">
                <img src="${esc(resolved)}" alt="${esc(r.title || r.place)}" loading="lazy" />
              </figure>`;
            })
            .join('');

          return `<article class="fp-field-card">
            ${photoHtml ? `<div class="fp-field-media">${photoHtml}</div>` : ''}
            <div class="fp-field-body">
              <div class="fp-field-meta">
                <span class="fp-field-no">${String(idx + 1).padStart(2, '0')} · ${esc(categoryLabel(r.category))}</span>
                <time datetime="${esc(fmtDate(r.date))}">${esc(fmtDate(r.date))}</time>
              </div>
              <h3 class="fp-field-title">${esc(r.title || r.place)}</h3>
              <p class="fp-field-place">${esc(r.place)} · <span class="fp-mono">${esc(fmtCoord(r.lat, r.lng))}</span></p>
              ${r.note ? `<p class="fp-field-note">${esc(r.note)}</p>` : ''}
            </div>
          </article>`;
        })
        .join('');

      html.push(`<section class="fp-journey-group">
        <header class="date-group-head">
          <div>
            <h3 class="date-group-title">${esc(gDate)} · ${esc(gTitle)}</h3>
            <p class="fp-journey-loc">${esc(first.province)}${first.city ? ` · ${esc(first.city)}` : ''} · 共 ${String(items.length).padStart(2, '0')} 处现场</p>
          </div>
          ${canLocate ? `<button type="button" class="fp-jump-street" data-jump-prov="${esc(first.province)}" data-jump-city="${esc(first.city)}" data-jump-journey="${esc(j?.id ?? '')}">在街道图中查看</button>` : ''}
        </header>
        <div class="fp-field-grid">${cards}</div>
      </section>`);
    }
    archiveGroups.innerHTML = html.join('');
  };

  const showHoverTip = (prov: FootprintProvince | null, ev?: PointerEvent) => {
    if (!prov || !ev) {
      hoverTip.hidden = true;
      return;
    }
    const rect = atlasWrap.getBoundingClientRect();
    hoverTip.hidden = false;
    hoverTip.innerHTML = `<strong>${esc(prov.name)}</strong><span>${prov.cityCount} 城 · ${prov.count} 处记录</span>`;
    const x = Math.min(rect.width - 168, Math.max(12, ev.clientX - rect.left + 14));
    const y = Math.min(rect.height - 56, Math.max(12, ev.clientY - rect.top - 12));
    hoverTip.style.transform = `translate(${x.toFixed(0)}px, ${y.toFixed(0)}px)`;
  };

  const goCountry = (push = true) => {
    const prevLevel = state.level;
    streetCtrl.stopReplay();
    Object.assign(state, { level: 'country', province: '', city: '', journeyId: '', recordId: '' });
    atlasWrap.hidden = false;
    streetWrap.hidden = true;
    cityToolsEl.hidden = true;
    hoverTip.hidden = true;

    if (geo) {
      activeProj = renderNationalSvg(atlasSvg, geo, data.provinces, (name) => goProvince(name, true), showHoverTip);
      updateScale(activeProj);
      if (prevLevel !== 'country') animateStageEnter(atlasWrap, 'out');
    }
    coordEl.textContent = '35.0000°N  105.0000°E';

    const allDates = data.records.map((r) => fmtDate(r.date)).filter(Boolean).sort();
    const totalCities = new Set(data.records.map((r) => r.city).filter(Boolean)).size;
    ledgerTitle.textContent = '全国总览';
    ledgerSub.innerHTML = `${totalCities} 座城市 · ${data.records.length} 处记录 · <span class="fp-nowrap">${esc(fmtDateSpan(allDates[0], allDates.at(-1)))}</span>`;
    ledgerCount.textContent = String(data.provinces.length).padStart(2, '0');
    ledgerUnit.textContent = '到访省域';
    ledgerTabs.hidden = true;
    ledgerTabs.innerHTML = '';

    const provs = data.provinces.slice().sort((a, b) => (b.lastDate || '').localeCompare(a.lastDate || ''));
    ledgerList.innerHTML = provs
      .map((p, idx) => {
        const cityLinks = p.cities
          .map((c) => `<button type="button" class="fp-inline-city" data-goto-prov="${esc(p.name)}" data-goto-city="${esc(c)}">${esc(c)}</button>`)
          .join('');
        return `<li class="fp-ledger-item">
          <div class="fp-ledger-row">
            <button type="button" class="fp-ledger-main" data-goto-prov="${esc(p.name)}">
              <span class="fp-idx">${String(idx + 1).padStart(2, '0')}</span>
              <span class="fp-name">${esc(p.name)}</span>
              <span class="fp-row-meta">${String(p.count).padStart(2, '0')} 处 · ${esc(fmtDateSpan(p.firstDate, p.lastDate))}</span>
            </button>
          </div>
          ${cityLinks ? `<div class="fp-city-shortcuts">${cityLinks}</div>` : ''}
        </li>`;
      })
      .join('');

    renderInspector(undefined);
    renderBreadcrumbs();
    renderArchive();
    pushUrl(push);
  };

  const goProvince = (provName: string, push = true) => {
    const prevLevel = state.level;
    const prov = data.provinces.find((p) => p.name === provName);
    if (!prov) return goCountry(push);
    streetCtrl.stopReplay();
    const provRecords = data.records
      .filter((r) => r.province === provName)
      .sort((a, b) => b.date.localeCompare(a.date));

    Object.assign(state, { level: 'province', province: provName, city: '', journeyId: '', recordId: provRecords[0]?.id ?? '' });
    atlasWrap.hidden = false;
    streetWrap.hidden = true;
    cityToolsEl.hidden = true;
    hoverTip.hidden = true;

    if (geo) {
      activeProj = renderProvinceSvg(atlasSvg, geo, provName, provRecords, (city) => goCity(provName, city, '', true));
      updateScale(activeProj);
      const center = geo.provinces.find((g) => g.name === provName)?.center;
      if (center) coordEl.textContent = fmtCoord(center[1], center[0]);
      if (prevLevel !== 'province') animateStageEnter(atlasWrap, prevLevel === 'country' ? 'in' : 'out');
    }

    ledgerTitle.textContent = provName;
    ledgerSub.textContent = `${prov.cityCount} 座城市 · ${fmtDateSpan(prov.firstDate, prov.lastDate)}`;
    ledgerCount.textContent = String(provRecords.length).padStart(2, '0');
    ledgerUnit.textContent = '省内记录';

    ledgerTabs.hidden = prov.cities.length === 0;
    ledgerTabs.innerHTML = prov.cities
      .map((c) => `<button type="button" class="fp-tab" data-goto-prov="${esc(provName)}" data-goto-city="${esc(c)}">${esc(c)} 街道图 →</button>`)
      .join('');

    ledgerList.innerHTML = provRecords
      .map(
        (r, idx) => `<li class="fp-ledger-item${r.id === state.recordId ? ' is-active' : ''}" data-rec-row="${esc(r.id)}">
          <div class="fp-ledger-row">
            <button type="button" class="fp-ledger-main" data-select-rec="${esc(r.id)}">
              <span class="fp-idx">${String(idx + 1).padStart(2, '0')}</span>
              <span class="fp-name">${esc(r.title || r.place)}</span>
              <span class="fp-row-meta">${esc(r.city)} · ${esc(fmtDate(r.date))}</span>
            </button>
            ${r.city ? `<button type="button" class="fp-row-street" data-goto-prov="${esc(provName)}" data-goto-city="${esc(r.city)}" data-goto-rec="${esc(r.id)}">街道</button>` : ''}
          </div>
        </li>`,
      )
      .join('');

    renderInspector(provRecords[0]);
    renderBreadcrumbs();
    renderArchive();
    pushUrl(push);
  };

  const selectRecord = (recId: string, panMap: boolean) => {
    const rec = data.records.find((r) => r.id === recId);
    if (!rec) return;
    state.recordId = recId;
    for (const li of ledgerList.querySelectorAll<HTMLElement>('[data-rec-row]')) {
      li.classList.toggle('is-active', li.dataset.recRow === recId);
    }
    renderInspector(rec);
    if (state.level === 'city') streetCtrl.setActiveRecord(recId, panMap);
  };

  const goCity = (provName: string, cityName: string, journeyId = '', push = true, focusRecId = '') => {
    const cityAll = data.records
      .filter((r) => r.province === provName && r.city === cityName)
      .sort((a, b) => b.date.localeCompare(a.date));
    if (!cityAll.length) return goProvince(provName, push);

    const journeyIds = [...new Set(cityAll.map((r) => r.journeyId).filter(Boolean))];
    const cityJourneys = journeyIds
      .map((id) => journeyById.get(id))
      .filter((j): j is FootprintJourney => !!j)
      .sort((a, b) => b.date.localeCompare(a.date));

    const validJourney = journeyId && journeyIds.includes(journeyId) ? journeyId : '';
    const filtered = validJourney ? cityAll.filter((r) => r.journeyId === validJourney) : cityAll;
    const activeRec = filtered.find((r) => r.id === focusRecId) ?? filtered[0];

    const prevLevel = state.level;
    Object.assign(state, {
      level: 'city',
      province: provName,
      city: cityName,
      journeyId: validJourney,
      recordId: activeRec?.id ?? '',
    });

    atlasWrap.hidden = true;
    streetWrap.hidden = false;
    cityToolsEl.hidden = false;
    hoverTip.hidden = true;
    if (prevLevel !== 'city') animateStageEnter(streetWrap, 'in');

    const dates = filtered.map((r) => fmtDate(r.date)).filter(Boolean).sort();
    ledgerTitle.textContent = cityName;
    ledgerSub.textContent = `${provName} · ${fmtDateSpan(dates[0], dates.at(-1))}`;
    ledgerCount.textContent = String(filtered.length).padStart(2, '0');
    ledgerUnit.textContent = '街道打点';

    ledgerTabs.hidden = cityJourneys.length <= 1;
    ledgerTabs.innerHTML =
      cityJourneys.length > 1
        ? [
            `<button type="button" class="fp-tab${!validJourney ? ' is-active' : ''}" data-filter-journey="">全部 (${cityAll.length})</button>`,
            ...cityJourneys.map(
              (j) =>
                `<button type="button" class="fp-tab${validJourney === j.id ? ' is-active' : ''}" data-filter-journey="${esc(j.id)}">${esc(j.title)} · ${esc(fmtDate(j.date).slice(5))}</button>`,
            ),
          ].join('')
        : '';

    ledgerList.innerHTML = filtered
      .map(
        (r, idx) => `<li class="fp-ledger-item${r.id === state.recordId ? ' is-active' : ''}" data-rec-row="${esc(r.id)}">
          <div class="fp-ledger-row">
            <button type="button" class="fp-ledger-main" data-select-rec="${esc(r.id)}">
              <span class="fp-idx">${String(idx + 1).padStart(2, '0')}</span>
              <span class="fp-name">${esc(r.title || r.place)}</span>
              <span class="fp-row-meta">${esc(fmtDate(r.date))}</span>
            </button>
          </div>
        </li>`,
      )
      .join('');

    renderInspector(activeRec);
    renderBreadcrumbs();
    renderArchive();
    pushUrl(push);

    const activeJourney = validJourney ? journeyById.get(validJourney) ?? null : cityJourneys[0] ?? null;
    void streetCtrl.renderCity(cityName, filtered, activeJourney, state.recordId);
  };

  let lbTrigger: HTMLElement | null = null;
  const syncLightbox = () => {
    if (!dialog || !lightboxPool.length) return;
    const item = lightboxPool[lightboxIdx];
    if (!item) return;
    const r = item.record;
    dialog.querySelector<HTMLImageElement>('.lightbox-img')!.src = item.src;
    dialog.querySelector<HTMLImageElement>('.lightbox-img')!.alt = r.title || r.place;
    dialog.querySelector<HTMLElement>('.lightbox-title')!.textContent = r.title || r.place;
    dialog.querySelector<HTMLElement>('.lightbox-meta')!.textContent = r.note || '';
    const setField = (key: string, val: string) => {
      const row = dialog.querySelector<HTMLElement>(`[data-fp-field="${key}"]`);
      if (!row) return;
      row.hidden = !val;
      const dd = row.querySelector('dd');
      if (dd) dd.textContent = val;
    };
    setField('region', [r.province, r.city].filter(Boolean).join(' · '));
    setField('place', r.place);
    setField('coord', fmtCoord(r.lat, r.lng));
    setField('date', fmtDate(r.date));
    setField('journey', item.journeyTitle);
    const prevBtn = dialog.querySelector<HTMLButtonElement>('[data-lb="prev"]');
    const nextBtn = dialog.querySelector<HTMLButtonElement>('[data-lb="next"]');
    if (prevBtn) prevBtn.hidden = lightboxPool.length <= 1;
    if (nextBtn) nextBtn.hidden = lightboxPool.length <= 1;
  };

  let lbClosing = false;
  const openLightboxAt = (idx: number, trigger: HTMLElement | null) => {
    if (!dialog || !lightboxPool.length) return;
    const wasOpen = dialog.open;
    const delta = idx > lightboxIdx ? 1 : -1;
    lightboxIdx = ((idx % lightboxPool.length) + lightboxPool.length) % lightboxPool.length;
    lbTrigger = trigger;
    lbClosing = false;
    syncLightbox();
    const imgEl = dialog.querySelector<HTMLElement>('.lightbox-img');
    const infoEl = dialog.querySelector<HTMLElement>('.lightbox-info');
    if (!wasOpen) {
      dialog.showModal();
      document.body.style.overflow = 'hidden';
      const srcImg = trigger?.querySelector<HTMLElement>('img') ?? trigger;
      if (imgEl) flipImageToTarget(imgEl, srcImg, { duration: isMobileViewport() ? 420 : 300 });
      if (infoEl && !prefersReducedMotion()) {
        infoEl.getAnimations().forEach((a) => a.cancel());
        infoEl.animate(
          [{ opacity: 0, transform: 'translate3d(0, 8px, 0)' }, { opacity: 1, transform: 'none' }],
          { duration: 220, delay: 110, easing: EASE_OUT, fill: 'both' },
        );
      }
    } else if (imgEl && !prefersReducedMotion()) {
      imgEl.getAnimations().forEach((a) => a.cancel());
      imgEl.animate(
        [{ opacity: 0.35, transform: `translate3d(${delta * 18}px, 0, 0)` }, { opacity: 1, transform: 'none' }],
        { duration: 220, easing: EASE_OUT },
      );
    }
  };

  const closeLightbox = () => {
    if (!dialog?.open || lbClosing) return;
    lbClosing = true;
    const imgEl = dialog.querySelector<HTMLElement>('.lightbox-img');
    const srcImg = lbTrigger && document.contains(lbTrigger) ? (lbTrigger.querySelector<HTMLElement>('img') ?? lbTrigger) : null;
    const finish = () => {
      lbClosing = false;
      imgEl?.getAnimations().forEach((a) => a.cancel());
      if (dialog.open) dialog.close();
      document.body.style.overflow = '';
      if (lbTrigger && document.contains(lbTrigger)) lbTrigger.focus();
      lbTrigger = null;
    };
    if (!imgEl || !srcImg || prefersReducedMotion()) return finish();
    dialog.querySelector<HTMLElement>('.lightbox-info')?.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 100, fill: 'forwards' });
    flipImageToTarget(imgEl, srcImg, { closing: true, duration: isMobileViewport() ? 300 : 230, onFinish: finish });
  };

  root.addEventListener('click', (e) => {
    const t = e.target instanceof HTMLElement ? e.target : null;
    if (!t) return;

    const navBtn = t.closest<HTMLElement>('[data-nav]');
    if (navBtn) {
      const target = navBtn.dataset.nav;
      if (target === 'country') goCountry(true);
      else if (target === 'province' && state.province) goProvince(state.province, true);
      else if (target === 'up') {
        if (state.level === 'city' && state.province) goProvince(state.province, true);
        else goCountry(true);
      }
      return;
    }

    const gotoNode = t.closest<HTMLElement>('[data-goto-prov]');
    if (gotoNode) {
      const p = gotoNode.dataset.gotoProv ?? '';
      const c = gotoNode.dataset.gotoCity ?? '';
      const rec = gotoNode.dataset.gotoRec ?? '';
      if (c) goCity(p, c, '', true, rec);
      else goProvince(p, true);
      return;
    }

    const jumpBtn = t.closest<HTMLElement>('[data-jump-prov]');
    if (jumpBtn) {
      goCity(jumpBtn.dataset.jumpProv ?? '', jumpBtn.dataset.jumpCity ?? '', jumpBtn.dataset.jumpJourney ?? '', true);
      root.querySelector('.fp-workbench')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }

    const jTab = t.closest<HTMLElement>('[data-filter-journey]');
    if (jTab && state.level === 'city') {
      goCity(state.province, state.city, jTab.dataset.filterJourney ?? '', true);
      return;
    }

    const recBtn = t.closest<HTMLElement>('[data-select-rec]');
    if (recBtn) {
      selectRecord(recBtn.dataset.selectRec ?? '', true);
      return;
    }

    const inspPhoto = t.closest<HTMLElement>('[data-open-photo]');
    if (inspPhoto) {
      const rId = inspPhoto.dataset.openPhoto ?? '';
      const pIdx = Number(inspPhoto.dataset.photoIdx ?? 0);
      const matches = lightboxPool.map((x, i) => (x.record.id === rId ? i : -1)).filter((i) => i >= 0);
      if (matches.length) openLightboxAt(matches[pIdx] ?? matches[0], inspPhoto);
      return;
    }

    const archPhoto = t.closest<HTMLElement>('[data-pool-idx]');
    if (archPhoto) {
      openLightboxAt(Number(archPhoto.dataset.poolIdx ?? 0), archPhoto);
    }
  });

  archiveReset.addEventListener('click', () => goCountry(true));
  replayBtn.addEventListener('click', () => {
    const playing = streetCtrl.toggleReplay();
    replayBtn.textContent = playing ? '停止回放' : '轨迹回放';
    replayBtn.classList.toggle('is-playing', playing);
  });
  fitBtn.addEventListener('click', () => streetCtrl.fitAll(true));
  zoomInBtn.addEventListener('click', () => streetCtrl.zoomBy(1));
  zoomOutBtn.addEventListener('click', () => streetCtrl.zoomBy(-1));

  atlasSvg.addEventListener('pointermove', (e) => {
    if (!activeProj) return;
    const rect = atlasSvg.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const sx = ((e.clientX - rect.left) / rect.width) * activeProj.viewW;
    const sy = ((e.clientY - rect.top) / rect.height) * activeProj.viewH;
    const { lng, lat } = activeProj.invert(sx, sy);
    coordEl.textContent = fmtCoord(lat, lng);
  });

  dialog?.addEventListener('click', (e) => {
    if (e.target === dialog) return closeLightbox();
    const btn = (e.target as HTMLElement).closest<HTMLElement>('[data-lb]');
    if (!btn) return;
    const act = btn.dataset.lb;
    if (act === 'close') closeLightbox();
    else if (act === 'prev') openLightboxAt(lightboxIdx - 1, lbTrigger);
    else if (act === 'next') openLightboxAt(lightboxIdx + 1, lbTrigger);
    else if (act === 'locate') {
      const r = lightboxPool[lightboxIdx]?.record;
      closeLightbox();
      if (r?.province && r?.city) {
        goCity(r.province, r.city, r.journeyId || '', true, r.id);
        root.querySelector('.fp-workbench')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }
  });
  dialog?.addEventListener('cancel', (e) => { e.preventDefault(); closeLightbox(); });

  const onKeyDown = (e: KeyboardEvent) => {
    if (dialog?.open) {
      if (e.key === 'ArrowLeft') { e.preventDefault(); openLightboxAt(lightboxIdx - 1, lbTrigger); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); openLightboxAt(lightboxIdx + 1, lbTrigger); }
      return;
    }
    if (e.key === 'Escape' && state.level !== 'country') {
      if (state.level === 'city' && state.province) goProvince(state.province, true);
      else goCountry(true);
    }
  };
  const applyUrl = () => {
    const q = new URLSearchParams(location.search);
    const p = q.get('province') ?? '';
    const c = q.get('city') ?? '';
    const j = q.get('journey') ?? '';
    if (p && c) goCity(p, c, j, false);
    else if (p) goProvince(p, false);
    else goCountry(false);
  };
  document.addEventListener('keydown', onKeyDown);
  window.addEventListener('popstate', applyUrl);

  applyUrl();
  fetch(`${baseUrl}footprints/data/china_provinces_detailed.json`)
    .then((r) => r.json())
    .then((g: ChinaGeoPayload) => {
      if (disposed) return;
      geo = g;
      if (state.level === 'country') applyUrl();
      else if (state.level === 'province') goProvince(state.province, false);
    })
    .catch(() => {});

  return () => {
    disposed = true;
    document.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('popstate', applyUrl);
    streetCtrl.destroy();
  };
};
