// Trees and sports pitches.

import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

// ---- trees -------------------------------------------------------------------
// Cartoon low-poly trees: a few chunky faceted blobs per crown, each facet one
// flat shade (lighter on top, darker underneath). Three leafy shapes plus an
// evergreen; each shape is one instanced mesh, so thousands of trees stay a
// handful of draw calls.

const LEAFY = ["#5fae3a", "#4f9f32", "#6dbb45", "#56a436", "#79c04f", "#4a9430"];
const EVERGREEN = ["#2f7d3a", "#2a7034", "#358a42"];

function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// One flat shade per triangle, from how high and how upward-facing it is.
function shadeFacets(geometry, r) {
  const g = geometry.index ? geometry.toNonIndexed() : geometry;
  g.computeVertexNormals();
  const pos = g.attributes.position, nrm = g.attributes.normal;
  const colors = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i += 3) {
    const y = (pos.getY(i) + pos.getY(i + 1) + pos.getY(i + 2)) / 3;
    const v = 0.72 + 0.18 * (y + 1) / 2 + 0.12 * nrm.getY(i) + (r() - 0.5) * 0.08;
    for (let k = 0; k < 3; k++) colors.set([v, v, v], (i + k) * 3);
  }
  g.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  return g;
}

// A leafy crown about 1 unit in radius: one big blob and two or three smaller
// ones, all coarse icosahedra (20 faces each).
function leafyCrown(seed) {
  const r = seeded(seed);
  const blobs = [new THREE.IcosahedronGeometry(0.78, 0)];
  const extra = 2 + Math.floor(r() * 2);
  for (let k = 0; k < extra; k++) {
    const a = (k / extra) * Math.PI * 2 + r();
    const ball = new THREE.IcosahedronGeometry(0.5 + r() * 0.12, 0);
    ball.rotateY(r() * Math.PI);
    ball.translate(Math.cos(a) * 0.45, -0.15 + r() * 0.45, Math.sin(a) * 0.45);
    blobs.push(ball);
  }
  return shadeFacets(mergeGeometries(blobs.map((g) => g.toNonIndexed())), r);
}

// An evergreen: three stacked six-sided cones spanning y = -1 to 1.
function evergreenCrown(seed) {
  const r = seeded(seed);
  const tiers = [[0.95, 0.9, -0.55], [0.72, 0.8, 0.05], [0.45, 0.75, 0.6]].map(([radius, h, y]) => {
    const cone = new THREE.ConeGeometry(radius, h, 6, 1);
    cone.rotateY(r() * Math.PI);
    cone.translate(0, y, 0);
    return cone.toNonIndexed();
  });
  return shadeFacets(mergeGeometries(tiers), r);
}

export function addTrees(scene, trees) {
  if (!trees.length) return null;
  const shapes = [leafyCrown(11), leafyCrown(23), leafyCrown(37), evergreenCrown(5)];
  const kindOf = ([x, y]) => {
    const h = Math.abs(Math.floor(x * 7.3 + y * 3.1));
    return h % 100 < 14 ? 3 : h % 3;  // about one tree in seven is an evergreen
  };
  const counts = [0, 0, 0, 0];
  for (const t of trees) counts[kindOf(t)]++;

  const crownMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.85, envMapIntensity: 0.25 });
  const crowns = shapes.map((g, k) => new THREE.InstancedMesh(g, crownMaterial, Math.max(1, counts[k])));
  const trunkGeo = new THREE.CylinderGeometry(0.14, 0.24, 1, 5).translate(0, 0.5, 0);
  const trunks = new THREE.InstancedMesh(trunkGeo,
    new THREE.MeshStandardMaterial({ color: "#7a5230", flatShading: true, roughness: 0.95, envMapIntensity: 0.3 }), trees.length);

  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), color = new THREE.Color();
  const up = new THREE.Vector3(0, 1, 0);
  const used = [0, 0, 0, 0];
  const CHUNKY = 1.3;  // cartoon trees read better a little fuller than life
  trees.forEach(([x, y, height, r0], i) => {
    const radius = r0 * CHUNKY;
    const kind = kindOf([x, y]);
    q.setFromAxisAngle(up, (x * 13.1 + y * 7.7) % (Math.PI * 2));
    const girth = 0.55 + height / 30;
    if (kind === 3) {
      const crownHeight = height * 0.82;
      m.compose(new THREE.Vector3(x, height - crownHeight / 2, -y), q,
                new THREE.Vector3(radius * 0.85, crownHeight / 2, radius * 0.85));
      color.set(EVERGREEN[i % EVERGREEN.length]);
    } else {
      m.compose(new THREE.Vector3(x, height - radius * 0.9, -y), q, new THREE.Vector3(radius, radius * 0.95, radius));
      color.set(LEAFY[i % LEAFY.length]);
    }
    crowns[kind].setMatrixAt(used[kind], m);
    crowns[kind].setColorAt(used[kind], color);
    used[kind]++;
    const trunkHeight = kind === 3 ? height * 0.3 : Math.max(1.8, height - radius * 1.2);
    m.compose(new THREE.Vector3(x, 0, -y), q, new THREE.Vector3(girth, trunkHeight, girth));
    trunks.setMatrixAt(i, m);
  });
  for (const mesh of [trunks, ...crowns]) {
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    scene.add(mesh);
  }
  return { trunks, crowns };
}

