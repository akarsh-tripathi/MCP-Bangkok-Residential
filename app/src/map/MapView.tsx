import { useEffect, useRef, useState } from 'react';
import maplibregl, { type GeoJSONSource, type Map as MLMap } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { TerraDraw, TerraDrawPolygonMode, TerraDrawSelectMode } from 'terra-draw';
import { TerraDrawMapLibreGLAdapter } from 'terra-draw-maplibre-gl-adapter';
import { ThreeLayer } from './threeLayer';
import { envelopeMesh, type Analysis } from '../core/engine';
import { type LngLat, type MultiPoly, type Projection, type Ring, makeProjection, len, sub, pointInRing, cleanRing, ringToMp, union, intersect, mpArea } from '../core/geo';
import { useStore, siteWarningText } from '../store';
import { detectRoad } from './roads';

const STYLE = 'https://tiles.openfreemap.org/styles/liberty';

const emptyFC = { type: 'FeatureCollection' as const, features: [] as GeoJSON.Feature[] };

function mpToGeo(mp: MultiPoly, proj: Projection): GeoJSON.Feature[] {
  return mp.map((p) => ({
    type: 'Feature',
    properties: {},
    geometry: {
      type: 'Polygon',
      coordinates: [p.outer, ...p.holes].map((r) => {
        const c = r.map((q) => proj.inv(q));
        return [...c, c[0]];
      }),
    },
  }));
}

