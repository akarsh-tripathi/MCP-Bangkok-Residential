// One MapLibre custom layer that draws the envelope and the selected massing with three.js.
// Geometry is built in local metres (x east, y north, z up) around an origin and placed with one matrix.
import * as THREE from 'three';
import maplibregl, { type CustomLayerInterface, type Map as MLMap } from 'maplibre-gl';
import type { Design, Mesh } from '../core/engine';
import type { LngLat, MultiPoly } from '../core/geo';

const USE_COLOR: Record<string, number> = {
  residential: 0xf4efe6,
  parking: 0xa7adb5,
  lobby: 0xd9c9a3,
  house: 0xf1dfc0,
};

export class ThreeLayer implements CustomLayerInterface {
  id = 'three-massing';
  type = 'custom' as const;
  renderingMode = '3d' as const;
  private map!: MLMap;
  private renderer!: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.Camera();
  private model = new THREE.Matrix4();
  private envGroup = new THREE.Group();
  private massGroup = new THREE.Group();
  private mats: Record<string, THREE.Material> = {};
  private settle = 0; // extra frames to draw after a geometry change (first frame can drop while shaders compile)

  onAdd(map: MLMap, gl: WebGLRenderingContext | WebGL2RenderingContext) {
    this.map = map;
    this.renderer = new THREE.WebGLRenderer({ canvas: map.getCanvas(), context: gl as WebGL2RenderingContext, antialias: true });
    this.renderer.autoClear = false;
    this.scene.add(new THREE.AmbientLight(0xffffff, 1.6));
    const sun = new THREE.DirectionalLight(0xffffff, 1.6);
    sun.position.set(-0.5, -0.8, 1.2);
    this.scene.add(sun);
    const fill = new THREE.DirectionalLight(0xffffff, 0.5);
    fill.position.set(0.7, 0.4, 0.6);
    this.scene.add(fill);
    this.envGroup.renderOrder = 2;
    this.scene.add(this.massGroup, this.envGroup);
    for (const [k, c] of Object.entries(USE_COLOR)) {
      this.mats[k] = new THREE.MeshLambertMaterial({ color: c, side: THREE.DoubleSide });
    }
    this.mats.env = new THREE.MeshBasicMaterial({ color: 0x2f7de1, transparent: true, opacity: 0.13, side: THREE.DoubleSide, depthWrite: false });
    this.mats.envLine = new THREE.LineBasicMaterial({ color: 0x1f5fb8, transparent: true, opacity: 0.85 });
    this.mats.edge = new THREE.LineBasicMaterial({ color: 0x5b5246, transparent: true, opacity: 0.55 });
  }

  setOrigin(origin: LngLat) {
    const mc = maplibregl.MercatorCoordinate.fromLngLat(origin, 0);
    const s = mc.meterInMercatorCoordinateUnits();
    this.model = new THREE.Matrix4().makeTranslation(mc.x, mc.y, mc.z).scale(new THREE.Vector3(s, -s, s));
  }

  private clear(g: THREE.Group) {
    for (const c of [...g.children]) {
      g.remove(c);
      (c as THREE.Mesh).geometry?.dispose();
    }
  }

  setEnvelope(mesh: Mesh | null) {
    this.clear(this.envGroup);
    if (mesh && mesh.tris.length) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(mesh.tris, 3));
      const m = new THREE.Mesh(g, this.mats.env);
      m.renderOrder = 2;
      this.envGroup.add(m);
      const lg = new THREE.BufferGeometry();
      lg.setAttribute('position', new THREE.Float32BufferAttribute(mesh.lines, 3));
      this.envGroup.add(new THREE.LineSegments(lg, this.mats.envLine));
    }
    this.settle = 4;
    this.map?.triggerRepaint();
  }

  setDesign(d: Design | null) {
    this.clear(this.massGroup);
    if (d) {
      for (const f of d.floors) {
        const h = Math.max(0.3, f.z1 - f.z0 - 0.3);
        for (const shape of shapes(f.poly)) {
          const geo = new THREE.ExtrudeGeometry(shape, { depth: h, bevelEnabled: false, curveSegments: 1 });
          geo.translate(0, 0, f.z0);
          const mesh = new THREE.Mesh(geo, this.mats[f.use] ?? this.mats.residential);
          this.massGroup.add(mesh);
          const eg = new THREE.EdgesGeometry(geo, 25);
          this.massGroup.add(new THREE.LineSegments(eg, this.mats.edge));
        }
      }
    }
    this.settle = 4;
    this.map?.triggerRepaint();
  }

  render(_gl: WebGLRenderingContext | WebGL2RenderingContext, args: { defaultProjectionData: { mainMatrix: ArrayLike<number> } }) {
    const m = new THREE.Matrix4().fromArray(args.defaultProjectionData.mainMatrix as number[]);
    this.camera.projectionMatrix = m.multiply(this.model);
    this.renderer.resetState();
    this.renderer.render(this.scene, this.camera);
    if (this.settle > 0) { this.settle--; this.map.triggerRepaint(); }
  }
}

function shapes(mp: MultiPoly): THREE.Shape[] {
  return mp.map((p) => {
    const s = new THREE.Shape(p.outer.map((q) => new THREE.Vector2(q.x, q.y)));
    s.holes = p.holes.map((h) => new THREE.Path(h.map((q) => new THREE.Vector2(q.x, q.y))));
    return s;
  });
}