// ---- pitches -----------------------------------------------------------------

const W = 512, H = 256;  // texture: length along x, width along y

function line(ctx, ...rect) {
  ctx.fillStyle = "#f4f4ef";
  ctx.fillRect(...rect);
}

function outline(ctx, x, y, w, h, t = 3) {
  line(ctx, x, y, w, t); line(ctx, x, y + h - t, w, t);
  line(ctx, x, y, t, h); line(ctx, x + w - t, y, t, h);
}

function turf(ctx, stripes = 12) {
  for (let i = 0; i < stripes; i++) {
    ctx.fillStyle = i % 2 ? "#4f8f3f" : "#5a9c48";
    ctx.fillRect((i * W) / stripes, 0, W / stripes + 1, H);
  }
}

const PAINT = {
  soccer(ctx) {
    turf(ctx);
    const m = 12;
    outline(ctx, m, m, W - 2 * m, H - 2 * m);
    line(ctx, W / 2 - 1.5, m, 3, H - 2 * m);
    ctx.strokeStyle = "#f4f4ef"; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(W / 2, H / 2, 34, 0, Math.PI * 2); ctx.stroke();
    outline(ctx, m, H / 2 - 60, 70, 120);
    outline(ctx, W - m - 70, H / 2 - 60, 70, 120);
  },
  american_football(ctx) {
    turf(ctx, 10);
    const m = 12;
    outline(ctx, m, m, W - 2 * m, H - 2 * m);
    for (let i = 1; i < 10; i++) line(ctx, m + (i * (W - 2 * m)) / 10 - 1, m, 2, H - 2 * m);
  },
  tennis(ctx) {
    ctx.fillStyle = "#4e8a5d"; ctx.fillRect(0, 0, W, H);           // surround
    ctx.fillStyle = "#3b6c9c"; ctx.fillRect(56, 40, W - 112, H - 80);  // court
    outline(ctx, 56, 40, W - 112, H - 80);
    line(ctx, 56, 62, W - 112, 3); line(ctx, 56, H - 65, W - 112, 3);  // singles lines
    line(ctx, W / 2 - 1.5, 40, 3, H - 80);                           // net
    line(ctx, 150, 62, 3, H - 124); line(ctx, W - 153, 62, 3, H - 124);  // service lines
    line(ctx, 150, H / 2 - 1.5, W - 300, 3);                         // centre service line
  },
  basketball(ctx) {
    ctx.fillStyle = "#6f7d8a"; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = "#b66a3c"; ctx.fillRect(24, 20, W - 48, H - 40);
    outline(ctx, 24, 20, W - 48, H - 40);
    line(ctx, W / 2 - 1.5, 20, 3, H - 40);
    ctx.strokeStyle = "#f4f4ef"; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(W / 2, H / 2, 30, 0, Math.PI * 2); ctx.stroke();
    outline(ctx, 24, H / 2 - 40, 90, 80);
    outline(ctx, W - 114, H / 2 - 40, 90, 80);
  },
  baseball(ctx) {
    turf(ctx, 8);
    ctx.fillStyle = "#b9875a";                                      // infield dirt
    ctx.beginPath();
    ctx.moveTo(40, H - 30); ctx.lineTo(200, H - 30); ctx.lineTo(200, H - 190); ctx.lineTo(40, H - 190);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = "#5a9c48";
    ctx.fillRect(80, H - 150, 80, 80);                              // infield grass
    line(ctx, 40, H - 32, W - 60, 3);                               // foul lines
    line(ctx, 40, 20, 3, H - 52);
  },
};
PAINT.multi = PAINT.soccer;

function pitchTexture(sport, renderer) {
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  (PAINT[sport] ?? ((c) => turf(c)))(ctx);
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = renderer.capabilities.getMaxAnisotropy();
  return t;
}

export function addPitches(scene, pitches, renderer) {
  const textures = new Map();
  for (const p of pitches) {
    if (!textures.has(p.sport)) textures.set(p.sport, pitchTexture(p.sport, renderer));
    const geo = new THREE.PlaneGeometry(p.length, p.width);
    geo.rotateX(-Math.PI / 2);   // lie flat; plane x runs along the pitch length
    const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({
      map: textures.get(p.sport), roughness: 0.95, envMapIntensity: 0.3 }));
    mesh.rotation.y = p.angle;   // campus angle from east, counter-clockwise
    mesh.position.set(p.center[0], 0.2, -p.center[1]);
    mesh.receiveShadow = true;
    scene.add(mesh);
  }
}