export function MapView({ analysis }: { analysis: Analysis }) {
  const el = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MLMap | null>(null);
  const drawRef = useRef<TerraDraw | null>(null);
  const threeRef = useRef<ThreeLayer | null>(null);
  const readyRef = useRef(false);
  const [ready, setReady] = useState(false);
  const ring = useStore((s) => s.ring);
  const roadEdge = useStore((s) => s.roadEdge);
  const design = useStore((s) => s.design);
  const showEnvelope = useStore((s) => s.showEnvelope);
  const drawing = useStore((s) => s.drawing);

  // ---- init once
  useEffect(() => {
    const s0 = useStore.getState();
    const c = s0.ring.reduce((a, p) => [a[0] + p[0] / s0.ring.length, a[1] + p[1] / s0.ring.length], [0, 0]);
    const map = new maplibregl.Map({
      container: el.current!,
      style: STYLE,
      center: c as LngLat,
      zoom: 17.6,
      pitch: 58,
      bearing: -28,
      maxPitch: 80,
      canvasContextAttributes: { antialias: true },
    });
    mapRef.current = map;
    map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'top-left');
    map.addControl(new maplibregl.ScaleControl({ unit: 'metric' }), 'bottom-left');

    map.on('load', () => {
      if (map.getLayer('building-3d')) {
        map.setPaintProperty('building-3d', 'fill-extrusion-color', '#d9d5cf');
        map.setPaintProperty('building-3d', 'fill-extrusion-opacity', 0.92);
      }
      map.addSource('edges', { type: 'geojson', data: emptyFC });
      map.addSource('buildable', { type: 'geojson', data: emptyFC });
      map.addLayer({ id: 'buildable-fill', type: 'fill', source: 'buildable', paint: { 'fill-color': '#2f7de1', 'fill-opacity': 0.08 } });
      map.addLayer({ id: 'buildable-line', type: 'line', source: 'buildable', paint: { 'line-color': '#2f7de1', 'line-width': 1.5, 'line-dasharray': [2, 1.5] } });
      map.addLayer({ id: 'edges-hit', type: 'line', source: 'edges', paint: { 'line-color': '#000', 'line-opacity': 0, 'line-width': 18 } });
      map.addLayer({
        id: 'edges-line', type: 'line', source: 'edges',
        paint: {
          'line-color': ['case', ['get', 'road'], '#e8590c', '#1c1c1c'],
          'line-width': ['case', ['get', 'road'], 6, 2.5],
        },
      });
      map.addLayer({
        id: 'edges-label', type: 'symbol', source: 'edges',
        layout: {
          'symbol-placement': 'line-center',
          'text-field': ['get', 'label'],
          'text-font': ['Noto Sans Bold'],
          'text-size': 12,
          'text-offset': [0, -1.1],
          'text-allow-overlap': true,
        },
        paint: { 'text-color': ['case', ['get', 'road'], '#b8430a', '#222'], 'text-halo-color': '#fff', 'text-halo-width': 2 },
      });
      // ---- edge interactions: click = mark as road side, drag = push the edge in/out
      let edgeDrag: { i: number; start: maplibregl.Point; ring: LngLat[]; moved: boolean } | null = null;
      let suppressClick = false;
      const nearVertex = (pt: maplibregl.Point, i: number) => {
        const r = useStore.getState().ring;
        return [r[i], r[(i + 1) % r.length]].some((v) => map.project(v).dist(pt) < 16);
      };
      map.on('mousedown', 'edges-hit', (e) => {
        if (useStore.getState().drawing || e.originalEvent.button !== 0) return;
        const i = e.features?.[0]?.properties?.i;
        if (typeof i !== 'number' || nearVertex(e.point, i)) return; // corners belong to Terra Draw
        e.preventDefault(); // stop map panning
        edgeDrag = { i, start: e.point, ring: useStore.getState().ring, moved: false };
      });
      let edgeRaf = 0;
      const tip = document.createElement('div');
      tip.className = 'map-tip';
      map.getContainer().appendChild(tip);
      const showTip = (pt: maplibregl.Point | null, html = '') => {
        if (!pt || !html) { tip.style.display = 'none'; return; }
        tip.innerHTML = html;
        tip.style.display = 'block';
        const W = map.getContainer().clientWidth;
        const x = pt.x + 16 + tip.offsetWidth > W ? pt.x - 12 - tip.offsetWidth : pt.x + 16;
        tip.style.transform = `translate(${x}px, ${pt.y + 18}px)`;
      };
      const setCursor = (c: string) => { map.getCanvas().style.cursor = c; };
      map.getCanvas().addEventListener('mouseleave', () => showTip(null));
      map.on('mousemove', (e) => {
        if (!edgeDrag) {
          const st = useStore.getState();
          if (st.drawing) {
            setCursor('crosshair');
            showTip(e.point, '<b>Drawing the plot</b>Click to place each corner.<br>Click the first corner to close it.');
            return;
          }
          if (e.originalEvent.buttons & 1) { setCursor('grabbing'); showTip(null); return; } // corner drag / pan in progress
          const r = st.ring, n = r.length;
          const pts = r.map((v) => map.project(v));
          const corner = pts.findIndex((p) => p.dist(e.point) < 14);
          if (corner >= 0) {
            setCursor('pointer');
            showTip(e.point, `<b>Corner ${corner + 1}</b>Drag to move it.<br>Right-click to delete it.`);
            return;
          }
          const mid = pts.findIndex((p, i) => p.add(pts[(i + 1) % n]).div(2).dist(e.point) < 10);
          if (mid >= 0) {
            setCursor('pointer');
            showTip(e.point, `<b>Add a corner</b>Click or drag the orange dot to split edge ${mid + 1}.`);
            return;
          }
          const f = map.queryRenderedFeatures(e.point, { layers: ['edges-hit'] })[0];
          const i = f?.properties?.i;
          if (typeof i === 'number') {
            setCursor('pointer');
            const road = i === st.roadEdge;
            showTip(e.point, `<b>Edge ${i + 1}${road ? ' · road side' : ''}</b>Drag to push it in or out.<br>${road ? 'This edge faces the road.' : 'Click to make it the road side.'}`);
            return;
          }
          setCursor('');
          showTip(null);
          return;
        }
        setCursor('grabbing');
        showTip(null);
        if (e.point.dist(edgeDrag.start) > 3) edgeDrag.moved = true;
        if (!edgeDrag.moved) return;
        const next = pushEdge(edgeDrag.ring, edgeDrag.i, map.unproject(edgeDrag.start), e.lngLat);
        if (!next) return;
        cancelAnimationFrame(edgeRaf);
        edgeRaf = requestAnimationFrame(() => {
          useStore.getState().setRing(next);
          const d = drawRef.current;
          const f = d?.getSnapshot().find((x) => x.geometry.type === 'Polygon');
          try {
            if (d && f) d.updateFeatureGeometry(f.id!, { type: 'Polygon', coordinates: [[...next, next[0]]] });
          } catch (err) { console.warn('edge drag rejected by Terra Draw', err); }
        });
      });
      const endDrag = () => {
        if (edgeDrag?.moved) suppressClick = true;
        edgeDrag = null;
      };
      map.on('mouseup', endDrag);
      map.getCanvas().addEventListener('mouseleave', endDrag);
      map.on('click', 'edges-hit', (e) => {
        if (suppressClick) { suppressClick = false; return; }
        if (useStore.getState().drawing) return;
        const i = e.features?.[0]?.properties?.i;
        if (typeof i === 'number' && !nearVertex(e.point, i)) useStore.getState().setRoadEdge(i);
      });
      map.getCanvas().addEventListener('contextmenu', (ev) => ev.preventDefault());

      const three = new ThreeLayer();
      threeRef.current = three;
      map.addLayer(three);

      // ---- Terra Draw
      const draw = new TerraDraw({
        adapter: new TerraDrawMapLibreGLAdapter({ map }),
        modes: [
          new TerraDrawPolygonMode({
            cursors: { start: 'crosshair', close: 'pointer' },
            styles: { fillColor: '#e8590c', fillOpacity: 0.12, outlineColor: '#e8590c', outlineWidth: 2, closingPointColor: '#e8590c' },
          }),
          new TerraDrawSelectMode({
            pointerDistance: 18,
            cursors: { pointerOver: 'pointer', dragStart: 'grabbing', dragEnd: 'pointer', insertMidpoint: 'pointer' },
            flags: {
              polygon: { feature: { draggable: false, coordinates: { midpoints: true, draggable: true, deletable: true } } },
            },
            styles: {
              selectedPolygonColor: '#e8590c', selectedPolygonFillOpacity: 0.06, selectedPolygonOutlineColor: '#1c1c1c', selectedPolygonOutlineWidth: 0,
              selectionPointColor: '#ffffff', selectionPointOutlineColor: '#1c1c1c', selectionPointWidth: 7, selectionPointOutlineWidth: 2.5,
              midPointColor: '#e8590c', midPointOutlineColor: '#ffffff', midPointWidth: 4.5, midPointOutlineWidth: 1.5,
            },
          }),
        ],
      });
      draw.start();
      drawRef.current = draw;
      loadPlot(draw, useStore.getState().ring);

      let raf = 0;
      const sync = () => {
        cancelAnimationFrame(raf);
        raf = requestAnimationFrame(() => {
          const f = draw.getSnapshot().find((x) => x.geometry.type === 'Polygon');
          if (!f) return;
          const coords = (f.geometry as GeoJSON.Polygon).coordinates[0] as LngLat[];
          useStore.getState().setRing(coords.slice(0, -1));
        });
      };
      draw.on('change', (_ids, type) => {
        if (type === 'update' && draw.getMode() === 'select') sync();
      });
      draw.on('finish', (id, ctx) => {
        if (ctx.mode === 'polygon') {
          // keep only the new polygon
          const others = draw.getSnapshot().filter((f) => f.id !== id).map((f) => f.id!);
          if (others.length) draw.removeFeatures(others);
          useStore.getState().resetAuto();
          useStore.getState().setDrawing(false);
          draw.setMode('select');
          draw.selectFeature(id);
          sync();
        } else sync();
      });
      draw.on('deselect', () => {
        // keep the plot always editable — but never while the user is drawing a new one
        setTimeout(() => {
          if (useStore.getState().drawing || draw.getMode() !== 'select') return;
          const f = draw.getSnapshot().find((x) => x.geometry.type === 'Polygon');
          if (f && !f.properties.selected) { try { draw.selectFeature(f.id!); } catch { /* noop */ } }
        }, 0);
      });
      readyRef.current = true;
      setReady(true);
      if (import.meta.env.DEV) Object.assign(window, { __map: map, __draw: draw, __three: three });
      map.once('idle', () => runDetect());
    });

    const runDetect = () => {
      const st = useStore.getState();
      if (!readyRef.current || st.roadManual) return;
      const res = detectRoad(map, st.ring);
      st.setDetected(res?.info ?? null, res?.edge ?? null);
    };
    let t: ReturnType<typeof setTimeout>;
    const unsub = useStore.subscribe((s, prev) => {
      if (s.ring !== prev.ring || (s.roadManual === false && prev.roadManual === true)) {
        clearTimeout(t);
        t = setTimeout(runDetect, 250);
      }
    });
    map.on('moveend', () => { if (!useStore.getState().detected) runDetect(); });
    // tiles arrive asynchronously: re-hide replaced buildings once the map settles
    let lastKey = '';
    map.on('idle', () => {
      if (!readyRef.current) return;
      const r = useStore.getState().ring;
      const key = JSON.stringify(r) + map.getZoom().toFixed(0) + map.getCenter().toString();
      if (key !== lastKey) { lastKey = key; hideBuildingsInPlot(map, r); }
    });
    return () => { unsub(); map.remove(); };
  }, []);

  // ---- draw mode toggle
  useEffect(() => {
    const draw = drawRef.current;
    if (!draw || !ready) return;
    if (drawing) {
      draw.clear();
      draw.setMode('polygon');
    } else if (draw.getMode() === 'polygon') {
      draw.setMode('select');
      loadPlot(draw, useStore.getState().ring);
    }
  }, [drawing, ready]);

  // ---- push analysis to the map
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !readyRef.current || !map.getSource('edges')) return;
    const edgesSrc = map.getSource('edges') as GeoJSONSource;
    const bSrc = map.getSource('buildable') as GeoJSONSource;
    const n = ring.length;
    const proj = makeProjection(ring[0]);
    edgesSrc.setData({
      type: 'FeatureCollection',
      features: ring.map((p, i) => {
        const q = ring[(i + 1) % n];
        const l = len(sub(proj.fwd(q), proj.fwd(p)));
        return {
          type: 'Feature',
          properties: { i, road: i === roadEdge, label: `${i === roadEdge ? 'ROAD · ' : ''}${i + 1} · ${l.toFixed(1)} m` },
          geometry: { type: 'LineString', coordinates: [p, q] },
        };
      }),
    });
    const three = threeRef.current;
    if (!analysis.ok) {
      bSrc.setData(emptyFC);
      three?.setDesign(null);
      three?.setEnvelope(null);
      hideBuildingsInPlot(map, ring);
      return;
    }
    const d = analysis.designs[Math.min(design, analysis.designs.length - 1)];
    bSrc.setData({ type: 'FeatureCollection', features: mpToGeo(d.envelope.footprint, analysis.site.proj) });
    if (three) {
      three.setOrigin(analysis.site.proj.origin);
      three.setDesign(d);
      three.setEnvelope(showEnvelope ? envelopeMesh(analysis.site, d.envelope.footprint, isFinite(d.envelope.Hcap) ? d.envelope.Hcap : Math.max(d.height + 6, 30)) : null);
    }
    hideBuildingsInPlot(map, ring);
  }, [ready, analysis, ring, roadEdge, design, showEnvelope]);

  return (
    <div className="map">
      <div ref={el} className="map-canvas" />
      <SiteWarning />
    </div>
  );
}

