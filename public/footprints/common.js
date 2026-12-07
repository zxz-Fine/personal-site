/* 行迹 Web 公共能力：静态数据读取、边界投影、SVG 绘制、格式化与动效原语。
   第六版：新增连续性原语（飞行副本 / FLIP / 相机当前帧接管 / 选中胶囊 / 减弱动态降级）。 */
(function () {
  'use strict';

  var VIEW_W = 1000;
  var VIEW_H = 700;
  var LON_MIN = 73;
  var LON_MAX = 135;
  var LAT_MIN = 18;
  var LAT_MAX = 54;
  var EASE_FLIGHT = 'cubic-bezier(.32,.72,0,1)';

  function loadJSON(path) {
    return fetch(path).then(function (r) {
      if (!r.ok) throw new Error(path + ' HTTP ' + r.status);
      return r.json();
    });
  }

  function svgEl(tag, attrs) {
    var node = document.createElementNS('http://www.w3.org/2000/svg', tag);
    Object.keys(attrs || {}).forEach(function (k) { node.setAttribute(k, attrs[k]); });
    return node;
  }

  function fixedProjector(lng, lat) {
    return {
      x: (lng - LON_MIN) / (LON_MAX - LON_MIN) * VIEW_W,
      y: (LAT_MAX - lat) / (LAT_MAX - LAT_MIN) * VIEW_H
    };
  }

  function boundsOfRings(rings) {
    var minLng = Infinity, maxLng = -Infinity, minLat = Infinity, maxLat = -Infinity;
    rings.forEach(function (ring) {
      ring.forEach(function (p) {
        if (p[0] < minLng) minLng = p[0];
        if (p[0] > maxLng) maxLng = p[0];
        if (p[1] < minLat) minLat = p[1];
        if (p[1] > maxLat) maxLat = p[1];
      });
    });
    return { minLng: minLng, maxLng: maxLng, minLat: minLat, maxLat: maxLat };
  }

  function fittedProjector(rings, pad) {
    var b = boundsOfRings(rings);
    var spanLng = Math.max(0.0001, b.maxLng - b.minLng);
    var spanLat = Math.max(0.0001, b.maxLat - b.minLat);
    var scale = Math.min((VIEW_W - pad * 2) / spanLng, (VIEW_H - pad * 2) / spanLat);
    return function (lng, lat) {
      return {
        x: VIEW_W / 2 + (lng - (b.minLng + b.maxLng) / 2) * scale,
        y: VIEW_H / 2 - (lat - (b.minLat + b.maxLat) / 2) * scale
      };
    };
  }

  function ringPath(rings, project) {
    return rings.map(function (ring) {
      return ring.map(function (p, i) {
        var q = project(p[0], p[1]);
        return (i === 0 ? 'M' : 'L') + q.x.toFixed(2) + ',' + q.y.toFixed(2);
      }).join(' ') + ' Z';
    }).join(' ');
  }

  function drawProvinces(svg, provinces, project, activeName) {
    var g = svg.querySelector('#provinces');
    if (!g) return;
    g.textContent = '';
    provinces.forEach(function (prov) {
      var isActive = activeName && prov.name === activeName;
      g.appendChild(svgEl('path', {
        d: ringPath(prov.rings, project),
        'class': 'province' + (isActive ? ' active' : ''),
        'data-province': prov.name
      }));
    });
  }

  function drawSeaIslands(svg, rings) {
    var inset = svg.querySelector('#seaInset');
    if (!inset || !rings || !rings.length) return;
    inset.textContent = '';
    var x = VIEW_W - 118, y = VIEW_H - 176, w = 96, h = 152;
    inset.appendChild(svgEl('rect', { x: x, y: y, width: w, height: h, fill: 'var(--paper)', stroke: '#d5cfc2', 'stroke-width': 1 }));
    var b = boundsOfRings(rings);
    var spanLng = Math.max(0.0001, b.maxLng - b.minLng);
    var spanLat = Math.max(0.0001, b.maxLat - b.minLat);
    var scale = Math.min((w - 16) / spanLng, (h - 34) / spanLat);
    var project = function (lng, lat) {
      return {
        x: x + (w - spanLng * scale) / 2 + (lng - b.minLng) * scale,
        y: y + 8 + (b.maxLat - lat) * scale
      };
    };
    rings.forEach(function (ring) {
      inset.appendChild(svgEl('path', {
        d: ringPath([ring], project),
        fill: 'var(--pine)',
        stroke: 'var(--pine-deep)',
        'stroke-width': 0.6
      }));
    });
    var label = svgEl('text', {
      x: x + w / 2, y: y + h - 8, 'text-anchor': 'middle',
      'font-size': 11, fill: 'var(--ink-faint)', 'font-family': 'var(--sans)'
    });
    label.textContent = '南海诸岛';
    inset.appendChild(label);
  }

  function query(name) {
    var params = new URLSearchParams(location.search);
    return params.get(name);
  }

  function fmtDate(value) {
    if (!value) return '';
    return value.slice(0, 10).replace(/-/g, '.');
  }

  function fmtTime(value) {
    if (!value || value.length < 16) return fmtDate(value);
    return fmtDate(value) + ' ' + value.slice(11, 16);
  }

  function categoryLabel(category) {
    return ({ SCENERY: '风景', FOOD: '食事', NOTE: '随手记', TRANSIT: '路上', SAMPLE: '补充示例' })[category] || '足迹';
  }

  function escapeHtml(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
    });
  }

  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }
  function lerp(a, b, t) { return a + (b - a) * t; }

  /* ---------- 原有入场原语 ---------- */

  function stagger(container, steps) {
    var kids = Array.prototype.slice.call(container.children);
    kids.forEach(function (el, i) {
      el.style.setProperty('--i', (steps[i] === undefined ? steps[steps.length - 1] : steps[i]) + 'ms');
    });
  }

  function enter(container) {
    if (!container) return;
    container.classList.remove('is-ready');
    void container.offsetWidth;
    requestAnimationFrame(function () { requestAnimationFrame(function () { container.classList.add('is-ready'); }); });
  }

  function replay(container) {
    if (!container) return;
    var kids = Array.prototype.slice.call(container.children);
    kids.forEach(function (k) { k.style.animation = 'none'; });
    void container.offsetWidth;
    kids.forEach(function (k) { k.style.animation = ''; });
  }

  function observeReveal(root) {
    var els = Array.prototype.slice.call((root || document).querySelectorAll('[data-reveal]'));
    if (!els.length) return;
    if (!('IntersectionObserver' in window)) {
      els.forEach(function (el) { el.classList.add('revealed'); });
      return;
    }
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        if (!e.isIntersecting) return;
        e.target.classList.add('revealed');
        io.unobserve(e.target);
      });
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0.08 });
    els.forEach(function (el, i) {
      if (!el.style.getPropertyValue('--delay')) {
        el.style.setProperty('--delay', Math.min(160, (i % 5) * 32) + 'ms');
      }
      io.observe(el);
    });
  }

  function prefersReduced() {
    return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }

  function rectOf(node) {
    if (!node) return null;
    var r = node.getBoundingClientRect();
    return { left: r.left, top: r.top, width: r.width, height: r.height, right: r.right, bottom: r.bottom };
  }

  /* 同文档内容交换：优先 View Transitions；减弱动态效果时只留约 150ms 淡入淡出。
     第三个参数可选 onDone，在 VT 结束（或降级更新完成）后回调，用于清理临时 view-transition-name。 */
  function transition(update, container, opts) {
    opts = opts || {};
    var done = function () { if (opts.onDone) opts.onDone(); };
    if (prefersReduced()) {
      update();
      if (container) fadeOnly(container, 150);
      done();
      return null;
    }
    if (document.startViewTransition) {
      var vt = document.startViewTransition(update);
      if (vt && vt.finished) vt.finished.then(done, done);
      else done();
      return vt;
    }
    update();
    done();
    return null;
  }

  function fadeOnly(node, dur) {
    if (!node || !node.animate) return;
    node.animate([{ opacity: 0 }, { opacity: 1 }], { duration: dur || 150, easing: 'linear' });
  }

  /* ---------- 连续性原语：飞行副本（跨视图共享元素） ----------
     初态矩形 → 末态矩形，只用 transform 平移+缩放；真实目标元素动画期间隐藏，
     末帧同帧交接，首末帧与静止状态像素重合，不做交叉淡化。 */
  function flight(opts) {
    var from = opts.from, to = opts.to;
    if (!from || !to || prefersReduced()) { if (opts.onDone) opts.onDone(); return null; }
    var layer = opts.layer || document.body;
    var g = document.createElement('div');
    g.className = 'flight' + (opts.text != null ? ' flight-text' : '') + (opts.className ? ' ' + opts.className : '');
    g.setAttribute('aria-hidden', 'true');
    g.style.left = from.left + 'px';
    g.style.top = from.top + 'px';
    g.style.width = from.width + 'px';
    g.style.height = from.height + 'px';
    if (opts.text != null) {
      g.textContent = opts.text;
      g.style.fontSize = (opts.fontSize || from.height * 0.78) + 'px';
      if (opts.color) g.style.color = opts.color;
    } else {
      var img = document.createElement('img');
      img.src = opts.src; img.alt = '';
      g.appendChild(img);
    }
    if (opts.radius) g.style.borderRadius = opts.radius;
    layer.appendChild(g);
    if (opts.hideTarget) opts.hideTarget.style.visibility = 'hidden';

    var sx = to.width / Math.max(1, from.width);
    var sy = to.height / Math.max(1, from.height);
    if (opts.uniform) { sx = sy = Math.max(sx, sy); }
    // 以中心为变换原点：末帧左上角仍精确落在 to.left/top，且可携带旋转，
    // 使首帧与「静止状态的被点卡片」、末帧与「静止状态的目标卡片」像素重合。
    var tx = (to.left + to.width / 2) - (from.left + from.width / 2);
    var ty = (to.top + to.height / 2) - (from.top + from.height / 2);
    var r0 = opts.rotateFrom || 0;
    var r1 = opts.rotateTo == null ? r0 : opts.rotateTo;
    var rot = function (r) { return ' rotate(' + r.toFixed(2) + 'deg)'; };
    var dur = opts.duration || 480;
    var frames = [
      { transform: 'translate(0px,0px) scale(1,1)' + rot(r0), opacity: 1, offset: 0 },
      { transform: 'translate(' + (tx * 0.5).toFixed(1) + 'px,' + (ty * 0.5).toFixed(1) + 'px) scale(' + (1 + (sx - 1) * 0.5).toFixed(4) + ',' + (1 + (sy - 1) * 0.5).toFixed(4) + ')' + rot((r0 + r1) / 2), opacity: 1, offset: 0.5 },
      { transform: 'translate(' + tx.toFixed(1) + 'px,' + ty.toFixed(1) + 'px) scale(' + sx.toFixed(4) + ',' + sy.toFixed(4) + ')' + rot(r1), opacity: 1, offset: 1 }
    ];
    var anim = g.animate(frames, { duration: dur, easing: opts.easing || EASE_FLIGHT, fill: 'forwards' });
    var halfDone = false, halfTimer = null, finished = false;
    if (opts.onHalf) {
      halfTimer = window.setTimeout(function () {
        if (!halfDone && !finished) { halfDone = true; opts.onHalf(); }
      }, dur * 0.5);
    }
    var cleanup = function () {
      if (finished) return;
      finished = true;
      if (halfTimer) window.clearTimeout(halfTimer);
      if (opts.hideTarget) opts.hideTarget.style.visibility = '';
      g.remove();
    };
    anim.onfinish = function () {
      cleanup();
      if (opts.onDone) opts.onDone();
    };
    return {
      ghost: g, anim: anim,
      cancel: function () {
        if (finished) return;
        try { anim.cancel(); } catch (e) {}
        cleanup();
      }
    };
  }

  /* 列表 FLIP：旧坐标 → 新坐标；仅终点存在的内容位移过半后淡入，
     仅起点存在的内容前 30% 淡出（用脱离文档流的幽灵，不触发父级重排）。 */
  function flipList(opts) {
    var container = opts.container, sel = opts.item, keyOf = opts.key;
    var oldList = [];
    Array.prototype.forEach.call(container.querySelectorAll(sel), function (n) {
      oldList.push({ key: keyOf(n), rect: rectOf(n), node: n });
    });
    var before = {};
    oldList.forEach(function (o) { before[o.key] = o.rect; });
    opts.update();
    if (prefersReduced()) return;
    var layer = opts.layer || document.body;
    var dur = opts.duration || 400;
    var now = {};
    Array.prototype.forEach.call(container.querySelectorAll(sel), function (n) { now[keyOf(n)] = n; });

    oldList.forEach(function (o) {
      if (now[o.key]) return;
      var g = o.node.cloneNode(true);
      g.classList.add('flip-ghost');
      g.style.left = o.rect.left + 'px';
      g.style.top = o.rect.top + 'px';
      g.style.width = o.rect.width + 'px';
      g.style.height = o.rect.height + 'px';
      layer.appendChild(g);
      var a = g.animate([{ opacity: 1 }, { opacity: 0, offset: 0.3 }, { opacity: 0 }],
        { duration: dur, easing: 'linear', fill: 'forwards' });
      a.onfinish = function () { g.remove(); };
    });

    Object.keys(now).forEach(function (k) {
      var n = now[k], a = rectOf(n), b = before[k];
      if (b) {
        var dx = b.left - a.left, dy = b.top - a.top;
        var sx = b.width / Math.max(1, a.width), sy = b.height / Math.max(1, a.height);
        if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5 && Math.abs(sx - 1) < 0.01 && Math.abs(sy - 1) < 0.01) return;
        n.animate([
          { transform: 'translate(' + dx.toFixed(1) + 'px,' + dy.toFixed(1) + 'px) scale(' + sx.toFixed(3) + ',' + sy.toFixed(3) + ')' },
          { transform: 'none' }
        ], { duration: dur, easing: EASE_FLIGHT });
      } else {
        n.animate([{ opacity: 0 }, { opacity: 0, offset: 0.5 }, { opacity: 1 }],
          { duration: dur, easing: 'linear' });
      }
    });
  }

  /* 相机：从「当前帧」接管，而非 CSS transition 的上次声明值。
     DOMMatrix 解析当前 translate/scale，WAAPI 连续插值，打断时取消重算。 */
  function currentTransform(node) {
    var t = getComputedStyle(node).transform;
    if (!t || t === 'none') return { tx: 0, ty: 0, s: 1 };
    try {
      var m = new DOMMatrix(t);
      return { tx: m.e, ty: m.f, s: Math.sqrt(m.a * m.a + m.b * m.b) || 1 };
    } catch (e) { return { tx: 0, ty: 0, s: 1 }; }
  }
  function matOf(c) {
    return 'translate(' + c.tx.toFixed(2) + 'px,' + c.ty.toFixed(2) + 'px) scale(' + c.s.toFixed(4) + ')';
  }
  function animateCamera(node, target, opts) {
    opts = opts || {};
    var from = currentTransform(node);
    var dur = opts.duration || 560;
    var done = function () { if (opts.onDone) opts.onDone(); };
    if (prefersReduced()) { node.style.transform = matOf(target); done(); return null; }
    if (node.getAnimations) node.getAnimations().forEach(function (a) { a.cancel(); });
    // WAAPI 与 CSS transition 会抢同一属性：动画期间临时关掉内联 transition，末帧恢复
    var prevTransition = node.style.transition;
    node.style.transition = 'none';
    var anim = node.animate([
      { transform: matOf(from) },
      { transform: matOf(target) }
    ], { duration: dur, easing: EASE_FLIGHT, fill: 'forwards' });
    anim.onfinish = function () {
      node.style.transform = matOf(target);
      node.style.transition = prevTransition;
      anim.cancel();
      done();
    };
    anim.oncancel = function () { node.style.transition = prevTransition; };
    return anim;
  }

  /* 选中胶囊：共用一个脱离文档流的块，前缘先走、后缘跟进、途中伸展、高度压缩 15%。 */
  function moveCapsule(strip, chip, opts) {
    opts = opts || {};
    if (!strip || !chip) return;
    var cap = strip.querySelector('.chip-capsule');
    if (!cap) {
      cap = document.createElement('span');
      cap.className = 'chip-capsule';
      cap.setAttribute('aria-hidden', 'true');
      strip.appendChild(cap);
    }
    var r = chip.getBoundingClientRect(), s = strip.getBoundingClientRect();
    var to = { x: r.left - s.left + strip.scrollLeft, y: r.top - s.top, w: r.width, h: r.height };
    // 状态存在 strip 上：renderJourneyStrip 用 innerHTML 重建 chips 时胶囊被删，
    // 下一次仍能读到上一帧位置，保持连续（否则每次筛选都变成硬跳）。
    var from = strip._capState || cap._state;
    strip._capState = to;
    cap._state = to;
    var tf = function (c) {
      return 'translate(' + c.x.toFixed(1) + 'px,' + c.y.toFixed(1) + 'px) scale(' + c.w.toFixed(1) + ',' + c.h.toFixed(1) + ')';
    };
    cap.style.transform = tf(to);
    if (prefersReduced() || !from) return;
    var dir = to.x >= from.x ? 1 : -1;
    cap.animate([
      { transform: tf(from), offset: 0 },
      { transform: 'translate(' + ((from.x + to.x) / 2 + dir * 9).toFixed(1) + 'px,' + from.y.toFixed(1) + 'px) scale(' + ((from.w + to.w) / 2 + 12).toFixed(1) + ',' + (from.h * 0.85).toFixed(1) + ')', offset: 0.5 },
      { transform: tf(to), offset: 1 }
    ], { duration: opts.duration || 400, easing: EASE_FLIGHT });
  }

  /* 3D tilt：跟鼠标的焦点效果（保留第五版实现）。 */
  function baseTransform(card) {
    var cs = getComputedStyle(card);
    var ox = cs.getPropertyValue('--ox').trim() || '0px';
    var oy = cs.getPropertyValue('--oy').trim() || '0px';
    var rot = cs.getPropertyValue('--rot').trim() || '0deg';
    return 'translate(' + ox + ',' + oy + ') rotate(' + rot + ')';
  }

  function bindTilt(root) {
    if (!window.matchMedia || !window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;
    if (prefersReduced()) return;
    var els = Array.prototype.slice.call((root || document).querySelectorAll('[data-tilt]'));
    els.forEach(function (card) {
      if (card.dataset.tiltBound) return;
      card.dataset.tiltBound = '1';
      var base = baseTransform(card);
      var frame = null, pending = null;
      var MAX = 14;
      card.addEventListener('pointermove', function (e) {
        var r = card.getBoundingClientRect();
        pending = { px: (e.clientX - r.left) / r.width, py: (e.clientY - r.top) / r.height };
        if (frame) return;
        frame = requestAnimationFrame(function () {
          frame = null;
          if (!pending) return;
          var px = clamp(pending.px, 0, 1), py = clamp(pending.py, 0, 1);
          var ry = (px - 0.5) * 2 * MAX;
          var rx = (0.5 - py) * 2 * MAX;
          card.style.transition = 'box-shadow var(--dur-ui) var(--ease), filter var(--dur-ui) var(--ease)';
          card.style.transform = 'perspective(900px) rotateX(' + rx.toFixed(2) + 'deg) rotateY(' + ry.toFixed(2) + 'deg) ' + base + ' scale(1.055)';
          card.style.setProperty('--mx', (px * 100).toFixed(1) + '%');
          card.style.setProperty('--my', (py * 100).toFixed(1) + '%');
        });
      });
      card.addEventListener('pointerleave', function () {
        pending = null;
        card.style.transition = 'transform 480ms var(--ease), box-shadow var(--dur-ui) var(--ease), filter var(--dur-ui) var(--ease)';
        card.style.transform = base;
        window.setTimeout(function () {
          if (card.matches(':hover')) return;
          card.style.transition = '';
        }, 500);
      });
    });
  }

  function initMotion() {
    document.documentElement.classList.add('js');
    var groups = document.querySelectorAll('.view.is-active .enter');
    Array.prototype.forEach.call(groups, function (g) { enter(g); });
    observeReveal(document);
    bindTilt(document);
  }

  window.XJ = {
    VIEW_W: VIEW_W,
    VIEW_H: VIEW_H,
    loadJSON: loadJSON,
    svgEl: svgEl,
    fixedProjector: fixedProjector,
    fittedProjector: fittedProjector,
    boundsOfRings: boundsOfRings,
    ringPath: ringPath,
    drawProvinces: drawProvinces,
    drawSeaIslands: drawSeaIslands,
    query: query,
    fmtDate: fmtDate,
    fmtTime: fmtTime,
    categoryLabel: categoryLabel,
    escapeHtml: escapeHtml,
    clamp: clamp,
    lerp: lerp,
    stagger: stagger,
    enter: enter,
    replay: replay,
    observeReveal: observeReveal,
    prefersReduced: prefersReduced,
    rectOf: rectOf,
    transition: transition,
    fadeOnly: fadeOnly,
    flight: flight,
    flipList: flipList,
    currentTransform: currentTransform,
    matOf: matOf,
    animateCamera: animateCamera,
    moveCapsule: moveCapsule,
    bindTilt: bindTilt,
    initMotion: initMotion
  };
})();
