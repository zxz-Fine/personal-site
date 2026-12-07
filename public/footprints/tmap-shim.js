/* TMap 兼容层：用自绘 SVG 替代腾讯地图 GL，无需 Key、无外部瓦片。
   只实现 app.js 用到的 API：LatLng / LatLngBounds / MarkerStyle / PolylineStyle
   / Map / MultiMarker / MultiPolyline，以及 on('click')、fitBounds、panTo、easeTo、resize。 */
(function () {
  var NS = 'http://www.w3.org/2000/svg';

  function LatLng(lat, lng) { this.lat = Number(lat); this.lng = Number(lng); }
  function LatLngBounds() { this.points = []; }
  LatLngBounds.prototype.extend = function (p) { this.points.push(p); return this; };

  function MarkerStyle(o) { Object.assign(this, o); }
  function PolylineStyle(o) { Object.assign(this, o); }

  function svgEl(name, attrs) {
    var node = document.createElementNS(NS, name);
    Object.keys(attrs || {}).forEach(function (k) { node.setAttribute(k, attrs[k]); });
    return node;
  }

  function Map(el, opts) {
    this.el = el;
    this.center = opts.center || new LatLng(0, 0);
    this.zoom = opts.zoom || 13;
    this._layers = [];
    this._boundary = null;
    el.style.position = 'relative';
    this.svg = svgEl('svg', { class: 'xj-city-svg', width: '100%', height: '100%', preserveAspectRatio: 'xMidYMid slice' });
    el.appendChild(this.svg);
    this._loadBoundary(el.dataset.city);
  }
  Map.prototype._loadBoundary = function (city) {
    if (!city) return;
    var self = this;
    fetch('data/boundaries/' + encodeURIComponent(city) + '.json')
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) {
        if (!j) return;
        var rings = [];
        (j.features || []).forEach(function (f) {
          var geom = f.geometry || {};
          (geom.coordinates || []).forEach(function (poly) {
            poly.forEach(function (ring) { rings.push(ring); });
          });
        });
        self._boundary = { coordinates: rings };
        self.redraw();
      })
      .catch(function () {});
  };
  Map.prototype._points = function () {
    var pts = [];
    this._layers.forEach(function (layer) {
      layer.geometries.forEach(function (g) {
        if (g.position) pts.push([g.position.lng, g.position.lat]);
        if (g.paths) g.paths.forEach(function (p) { pts.push([p.lng, p.lat]); });
      });
    });
    if (!pts.length) pts.push([this.center.lng, this.center.lat]);
    return pts;
  };
  Map.prototype._projection = function () {
    var pts = this._points().filter(function (p) { return Number.isFinite(p[0]) && Number.isFinite(p[1]); });
    var lngs = pts.map(function (p) { return p[0]; });
    var lats = pts.map(function (p) { return p[1]; });
    var minLng = Math.min.apply(null, lngs), maxLng = Math.max.apply(null, lngs);
    var minLat = Math.min.apply(null, lats), maxLat = Math.max.apply(null, lats);
    var spanLng = Math.max(maxLng - minLng, 0.002);
    var spanLat = Math.max(maxLat - minLat, 0.002);
    var padLng = spanLng * 0.2, padLat = spanLat * 0.2;
    var w = this.el.clientWidth || 800, h = this.el.clientHeight || 600;
    return {
      x: function (lng) { return (lng - minLng + padLng) / (spanLng + padLng * 2) * w; },
      y: function (lat) { return (maxLat + padLat - lat) / (spanLat + padLat * 2) * h; },
    };
  };
  Map.prototype.redraw = function () {
    var self = this;
    while (this.svg.firstChild) this.svg.removeChild(this.svg.firstChild);
    var p = this._projection();
    if (this._boundary && this._boundary.coordinates) {
      var g = svgEl('g', { fill: 'rgba(192,183,163,.22)', stroke: 'rgba(82,74,60,.45)', 'stroke-width': 1 });
      this._boundary.coordinates.forEach(function (ring) {
        var d = ring.map(function (pt) { return p.x(pt[0]) + ',' + p.y(pt[1]); }).join(' ');
        g.appendChild(svgEl('polygon', { points: d }));
      });
      this.svg.appendChild(g);
    }
    this._layers.forEach(function (layer) { layer.render(p, self.svg); });
  };
  Map.prototype.fitBounds = function (b) {
    if (b.points.length) {
      var lat = b.points.reduce(function (s, p) { return s + p.lat; }, 0) / b.points.length;
      var lng = b.points.reduce(function (s, p) { return s + p.lng; }, 0) / b.points.length;
      this.center = new LatLng(lat, lng);
    }
    this.redraw();
  };
  Map.prototype.panTo = function (ll) { this.center = ll; this.redraw(); };
  Map.prototype.easeTo = function (o) { if (o.center) this.center = o.center; if (o.zoom) this.zoom = o.zoom; this.redraw(); };
  Map.prototype.getZoom = function () { return this.zoom; };
  Map.prototype.resize = function () { this.redraw(); };
  Map.prototype._register = function (layer) { this._layers.push(layer); layer.map = this; };

  function MultiMarker(opts) {
    this.map = opts.map;
    this.styles = opts.styles || {};
    this.geometries = opts.geometries || [];
    this.handlers = {};
    this.group = svgEl('g', {});
    if (this.map) this.map._register(this);
  }
  MultiMarker.prototype.setGeometries = function (list) {
    this.geometries = list || [];
    if (this.map) this.map.redraw();
  };
  MultiMarker.prototype.updateGeometries = function (list) {
    var self = this;
    (list || []).forEach(function (g) {
      var i = self.geometries.findIndex(function (x) { return x.id === g.id; });
      if (i >= 0) self.geometries[i] = Object.assign({}, self.geometries[i], g);
      else self.geometries.push(g);
    });
    if (this.map) this.map.redraw();
  };
  MultiMarker.prototype.on = function (name, fn) { this.handlers[name] = fn; return this; };
  MultiMarker.prototype.render = function (p, root) {
    var self = this;
    var g = svgEl('g', {});
    this.geometries.forEach(function (item) {
      if (!item.position) return;
      var style = self.styles[item.styleId] || {};
      var w = style.width || 22, h = style.height || 28;
      var img = svgEl('image', {
        x: p.x(item.position.lng) - w / 2,
        y: p.y(item.position.lat) - h,
        width: w, height: h,
        href: style.src || '',
        style: 'cursor:pointer'
      });
      img.addEventListener('click', function () {
        if (self.handlers.click) self.handlers.click({ geometry: item });
      });
      g.appendChild(img);
    });
    root.appendChild(g);
  };

  function MultiPolyline(opts) {
    this.map = opts.map;
    this.styles = opts.styles || {};
    this.geometries = opts.geometries || [];
    if (this.map) this.map._register(this);
  }
  MultiPolyline.prototype.setGeometries = function (list) {
    this.geometries = list || [];
    if (this.map) this.map.redraw();
  };
  MultiPolyline.prototype.render = function (p, root) {
    var self = this;
    var g = svgEl('g', { fill: 'none' });
    this.geometries.forEach(function (item) {
      var style = self.styles[item.styleId] || {};
      var d = (item.paths || []).map(function (pt, i) {
        return (i ? 'L' : 'M') + p.x(pt.lng) + ' ' + p.y(pt.lat);
      }).join(' ');
      if (!d) return;
      g.appendChild(svgEl('path', {
        d: d,
        stroke: style.color || '#a64835',
        'stroke-width': style.width || 4,
        'stroke-linecap': style.lineCap || 'round',
        'stroke-linejoin': 'round',
        opacity: 0.9
      }));
    });
    root.appendChild(g);
  };

  window.TMap = {
    LatLng: LatLng,
    LatLngBounds: LatLngBounds,
    MarkerStyle: MarkerStyle,
    PolylineStyle: PolylineStyle,
    Map: Map,
    MultiMarker: MultiMarker,
    MultiPolyline: MultiPolyline,
  };
})();