/** Banner over the map when the drawn plot sits on existing buildings. */
function SiteWarning() {
  const b = useStore((s) => s.siteBuildings);
  const drawing = useStore((s) => s.drawing);
  const key = JSON.stringify(b);
  const [closed, setClosed] = useState('');
  if (!b || drawing || (!b.cut && !b.inside) || closed === key) return null;
  return (
    <div className={`site-warning${b.cut ? ' strong' : ''}`} role="alert">
      <span className="icon">⚠</span>
      <div>{siteWarningText(b).map((t, i) => <p key={i}>{t}</p>)}</div>
      <button aria-label="Dismiss warning" onClick={() => setClosed(key)}>×</button>
    </div>
  );
}

/**
 * Move edge i parallel to itself by the cursor's offset along the edge normal.
 * Its two corners slide along the neighbouring boundary lines, so those keep their direction.
 */
function pushEdge(ring: LngLat[], i: number, from: maplibregl.LngLat, to: maplibregl.LngLat): LngLat[] | null {
  const n = ring.length;
  const proj = makeProjection(ring[0]);
  const P = ring.map(proj.fwd);
  const a = P[i], b = P[(i + 1) % n];
  const t = sub(b, a);
  const L = len(t);
  if (L < 0.1) return null;
  const nrm = { x: -t.y / L, y: t.x / L };
  const d0 = proj.fwd([from.lng, from.lat]), d1 = proj.fwd([to.lng, to.lat]);
  const off = (d1.x - d0.x) * nrm.x + (d1.y - d0.y) * nrm.y;
  const a2 = { x: a.x + nrm.x * off, y: a.y + nrm.y * off };
  const b2 = { x: b.x + nrm.x * off, y: b.y + nrm.y * off };
  // intersect the moved edge line with the neighbouring edge lines
  const meet = (p: typeof a, dir: typeof a, q: typeof a, qd: typeof a) => {
    const den = dir.x * qd.y - dir.y * qd.x;
    if (Math.abs(den) < 1e-6 * len(dir) * len(qd)) return null;
    const s2 = ((q.x - p.x) * qd.y - (q.y - p.y) * qd.x) / den;
    return { x: p.x + dir.x * s2, y: p.y + dir.y * s2 };
  };
  const prev = P[(i - 1 + n) % n], next = P[(i + 2) % n];
  const na = meet(a2, t, prev, sub(a, prev)) ?? a2;
  const nb = meet(b2, t, next, sub(next, b)) ?? b2;
  // refuse moves that collapse a neighbouring edge or blow the plot up
  if (len(sub(na, a)) > 200 || len(sub(nb, b)) > 200) return null;
  const out = P.slice();
  out[i] = na;
  out[(i + 1) % n] = nb;
  // Terra Draw accepts at most 9 decimal places (~0.1 mm)
  const r9 = (x: number) => Math.round(x * 1e9) / 1e9;
  return out.map(proj.inv).map(([x, y]) => [r9(x), r9(y)] as LngLat);
}

