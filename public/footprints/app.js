/* 行迹 Web — 单界面三层状态机
   第六版：滚动 1:1 scrub（相机/高亮/文字全部由 scrollY 线性驱动，零 transition）、
   地图随滚动左移、照片堆叠拼贴、全组件 3D tilt、无说明小字与无「进入 XX」按钮；
   并按《界面连续性动画改造规范》①–⑨ 接入共享元素飞行 / FLIP / 选中胶囊 /
   相机当前帧接管 / 返回箭头位移显隐 / 焦点迁移 / 减弱动态 150ms 降级。 */
(function () {
  'use strict';

  var VIEW_W = XJ.VIEW_W, VIEW_H = XJ.VIEW_H;
  var CENTER_X = VIEW_W / 2, CENTER_Y = VIEW_H / 2;
  var ZOOM_STORY = 1.35, ZOOM_PROVINCE = 2.5;
  var SHIFT_MAX = 130;              // 背景地图左移上限（px）
  var clamp = XJ.clamp, lerp = XJ.lerp;
  var VT_NAME = 'record-photo';
  var VT_TITLE = 'record-title';
  var vtNamed = [], vtToken = 0;   // ① 快速连点时只让最后一次 VT 清理临时命名
  function clearVtNames() {
    vtNamed.forEach(function (n) { if (n && n.style) n.style.viewTransitionName = ''; });
    vtNamed = [];
  }

  var data, geo, byName = {};
  var map, markerLayer, polylineLayer, playheadLayer;
  var replayTimer = null;
  var cityBuilt = false;
  var cityState = { province: '', city: '', journey: null, records: [], journeys: [], activeRecord: null };
  var routeTotal = 0;

  var el = {};
  function $(id) { return document.getElementById(id); }
  function isHome() { return document.body.classList.contains('level-home'); }

  /* ---------- 连续性状态 ---------- */
  var homeTrigger = null;      // ④ home→province 的来源元素，跨 city 层保留供原路退回
  var activeFlights = [];      // 打断时统一取消，不锁定输入
  var pendingFocus = null;     // ⑧ 飞行末帧再迁移焦点，避免中途抢焦点引起跳动

  function isMobile() { return !!(window.matchMedia && window.matchMedia('(max-width: 900px)').matches); }
  function durView() { return isMobile() ? 560 : 380; }        // 桌面取手机约 2/3
  function trackFlight(f) { if (f) activeFlights.push(f); return f; }
  function cancelFlights() {
    activeFlights.forEach(function (f) { if (f && f.cancel) f.cancel(); });
    activeFlights = [];
  }
  function rotOf(node) {
    if (!node) return 0;
    var host = node.closest ? (node.closest('[data-tilt]') || node) : node;
    return parseFloat(getComputedStyle(host).getPropertyValue('--rot')) || 0;
  }
  function focusQuietly(node) {
    if (!node) return;
    try { node.focus({ preventScroll: true }); } catch (e) { try { node.focus(); } catch (e2) {} }
  }
  function flushFocus() {
    if (!pendingFocus) return;
    var target = pendingFocus;
    pendingFocus = null;
    var tries = 0;
    var attempt = function () {
      if (!target || !target.isConnected) return;
      // 飞行副本的 hideTarget 可能仍临时隐藏目标；隐藏时 focus 会静默失败，
      // 因此等它恢复可见后再聚焦（最多重试 10 次）。
      if (getComputedStyle(target).visibility === 'hidden' && tries++ < 10) {
        window.setTimeout(attempt, 40);
        return;
      }
      focusQuietly(target);
    };
    window.setTimeout(attempt, 0);
  }

  /* 照片飞行交接：只用 transform 平移+缩放+旋转，真实目标动画期间隐藏，末帧同帧交接。
     from 可传元素或视图切换前预先测好的 rect（返回方向元素已隐藏，必须用预测量）。 */
  function flyPhoto(from, toEl, src, opts) {
    opts = opts || {};
    if (!toEl || !src || XJ.prefersReduced()) return false;
    var fromRect = (from && from.left != null) ? from : XJ.rectOf(from);
    var to = XJ.rectOf(toEl);
    if (!fromRect || !to || fromRect.width < 2 || to.width < 2) return false;
    cancelFlights();
    var f = XJ.flight({
      from: fromRect, to: to, src: src, layer: el.flightLayer,
      hideTarget: toEl, duration: opts.duration || durView(),
      rotateFrom: opts.rotateFrom != null ? opts.rotateFrom : (from && from.nodeType ? rotOf(from) : 0),
      rotateTo: opts.rotateTo != null ? opts.rotateTo : rotOf(toEl),
      className: opts.className,
      onHalf: opts.onHalf,
      onDone: function () { if (opts.onDone) opts.onDone(); }
    });
    return !!trackFlight(f);
  }

  /* 缓存集合，避免每帧查询 DOM */
  var pinNodes = [], provincePaths = [], chapterNodes = [], dotNodes = [];
  var stops = [], chapterCenters = [], docSpan = 1, vh = 0;
  var ticking = false, currentF = -1;

  function cacheDom() {
    ['mapBackground', 'wallMap', 'camera', 'provinces', 'route', 'markers',
      'viewStory', 'viewProvince', 'viewCity', 'top', 'hero-sub', 'hero-intro',
      'rail', 'chapters', 'finale', 'finaleText', 'provinceHead', 'provinceName',
      'provinceSummary', 'provinceWhisper', 'provinceStack', 'wallFlow', 'provinceEndText',
      'returnBtn', 'cityMap', 'cityMapShell', 'cityPanel', 'allRecordsBtn', 'replayBtn', 'journeyStrip',
      'cityRecords', 'recordDetail', 'flightLayer', 'heroTitle'].forEach(function (id) { el[id] = $(id); });
  }

  /* ---------- 相机：纯函数，由 scroll 每帧直接写 ---------- */
  function cameraTransform(cx, cy, zoom) {
    var tx = CENTER_X - cx * zoom;
    var ty = CENTER_Y - cy * zoom;
    return 'translate(' + tx.toFixed(2) + 'px,' + ty.toFixed(2) + 'px) scale(' + zoom.toFixed(4) + ')';
  }
  function pointOf(name) {
    var center = (byName[name] && byName[name].center) || [105, 35];
    return XJ.fixedProjector(center[0], center[1]);
  }
  /* ⑥ 相机：从当前帧接管（DOMMatrix 解析 + WAAPI 连续插值），打断时取消重算。
     home 层仍由 frame() 用 scrollY 线性写入、零 transition，不受影响。 */
  function cameraTo(name, zoom, instant) {
    var p = pointOf(name);
    var target = { tx: CENTER_X - p.x * zoom, ty: CENTER_Y - p.y * zoom, s: zoom };
    if (instant || XJ.prefersReduced()) { el.camera.style.transform = XJ.matOf(target); return; }
    XJ.animateCamera(el.camera, target, { duration: durView() });
  }

  /* ---------- 视图切换：地图不动，面板原地更替 ---------- */
  function showView(level, opts) {
    opts = opts || {};
    document.body.className = 'level-' + level;
    [['home', el.viewStory], ['province', el.viewProvince], ['city', el.viewCity]].forEach(function (pair) {
      var on = pair[0] === level;
      pair[1].classList.toggle('is-active', on);
      pair[1].setAttribute('aria-hidden', on ? 'false' : 'true');
    });
    // ⑦ 返回箭头：从顶栏外平移 + 缩放显隐，class 驱动（不再用 hidden 硬切）
    var show = level !== 'home';
    el.returnBtn.classList.toggle('is-visible', show);
    el.returnBtn.tabIndex = show ? 0 : -1;
    if (level !== 'home') window.scrollTo(0, 0);

    // ⑧ 焦点迁移：新状态打开后落在标题/首个控件，关闭后退回触发元素
    if (opts.focus !== false) {
      var target = opts.restoreFocus ||
        (level === 'province' ? el.provinceName : level === 'city' ? el.cityPanel : el.heroTitle);
      if (opts.deferFocus) pendingFocus = target;
      else focusQuietly(target);
    }
  }

  function pushUrl(level, province, city, journey) {
    var params = new URLSearchParams();
    if (level === 'province') params.set('province', province);
    if (level === 'city') {
      params.set('province', province);
      params.set('city', city);
      if (journey) params.set('journey', journey);
    }
    var qs = params.toString();
    history.pushState({ level: level, province: province, city: city, journey: journey }, '', qs ? '?' + qs : location.pathname);
  }
  function readUrl() {
    var q = new URLSearchParams(location.search);
    return {
      level: q.get('city') ? 'city' : (q.get('province') ? 'province' : 'home'),
      province: q.get('province') || '',
      city: q.get('city') || '',
      journey: q.get('journey') || null
    };
  }

  /* ---------- 第一层：章节构建（入口藏在照片与句子里） ---------- */
  var INLINE_WORDS = [
    '那些没写完的，都留在这里了。',
    '同一条路，走出了好几个季节。',
    '风是从那边来的。',
    '照片背面还有半句话。',
    '再往里走一点，就到了。'
  ];
  var WHISPERS = ['风从海上来', '走累了就坐一会儿', '那天的光很好', '没写完的一段', '同一个路口', '慢慢走'];

  function buildChapters() {
    data.provinces.forEach(function (p, i) {
      var sec = document.createElement('article');
      sec.className = 'chapter';
      sec.dataset.index = i;
      var note = p.source === 'real'
        ? '大多是周末。去不远的地方，走反复走过的路，把同一条街看成了好几个季节。'
        : '走得远一些的那几回。风不一样，连照片里的光都不一样。';
      sec.innerHTML =
        '<p class="chapter-date">' + XJ.fmtDate(p.firstDate) + ' — ' + XJ.fmtDate(p.lastDate) + '</p>' +
        '<h2 class="chapter-title"><a class="place-link" data-province="' + XJ.escapeHtml(p.name) + '">' + p.name + '</a><span class="title-tail">，那些日子</span></h2>' +
        '<button type="button" class="chapter-photo" data-tilt data-province="' + XJ.escapeHtml(p.name) + '">' +
          '<span class="photo-frame"><img src="' + p.cover + '" alt="' + p.name + '的旅行影像" loading="lazy"><span class="tilt-glare"></span></span>' +
          '<span class="photo-scribble">' + XJ.escapeHtml(p.name) + '</span>' +
          '<span class="photo-arrow">↗</span>' +
        '</button>' +
        '<p class="chapter-note">' + note + '</p>' +
        '<a class="chapter-inline" data-province="' + XJ.escapeHtml(p.name) + '">' + INLINE_WORDS[i % INLINE_WORDS.length] + '</a>';
      Array.prototype.forEach.call(sec.querySelectorAll('[data-province]'), function (node) {
        node.addEventListener('click', function (e) { e.preventDefault(); goProvince(p.name, true, node); });
      });
      el.chapters.appendChild(sec);

      var dot = document.createElement('button');
      dot.className = 'rail-dot';
      dot.type = 'button';
      dot.setAttribute('aria-label', p.name);
      dot.addEventListener('click', function () { sec.scrollIntoView({ behavior: 'auto', block: 'center' }); });
      el.rail.appendChild(dot);
    });
  }

  function buildMap() {
    XJ.drawProvinces(el.wallMap, geo.provinces, XJ.fixedProjector, null);
    XJ.drawSeaIslands(el.wallMap, geo.seaIslands);
    var pts = data.provinces.map(function (p) { return pointOf(p.name); });
    el.route.setAttribute('d', pts.map(function (p, i) {
      return (i === 0 ? 'M' : 'L') + p.x.toFixed(2) + ',' + p.y.toFixed(2);
    }).join(' '));
    routeTotal = el.route.getTotalLength();
    el.route.style.strokeDasharray = routeTotal;
    el.route.style.strokeDashoffset = routeTotal;

    pts.forEach(function (p) {
      var pin = XJ.svgEl('g', { 'class': 'map-pin', opacity: 0, transform: 'translate(' + p.x.toFixed(2) + ',' + p.y.toFixed(2) + ')' });
      pin.appendChild(XJ.svgEl('circle', { 'class': 'halo', r: 9 }));
      pin.appendChild(XJ.svgEl('circle', { 'class': 'core', r: 4.5 }));
      el.markers.appendChild(pin);
    });
  }

  function cacheCollections() {
    pinNodes = Array.prototype.slice.call(el.markers.querySelectorAll('.map-pin'));
    provincePaths = Array.prototype.slice.call(el.wallMap.querySelectorAll('#provinces .province'));
    chapterNodes = Array.prototype.slice.call(el.chapters.querySelectorAll('.chapter'));
    dotNodes = Array.prototype.slice.call(el.rail.querySelectorAll('.rail-dot'));
  }

  /* ---------- 滚动 1:1 驱动器 ----------
     所有视觉状态 = scrollY 的线性函数；不做插值缓动、不设 transition。
     等价 GSAP scrub:true + ease:"none"。 */
  function measure() {
    if (!isHome()) return;
    vh = window.innerHeight;
    chapterCenters = chapterNodes.map(function (s) {
      return s.getBoundingClientRect().top + window.scrollY + s.offsetHeight / 2;
    });
    var finaleCenter = el.finale.getBoundingClientRect().top + window.scrollY + el.finale.offsetHeight / 2;
    var pts = data.provinces.map(function (p) { return pointOf(p.name); });

    // pos = 「视口中心抵达该锚点」时的 scrollY
    stops = [{ pos: 0, cx: CENTER_X, cy: CENTER_Y, zoom: 1 }];
    chapterCenters.forEach(function (c, i) {
      stops.push({ pos: Math.max(0, c - vh / 2), cx: pts[i].x, cy: pts[i].y, zoom: ZOOM_STORY });
    });
    stops.push({ pos: Math.max(0, finaleCenter - vh / 2), cx: CENTER_X, cy: CENTER_Y, zoom: 1 });
    // 保证严格递增，避免除零与倒退
    for (var k = 1; k < stops.length; k++) {
      if (stops[k].pos <= stops[k - 1].pos) stops[k].pos = stops[k - 1].pos + 1;
    }
    docSpan = Math.max(1, document.documentElement.scrollHeight - vh);
  }

  function frame() {
    ticking = false;
    if (!isHome() || !stops.length) return;
    var y = window.scrollY;
    var n = data.provinces.length;

    // 找到 y 落在哪一段，线性插值（ease:none）
    var i = 0;
    while (i < stops.length - 2 && y > stops[i + 1].pos) i++;
    var a = stops[i], b = stops[i + 1];
    var t = clamp((y - a.pos) / Math.max(1, b.pos - a.pos), 0, 1);

    // 1) 相机：连续跟随，没有任何追赶
    el.camera.style.transform = cameraTransform(
      lerp(a.cx, b.cx, t), lerp(a.cy, b.cy, t), lerp(a.zoom, b.zoom, t));

    // 2) 背景地图随下滑向左稍移，补掉左侧的空白
    var shift = clamp(y / docSpan, 0, 1) * SHIFT_MAX;
    el.mapBackground.style.transform = 'translate3d(' + (-shift).toFixed(1) + 'px,0,0)';

    // 连续章节索引 f：hero→-1，chapter_i→i，finale→n
    var f = i === 0 ? (-1 + t) : (i - 1 + t);
    currentF = f;

    // 3) 章节文字：由与视口中心的距离连续决定，1:1
    chapterNodes.forEach(function (s, idx) {
      var d = (y - stops[idx + 1].pos) / (vh * 0.78);
      var k = 1 - Math.min(1, Math.abs(d));
      s.style.opacity = (0.16 + 0.84 * k).toFixed(3);
      s.style.transform = 'translateY(' + (d * 16).toFixed(1) + 'px)';
    });

    // 4) 点位、省份、路线：全部按 f 连续推进，无离散跳变
    pinNodes.forEach(function (pin, idx) {
      pin.setAttribute('opacity', clamp(f - idx + 1, 0, 1).toFixed(2));
      pin.classList.toggle('is-active', Math.abs(f - idx) < 0.5);
    });
    var activeIdx = Math.round(clamp(f, 0, n - 1));
    provincePaths.forEach(function (node) {
      var name = node.getAttribute('data-province');
      var idx = -1;
      data.provinces.forEach(function (p, j) { if (p.name === name) idx = j; });
      node.classList.toggle('lit', idx >= 0 && f >= idx - 0.35);
      node.classList.toggle('active', idx === activeIdx && f >= 0);
    });
    var frac = clamp(f / Math.max(1, n - 1), 0, 1);
    el.route.style.strokeDashoffset = (routeTotal * (1 - frac)).toFixed(1);

    // 5) 进度轨
    el.rail.classList.toggle('show', f > -0.55 && f < n - 0.45);
    dotNodes.forEach(function (d, idx) { d.classList.toggle('active', idx === activeIdx && f >= 0); });
  }

  function onScroll() {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(frame);
  }
  function bindScrollDriver() {
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', function () { if (isHome()) { measure(); frame(); } });
    window.addEventListener('load', function () { if (isHome()) { measure(); frame(); } });
    document.addEventListener('keydown', function (e) {
      if (!isHome()) return;
      if (/^(INPUT|TEXTAREA)$/.test(e.target.tagName)) return;
      if (['ArrowDown', 'ArrowRight', 'ArrowUp', 'ArrowLeft'].indexOf(e.key) < 0) return;
      var dir = (e.key === 'ArrowDown' || e.key === 'ArrowRight') ? 1 : -1;
      var target = Math.round(clamp(currentF, 0, data.provinces.length - 1)) + dir;
      if (target < 0 || target >= data.provinces.length) return;
      e.preventDefault();
      window.scrollTo(0, stops[target + 1].pos);
    });
  }

  /* ---------- 第二层：省份照片墙 ---------- */
  function provincePhotos(name) {
    var seen = {}, out = [];
    data.records.filter(function (r) { return r.province === name && r.photos && r.photos.length; })
      .sort(function (a, b) { return b.date.localeCompare(a.date); })
      .forEach(function (r) {
        r.photos.forEach(function (src) {
          if (seen[src]) return;
          seen[src] = 1;
          out.push({ src: src, date: r.date, place: r.place || r.title, city: r.city, journeyId: r.journeyId, title: r.title });
        });
      });
    return out;
  }

  var STACK_LAYOUT = [
    { l: '1%', t: '3%', rot: -8, z: 3 },
    { l: '45%', t: '1%', rot: 6, z: 4 },
    { l: '12%', t: '31%', rot: 3, z: 5 },
    { l: '51%', t: '35%', rot: -5, z: 2 },
    { l: '28%', t: '52%', rot: 7, z: 1 }
  ];

  function renderProvince(name, viewOpts) {
    viewOpts = viewOpts || {};
    var summary = data.provinces.filter(function (p) { return p.name === name; })[0];
    if (!summary) return false;
    cityState.province = name;
    cityState.city = '';
    cityState.journey = null;

    el.provinceName.textContent = name;
    el.provinceSummary.textContent = summary.source === 'real'
      ? '先是周末，然后是长假。大部分路都在这里反复走，少数几趟走得远一点。'
      : '走得最远的一趟，留下的照片不多，却总翻出来看。';
    el.provinceWhisper.textContent = summary.source === 'real'
      ? '同一座城市，也能走出很多种天气。'
      : '远处的风，和平时不一样。';
    el.provinceEndText.textContent = '剩下的路，留到下次再摊开。';

    var photos = provincePhotos(name);

    // 一叠层叠拍立得：位置、角度、层级都不同，hover 抽起
    el.provinceStack.innerHTML = photos.slice(0, 5).map(function (p, i) {
      var L = STACK_LAYOUT[i];
      return '<button type="button" class="stack-card" data-tilt data-city="' + XJ.escapeHtml(p.city) + '" data-journey="' + XJ.escapeHtml(p.journeyId || '') + '" ' +
        'style="left:' + L.l + ';top:' + L.t + ';z-index:' + L.z + ';--rot:' + L.rot + 'deg;--i:' + (i * 105) + 'ms">' +
        '<img src="' + p.src + '" alt="' + XJ.escapeHtml(p.title) + '" loading="lazy">' +
        '<span class="stack-cap">' + XJ.escapeHtml(p.place) + '</span>' +
        '<span class="tilt-glare"></span></button>';
    }).join('');

    // 拼贴墙：混合尺寸 + 位移 + 旋转 + 手写便签穿插
    var html = '';
    photos.forEach(function (p, i) {
      var w = [2, 3, 2, 3, 2][i % 5];
      var h = [6, 8, 5, 7, 6][i % 5];
      var rot = [-3, 2, -1.5, 3, -2, 1.5][i % 6];
      var ox = [-4, 5, 0, -6, 4][i % 5];
      var oy = [3, -4, 5, 0, -3][i % 5];
      html += '<button type="button" class="paste" data-tilt ' +
        'data-city="' + XJ.escapeHtml(p.city) + '" data-journey="' + XJ.escapeHtml(p.journeyId || '') + '" ' +
        'style="--w:' + w + ';--h:' + h + ';--rot:' + rot + 'deg;--ox:' + ox + 'px;--oy:' + oy + 'px;--delay:' + Math.min(180, (i % 6) * 26) + 'ms">' +
        '<span class="paste-inner"><img src="' + p.src + '" alt="' + XJ.escapeHtml(p.title) + '" loading="lazy"><span class="tilt-glare"></span></span>' +
        '<span class="paste-cap">' + XJ.escapeHtml(p.place) + '</span>' +
        '<span class="paste-date">' + XJ.fmtDate(p.date) + '</span>' +
        '<span class="paste-hint">↗</span></button>';
      if ((i + 1) % 6 === 0) {
        html += '<div class="wall-note" style="--w:2;--h:3;--rot:' + (i % 2 ? 3 : -4) + 'deg;--ox:' + (i % 3 ? 8 : -8) + 'px">' +
          '<span class="note-date">' + XJ.fmtDate(p.date) + '</span>' + WHISPERS[(i / 6 | 0) % WHISPERS.length] + '</div>';
      }
    });
    el.wallFlow.innerHTML = html;

    Array.prototype.forEach.call(document.querySelectorAll('#provinceStack [data-city], #wallFlow .paste'), function (btn) {
      btn.addEventListener('click', function () { goCity(name, btn.dataset.city, btn.dataset.journey || null, true, btn); });
    });

    // 相机一次性放大到省（视图切换编排，非滚动链路）
    cameraTo(name, ZOOM_PROVINCE);
    provincePaths.forEach(function (node) {
      node.classList.toggle('lit', node.getAttribute('data-province') === name);
      node.classList.toggle('active', node.getAttribute('data-province') === name);
    });
    pinNodes.forEach(function (pin) { pin.setAttribute('opacity', 0); pin.classList.remove('is-active'); });
    el.route.style.strokeDashoffset = routeTotal;
    el.mapBackground.style.transform = 'translate3d(-58px,0,0)';

    showView('province', viewOpts);
    // 飞行交接期间不重放入场动画，否则目标元素 opacity 由动画锁定，交接帧会闪
    if (!viewOpts.morph) XJ.replay(el.provinceHead.querySelector('.province-head-copy'));
    XJ.observeReveal(el.viewProvince);
    XJ.bindTilt(el.viewProvince);
    return true;
  }

  /* ---------- 第三层：城市真实地图 ---------- */
  function icon(color, active) {
    var svg = '<svg xmlns="http://www.w3.org/2000/svg" width="28" height="36" viewBox="0 0 28 36">' +
      '<path d="M14 1C7 1 2 6 2 13c0 9 12 22 12 22s12-13 12-22C26 6 21 1 14 1Z" fill="' + color + '" stroke="#fff" stroke-width="' + (active ? 3 : 2) + '"/>' +
      '<circle cx="14" cy="13" r="' + (active ? 5 : 4) + '" fill="#fff"/></svg>';
    return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  }
  function markerStyle(color, active) {
    return new TMap.MarkerStyle({
      width: active ? 32 : 22, height: active ? 41 : 28,
      anchor: { x: active ? 16 : 11, y: active ? 38 : 26 }, src: icon(color, active)
    });
  }
  function fitBounds(points) {
    if (!points.length) return;
    var b = new TMap.LatLngBounds();
    points.forEach(function (p) { b.extend(new TMap.LatLng(p.lat, p.lng)); });
    map.fitBounds(b, { padding: 90 });
  }
  function journeyRecords(jid) {
    return cityState.records.filter(function (r) { return !jid || r.journeyId === jid; });
  }
  function renderMarkers() {
    var list = journeyRecords(cityState.journey).filter(function (r) { return r.lat && r.lng; });
    markerLayer.setGeometries(list.map(function (r, i) {
      return {
        id: r.id, styleId: r.source === 'sample' ? 'sample' : 'real',
        position: new TMap.LatLng(r.lat, r.lng), properties: { index: i, record: r }
      };
    }));
    if (playheadLayer) playheadLayer.setGeometries([]);
    return list;
  }
  function renderRoute() {
    var j = cityState.journeys.filter(function (x) { return x.id === cityState.journey; })[0];
    if (!j) { polylineLayer.setGeometries([]); return; }
    var pts = j.track && j.track.length > 1 ? j.track : journeyRecords(j.id).map(function (r) { return [r.lat, r.lng, r.date]; });
    polylineLayer.setGeometries([{ id: 'journey-route', styleId: 'route', paths: pts.map(function (p) { return new TMap.LatLng(p[0], p[1]); }) }]);
  }
  function renderJourneyStrip() {
    var html = '<button type="button" class="journey-chip' + (cityState.journey ? '' : ' active') + '" data-journey="">全部</button>';
    cityState.journeys.forEach(function (j) {
      html += '<button type="button" class="journey-chip' + (cityState.journey === j.id ? ' active' : '') + '" data-journey="' + XJ.escapeHtml(j.id) + '">' +
        XJ.fmtDate(j.date) + '<span>' + XJ.escapeHtml(j.title) + '</span></button>';
    });
    el.journeyStrip.innerHTML = html;
    Array.prototype.forEach.call(el.journeyStrip.querySelectorAll('.journey-chip'), function (btn) {
      btn.addEventListener('click', function () { selectJourney(btn.dataset.journey || null); });
    });
    // ② 选中胶囊：共用一个脱离文档流的块，前缘先走、后缘跟进、途中伸展、高度压缩 15%
    var active = el.journeyStrip.querySelector('.journey-chip.active');
    if (active) XJ.moveCapsule(el.journeyStrip, active, { duration: isMobile() ? 430 : 300 });
  }

  /* ② 筛选：不走 VT（VT 会冻结 DOM 快照，FLIP 动画看不见），
     直接更新 + 列表 FLIP 旧→新坐标；腾讯 MultiMarker 是 canvas，地图侧豁免 FLIP。 */
  function selectJourney(jid) {
    stopReplay();
    cityState.journey = jid;
    cityState.activeRecord = null;
    XJ.flipList({
      container: el.cityRecords, item: '.city-record',
      key: function (n) { return n.dataset.record; },
      layer: el.flightLayer,
      duration: isMobile() ? 440 : 300,
      update: function () {
        renderJourneyStrip();
        renderRecordList();
        clearDetail();
      }
    });
    renderMarkers();
    renderRoute();
    var list = renderMarkers();
    if (list.length) fitBounds(list);
    updateReplayBtn();
  }
  function renderRecordList() {
    var list = journeyRecords(cityState.journey).slice().sort(function (a, b) { return b.date.localeCompare(a.date); });
    el.cityRecords.innerHTML = list.map(function (r) {
      var thumb = r.photos && r.photos.length
        ? '<span class="rec-thumb"><img src="' + r.photos[0] + '" alt="" loading="lazy"></span>'
        : '<span class="rec-thumb blank"></span>';
      return '<button type="button" class="city-record' + (cityState.activeRecord === r.id ? ' active' : '') + '" data-tilt ' +
        'data-record="' + XJ.escapeHtml(r.id) + '">' + thumb +
        '<span><span class="city-record-date">' + XJ.fmtDate(r.date) + '</span>' +
        '<span class="city-record-title">' + XJ.escapeHtml(r.title || r.place) + '</span></span>' +
        '<span class="tilt-glare"></span></button>';
    }).join('');
    Array.prototype.forEach.call(el.cityRecords.querySelectorAll('.city-record'), function (btn) {
      btn.addEventListener('click', function () { showRecord(btn.dataset.record, true); });
    });
    XJ.bindTilt(el.cityRecords);
  }
  function clearDetail() {
    el.recordDetail.innerHTML = '<p class="detail-empty">那天的照片还压在纸底下。</p>';
  }
  function showRecord(id, focus) {
    var r = cityState.records.filter(function (x) { return x.id === id; })[0];
    if (!r) return;
    cityState.activeRecord = id;
    Array.prototype.forEach.call(el.cityRecords.querySelectorAll('.city-record'), function (btn) {
      btn.classList.toggle('active', btn.dataset.record === id);
    });

    /* ① 卡片展开：缩略图 / 卡片标题延续为详情首图 / 详情标题，
       用同名 view-transition-name 由 VT 自动 morph（变字号文字直接缩放，不复制节点）。 */
    var card = el.cityRecords.querySelector('.city-record.active');
    var thumb = card ? card.querySelector('.rec-thumb img') : null;
    var cardTitle = card ? card.querySelector('.city-record-title') : null;
    var useVT = !!(document.startViewTransition && !XJ.prefersReduced());
    var token = ++vtToken;
    clearVtNames();
    if (useVT) {
      if (thumb && r.photos && r.photos.length) { thumb.style.viewTransitionName = VT_NAME; vtNamed.push(thumb); }
      if (cardTitle) { cardTitle.style.viewTransitionName = VT_TITLE; vtNamed.push(cardTitle); }
    }

    var photos = (r.photos || []).map(function (src) { return '<img src="' + src + '" alt="' + XJ.escapeHtml(r.title) + '" loading="lazy">'; }).join('');
    var html =
      '<div class="swap-in">' +
      '<p class="detail-kicker">' + XJ.categoryLabel(r.category) + (r.source === 'sample' ? ' · 补充示例' : '') + '</p>' +
      '<h3>' + XJ.escapeHtml(r.title) + '</h3>' +
      '<p class="detail-time">' + XJ.fmtTime(r.date) + '</p>' +
      '<p class="detail-place">' + XJ.escapeHtml(r.place || '') + '</p>' +
      (photos ? '<div class="detail-photos">' + photos + '</div>' : '') +
      (r.note ? '<p class="detail-note">' + XJ.escapeHtml(r.note) + '</p>' : '') +
      '<p class="detail-journey">' + XJ.escapeHtml(r.journeyTitle) + '</p></div>';
    XJ.transition(function () {
      el.recordDetail.innerHTML = html;
      if (useVT) {
        var first = el.recordDetail.querySelector('.detail-photos img');
        var h3 = el.recordDetail.querySelector('h3');
        if (first && r.photos && r.photos.length) { first.style.viewTransitionName = VT_NAME; vtNamed.push(first); }
        if (h3) { h3.style.viewTransitionName = VT_TITLE; vtNamed.push(h3); }
      }
    }, el.recordDetail, {
      onDone: function () { if (token === vtToken) clearVtNames(); }
    });
    // 降级路径（无 VT）：仅终点存在的内容在位移过半后依次淡入
    if (!useVT) {
      var swap = el.recordDetail.querySelector('.swap-in');
      if (swap) {
        swap.classList.add('is-pending');
        window.setTimeout(function () { swap.classList.add('content-shown'); }, Math.round(durView() * 0.5));
      }
    }
    if (r.lat && r.lng) {
      markerLayer.updateGeometries([{ id: r.id, styleId: r.source === 'sample' ? 'sampleActive' : 'realActive', position: new TMap.LatLng(r.lat, r.lng) }]);
      if (focus) map.easeTo({ center: new TMap.LatLng(r.lat, r.lng), zoom: Math.max(map.getZoom(), 15) }, { duration: 500 });
    }
  }
  function updateReplayBtn() { el.replayBtn.disabled = !cityState.journey; }
  function stopReplay() {
    if (replayTimer) { clearInterval(replayTimer); replayTimer = null; }
    el.replayBtn.textContent = '↺';
    if (playheadLayer) playheadLayer.setGeometries([]);
  }
  function replay() {
    if (replayTimer) { stopReplay(); return; }
    var j = cityState.journeys.filter(function (x) { return x.id === cityState.journey; })[0];
    if (!j) return;
    var pts = j.track && j.track.length > 1 ? j.track : journeyRecords(j.id).map(function (r) { return [r.lat, r.lng, r.date]; });
    var i = 0;
    el.replayBtn.textContent = '■';
    replayTimer = setInterval(function () {
      if (i >= pts.length) { stopReplay(); return; }
      var slice = pts.slice(0, i + 1);
      polylineLayer.setGeometries([{ id: 'journey-route', styleId: 'route', paths: slice.map(function (p) { return new TMap.LatLng(p[0], p[1]); }) }]);
      var head = pts[i];
      playheadLayer.setGeometries([{ id: 'playhead', styleId: 'playhead', position: new TMap.LatLng(head[0], head[1]) }]);
      map.panTo(new TMap.LatLng(head[0], head[1]));
      if (head[2]) {
        var reached = journeyRecords(j.id).filter(function (r) { return r.date <= head[2]; });
        if (reached.length) showRecord(reached[reached.length - 1].id, false);
      }
      i += Math.max(1, Math.ceil(pts.length / 140));
    }, 40);
  }

  function buildCityMap() {
    var first = cityState.records.filter(function (r) { return r.lat && r.lng; })[0];
    map = new TMap.Map(el.cityMap, {
      zoom: 13,
      center: new TMap.LatLng(first.lat, first.lng),
      baseMap: { type: 'vector', features: ['base', 'point', 'label'] }
    });
    markerLayer = new TMap.MultiMarker({
      id: 'record-markers', map: map,
      styles: {
        real: markerStyle('#a64835', false), realActive: markerStyle('#a64835', true),
        sample: markerStyle('#2f5a49', false), sampleActive: markerStyle('#2f5a49', true)
      }, geometries: []
    });
    polylineLayer = new TMap.MultiPolyline({
      id: 'journey-route', map: map,
      styles: { route: new TMap.PolylineStyle({ color: '#a64835', width: 5, borderWidth: 2, borderColor: '#ffffff', lineCap: 'round' }) },
      geometries: []
    });
    playheadLayer = new TMap.MultiMarker({
      id: 'playhead', map: map,
      styles: { playhead: new TMap.MarkerStyle({ width: 16, height: 16, anchor: { x: 8, y: 8 }, src: icon('#173d31', false) }) },
      geometries: []
    });
    markerLayer.on('click', function (evt) { showRecord(evt.geometry.id, false); });
    el.allRecordsBtn.addEventListener('click', function () { selectJourney(null); });
    el.replayBtn.addEventListener('click', replay);
    cityBuilt = true;
  }

  /* ⑤ 省份照片 → 城市记录：飞行到第一条记录的缩略图，底图在位移过半后淡入。
     腾讯底图首载可能 1–3s，用 is-morphing 让它先不抢占画面，交接后自然填充瓦片。 */
  function morphCityIn(fromRect, fromRot, src) {
    var toEl = el.cityRecords.querySelector('.city-record .rec-thumb img');
    if (!fromRect || !toEl || XJ.prefersReduced()) { flushFocus(); return; }
    el.viewCity.classList.add('is-morphing');
    el.cityMapShell.classList.add('is-morphing');
    el.cityMapShell.classList.remove('content-shown');
    void el.viewCity.offsetWidth;
    var flew = flyPhoto(fromRect, toEl, src, {
      rotateFrom: fromRot,
      onHalf: function () { el.cityMapShell.classList.add('content-shown'); },
      onDone: function () {
        el.viewCity.classList.remove('is-morphing');
        el.cityMapShell.classList.remove('is-morphing', 'content-shown');
        flushFocus();
      }
    });
    if (!flew) {
      el.viewCity.classList.remove('is-morphing');
      el.cityMapShell.classList.remove('is-morphing');
      flushFocus();
    }
  }

  function goCity(province, city, journey, push, source) {
    var records = data.records.filter(function (r) { return r.province === province && r.city === city; });
    if (!records.length) return false;
    stopReplay();
    cityState.province = province;
    cityState.city = city;
    el.cityMap.dataset.city = city;
    cityState.records = records;
    cityState.activeRecord = null;
    var ids = [];
    records.forEach(function (r) { if (ids.indexOf(r.journeyId) < 0) ids.push(r.journeyId); });
    cityState.journeys = ids.map(function (id) { return data.journeys.filter(function (j) { return j.id === id; })[0]; })
      .filter(Boolean).sort(function (a, b) { return b.date.localeCompare(a.date); });
    cityState.journey = journey && ids.indexOf(journey) >= 0 ? journey : null;

    // 视图切换前测量来源照片：切换后省份视图会淡出并位移，再测会失真
    var fromEl = source ? source.querySelector('img') : null;
    var fromRect = fromEl ? XJ.rectOf(fromEl) : null;
    var fromRot = fromEl ? rotOf(fromEl) : 0;
    var fromSrc = fromEl ? fromEl.getAttribute('src') : null;
    var morph = !!(fromRect && fromSrc && !XJ.prefersReduced());

    document.title = '行迹 · ' + city;
    showView('city', { deferFocus: morph });
    if (!cityBuilt) buildCityMap();
    setTimeout(function () { if (map) map.resize(); }, 700);
    el.journeyStrip._capState = null;   // 换城市时胶囊静态落位，不做跨屏滑动
    renderJourneyStrip();
    renderMarkers();
    renderRoute();
    renderRecordList();
    clearDetail();
    fitBounds(renderMarkers());
    updateReplayBtn();
    XJ.bindTilt(el.viewCity);
    morphCityIn(fromRect, fromRot, fromSrc);
    if (push) pushUrl('city', province, city, cityState.journey);
    return true;
  }

  /* ③ 章节照片 / 省名 → 省份照片墙：共享元素飞行交接，
     被点照片延续为头部第一张拍立得，省名同一行文字直接做字号缩放。
     深链接（无来源元素）自动降级为普通视图切换。 */
  function chapterPhotoOf(source) {
    if (!source) return null;
    var scope = source.closest ? source.closest('.chapter') : null;
    var btn = (source.classList && source.classList.contains('chapter-photo'))
      ? source : (scope ? scope.querySelector('.chapter-photo') : null);
    return btn ? btn.querySelector('.photo-frame img') : null;
  }
  function chapterNameOf(source) {
    if (!source) return null;
    if (source.classList && source.classList.contains('place-link')) return source;
    var scope = source.closest ? source.closest('.chapter') : null;
    return scope ? scope.querySelector('.place-link') : null;
  }
  function textRect(node) {
    if (!node) return null;
    try {
      var range = document.createRange();
      range.selectNodeContents(node);
      var r = range.getBoundingClientRect();
      if (r.width > 1 && r.height > 1) return r;
    } catch (e) {}
    return node.getBoundingClientRect();
  }

  function morphProvinceIn(origin, name, enabled) {
    var target = el.provinceStack.querySelector('.stack-card img');
    if (!enabled || !target) { flushFocus(); return; }
    // 底板瞬时就位后再测终点，保证首末帧与静止状态像素重合
    el.viewProvince.classList.add('is-morphing');
    el.viewProvince.classList.remove('content-shown');
    void el.viewProvince.offsetWidth;
    var flew = flyPhoto(origin.photoRect, target, origin.photoSrc, {
      rotateFrom: origin.photoRot,
      onHalf: function () { el.viewProvince.classList.add('content-shown'); },
      onDone: function () {
        el.viewProvince.classList.remove('is-morphing', 'content-shown');
        flushFocus();
      }
    });
    if (!flew) {
      el.viewProvince.classList.remove('is-morphing');
      el.viewProvince.classList.add('content-shown');
      flushFocus();
      return;
    }
    // 省名：等比字号缩放（构造同宽高比的末态矩形，避免文字被横向拉伸）
    var nf = origin.nameRect, nt = textRect(el.provinceName);
    if (nf && nt) {
      var k = nt.height / Math.max(1, nf.height);
      trackFlight(XJ.flight({
        from: { left: nf.left, top: nf.top, width: nf.width, height: nf.height },
        to: { left: nt.left, top: nt.top, width: nf.width * k, height: nf.height * k },
        text: name, fontSize: nf.height * 0.84,
        color: getComputedStyle(origin.nameEl).color,
        layer: el.flightLayer, hideTarget: el.provinceName,
        duration: durView(), className: 'flight-province-name'
      }));
    }
  }

  function goProvince(name, push, source) {
    var origin = {
      photo: chapterPhotoOf(source),
      nameEl: chapterNameOf(source),
      node: source
    };
    origin.photoSrc = origin.photo ? origin.photo.getAttribute('src') : null;
    // 视图切换前测量：showView 会 scrollTo(0,0)，之后章节照片已离开视口
    origin.photoRect = origin.photo ? XJ.rectOf(origin.photo) : null;
    origin.photoRot = origin.photo ? rotOf(origin.photo) : 0;
    origin.nameRect = origin.nameEl ? textRect(origin.nameEl) : null;
    var morph = !!(origin.photoRect && origin.photoSrc && !XJ.prefersReduced());
    if (!renderProvince(name, { deferFocus: morph, morph: morph })) return false;
    document.title = '行迹 · ' + name;
    if (push) pushUrl('province', name);
    if (source) homeTrigger = { node: source, photoEl: origin.photo };
    morphProvinceIn(origin, name, morph);
    return true;
  }

  /* ④ 省份 → 全国：头部照片逆飞行回原章节照片，相机连续落回该省章节 scroll 位 */
  function goHome(push) {
    stopReplay();
    var i = -1;
    data.provinces.forEach(function (p, idx) { if (p.name === cityState.province) i = idx; });

    // 切换前测量来源（切换后省份层会淡出并位移，再测会失真）
    var fromEl = el.provinceStack.querySelector('.stack-card img');
    var fromRect = fromEl ? XJ.rectOf(fromEl) : null;
    var fromRot = fromEl ? rotOf(fromEl) : 0;
    var fromSrc = fromEl ? fromEl.getAttribute('src') : null;
    var restore = homeTrigger ? homeTrigger.node : null;
    var chapter = restore && restore.closest ? restore.closest('.chapter') : null;
    var focusBack = chapter ? chapter.querySelector('.chapter-photo') : null;

    showView('home', { restoreFocus: focusBack });
    document.body.classList.add('camera-ease');   // showView 会重置 className，须在其后添加
    document.title = data.title + ' · ' + data.subtitle;
    measure();                       // 回家后重新量章节位置
    if (i >= 0) {
      cityState.province = '';
      window.scrollTo(0, stops[i + 1].pos);
    } else {
      window.scrollTo(0, 0);
    }
    frame();
    setTimeout(function () { document.body.classList.remove('camera-ease'); }, 640);
    if (push) pushUrl('home');

    var toEl = restore ? chapterPhotoOf(restore) : null;
    var end = function () { homeTrigger = null; flushFocus(); };
    if (!(fromRect && toEl && flyPhoto(fromRect, toEl, fromSrc, { rotateFrom: fromRot, onDone: end }))) end();
  }

  /* ④ 城市 → 省份：详情/缩略图逆飞行回省份头部拍立得，原路退回 */
  function backFromCity(push) {
    var prov = cityState.province;
    if (!prov) { goHome(push); return; }
    var fromEl = el.recordDetail.querySelector('.detail-photos img') ||
                 el.cityRecords.querySelector('.city-record .rec-thumb img');
    var fromRect = fromEl ? XJ.rectOf(fromEl) : null;
    var fromRot = fromEl ? rotOf(fromEl) : 0;
    var fromSrc = fromEl ? fromEl.getAttribute('src') : null;
    var morph = !!(fromRect && !XJ.prefersReduced());

    if (!renderProvince(prov, { deferFocus: morph, morph: morph })) return;
    document.title = '行迹 · ' + prov;
    if (push) pushUrl('province', prov);

    var toEl = el.provinceStack.querySelector('.stack-card img');
    if (morph && toEl) {
      el.viewProvince.classList.add('is-morphing');
      el.viewProvince.classList.remove('content-shown');
      void el.viewProvince.offsetWidth;
      var end = function () {
        el.viewProvince.classList.remove('is-morphing', 'content-shown');
        flushFocus();
      };
      if (!flyPhoto(fromRect, toEl, fromSrc, {
        rotateFrom: fromRot,
        onHalf: function () { el.viewProvince.classList.add('content-shown'); },
        onDone: end
      })) {
        el.viewProvince.classList.remove('is-morphing');
        flushFocus();
      }
    } else flushFocus();
  }

  function bindNav() {
    var back = function (push) {
      if (document.body.classList.contains('level-city')) backFromCity(push);
      else goHome(push);
    };
    el.returnBtn.addEventListener('click', function () { back(true); });
    document.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape' || isHome()) return;
      back(true);
    });
    window.addEventListener('popstate', function (e) {
      var s = e.state || readUrl();
      if (s.level === 'city') goCity(s.province, s.city, s.journey, false);
      else if (s.level === 'province') {
        if (document.body.classList.contains('level-city')) backFromCity(false);
        else goProvince(s.province, false);
      } else goHome(false);
    });
  }

  /* ---------- 启动 ---------- */
  function main() {
    cacheDom();
    document.body.classList.add('level-home');   // 初始层级，滚动驱动器的开关
    Promise.all([
      XJ.loadJSON('data/footprints.json'),
      XJ.loadJSON('data/china_provinces_detailed.json')
    ]).then(function (res) {
      data = res[0]; geo = res[1];
      geo.provinces.forEach(function (p) { byName[p.name] = p; });
      $('hero-sub').textContent = data.subtitle;
      $('hero-intro').textContent = '先是从手机里翻出来的深圳坐标，再往外走远一点。地图上的颜色会褪，当时的风还在。';
      $('finaleText').textContent = '手机里反复走过的地方，和从那里向外延伸的几段路，收拢成一张纸。地图会褪色，风不会。';
      document.title = data.title + ' · ' + data.subtitle;

      buildMap();
      buildChapters();
      cacheCollections();
      bindNav();
      bindScrollDriver();
      XJ.initMotion();
      measure();
      frame();
      setTimeout(function () { if (isHome()) { measure(); frame(); } }, 240);

      var s = readUrl();
      // 进度深链接：?at=<px> 直接落到某个滚动位置，便于逐帧校验与分享
      var atParam = parseInt(new URLSearchParams(location.search).get('at'), 10);
      if (s.level === 'home' && !isNaN(atParam)) {
        window.scrollTo(0, atParam);
        frame();
      }
      if (s.level === 'city') goCity(s.province, s.city, s.journey, false);
      else if (s.level === 'province') goProvince(s.province, false);
    }).catch(function (err) {
      $('hero-intro').textContent = '地图暂时没能展开：' + err.message;
      console.error(err);
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', main);
  else main();
})();