function loadPlot(draw: TerraDraw, ring: LngLat[]) {
  draw.clear();
  const res = draw.addFeatures([
    { type: 'Feature', properties: { mode: 'polygon' }, geometry: { type: 'Polygon', coordinates: [[...ring, ring[0]]] } },
  ]);
  const ok = res.find((r) => r.valid);
  draw.setMode('select');
  if (ok) draw.selectFeature(ok.id!);
}

/**
 * Hide context buildings whose footprint centre falls inside the plot (they are being replaced),
 * and report what the plot sits on: buildings wholly inside, and buildings the boundary cuts through.
 */
function hideBuildingsInPlot(map: MLMap, ring: LngLat[]) {
  if (!map.getLayer('building-3d')) return;
  const proj = makeProjection(ring[0]);
  const local = ring.map(proj.fwd);
  const plot = ringToMp(cleanRing(local));
  // a building can come back as several tile-clipped pieces: group by id
  const pieces = new globalThis.Map<string | number, Ring[]>();
  for (const f of map.querySourceFeatures('openmaptiles', { sourceLayer: 'building' })) {
    if (f.id === undefined) continue;
    const g = f.geometry;
    const polys = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
    for (const p of polys) {
      const r = p[0].slice(0, -1).map((c) => proj.fwd(c as LngLat));
      if (r.length < 3) continue;
      if (!pieces.has(f.id)) pieces.set(f.id, []);
      pieces.get(f.id)!.push(r);
    }
  }
  const ids = new Set<string | number>();
  const stats = { inside: 0, insideArea: 0, cut: 0, cutArea: 0 };
  for (const [id, rings] of pieces) {
    const bld = union(rings.map((r) => ({ outer: cleanRing(r), holes: [] })));
    const a = mpArea(bld);
    if (a < 4) continue;
    const ov = mpArea(intersect(bld, plot));
    const frac = ov / a;
    const c = rings[0].reduce((s, p) => ({ x: s.x + p.x / rings[0].length, y: s.y + p.y / rings[0].length }), { x: 0, y: 0 });
    if (pointInRing(c, local)) ids.add(id);
    // OSM footprints are ±1 m, so ignore slivers along a shared wall
    if (frac >= 0.85) { stats.inside++; stats.insideArea += a; }
    else if (frac >= 0.1 && ov >= 8) { stats.cut++; stats.cutArea += ov; }
  }
  const base = ['!', ['has', 'hide_3d']];
  const filter = ids.size ? ['all', base, ['!', ['in', ['id'], ['literal', [...ids]]]]] : base;
  map.setFilter('building-3d', filter as maplibregl.FilterSpecification);
  stats.insideArea = Math.round(stats.insideArea);
  stats.cutArea = Math.round(stats.cutArea);
  useStore.getState().setSiteBuildings(pieces.size ? stats : null);
}
