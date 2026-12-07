// Builds the 3D campus from assets/campus.json.
// Campus point (x, y) in meters (x east, y north) sits at (x, height, -y) in Three.js.

import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { addBuildings, makeMaterials, FLOOR } from "./buildings.js";
import { addPitches, addTrees } from "./scenery.js";

const ROAD_WIDTH = 7;
const FOOTWAY_WIDTH = 2;
const BRICK_PATH_WIDTH = 3;  // campus walkways are wider than street sidewalks

export function toScene(x, y, height = 0) {
  return new THREE.Vector3(x, height, -y);
}

function cssColor(name) {
  return new THREE.Color(getComputedStyle(document.documentElement).getPropertyValue(name).trim());
}

// A flat strip of the given width along a polyline, lying on the ground at `lift`.
// UVs: "ground" maps meters east/north (for paving patterns), "along" maps
// meters along the strip and 0 to 1 across it (for crosswalk stripes).
export function ribbon(points, width, lift, uvMode = "ground") {
  const half = width / 2;
  const positions = [], uvs = [];
  let along = 0;
  for (let i = 0; i < points.length - 1; i++) {
    const [ax, ay] = points[i];
    const [bx, by] = points[i + 1];
    const len = Math.hypot(bx - ax, by - ay);
    if (len < 1e-6) continue;
    const nx = (-(by - ay) / len) * half;
    const ny = ((bx - ax) / len) * half;
    const quad = [
      [ax + nx, ay + ny], [ax - nx, ay - ny], [bx - nx, by - ny],
      [ax + nx, ay + ny], [bx - nx, by - ny], [bx + nx, by + ny],
    ];
    const alongUV = [[along, 1], [along, 0], [along + len, 0], [along, 1], [along + len, 0], [along + len, 1]];
    quad.forEach(([x, y], k) => {
      positions.push(x, lift, -y);
      uvs.push(...(uvMode === "along" ? alongUV[k] : [x, y]));
    });
    along += len;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geometry.computeVertexNormals();
  return geometry;
}

function flatPolygon(points, lift) {
  const shape = new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)));
  const geometry = new THREE.ShapeGeometry(shape);
  geometry.rotateX(-Math.PI / 2);
  geometry.translate(0, lift, 0);
  return geometry;
}

// Merges flat pieces into one mesh. Shape geometry is indexed and ribbons are
// not, so everything is made non-indexed with the same attributes first.
function mergedMesh(geometries, material) {
  const usable = geometries.filter((g) => g.attributes.position.count > 0).map((g) => {
    const out = g.index ? g.toNonIndexed() : g;
    if (!out.attributes.normal) out.computeVertexNormals();
    return out;
  });
  return new THREE.Mesh(mergeGeometries(usable), material);
}

// A speckled tile for grass and pavement, `meters` wide.
function speckle(renderer, base, amount, meters) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = `rgb(${base.join(",")})`;
  ctx.fillRect(0, 0, 128, 128);
  let seed = 12345;
  const rand = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  for (let i = 0; i < 2600; i++) {
    const d = (rand() - 0.5) * amount;
    ctx.fillStyle = `rgb(${base[0] + d}, ${base[1] + d}, ${base[2] + d * 0.6})`;
    ctx.fillRect(rand() * 128, rand() * 128, 2, 2);
  }
  const t = new THREE.CanvasTexture(canvas);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = renderer.capabilities.getMaxAnisotropy();
  t.repeat.set(1 / meters, 1 / meters);
  return t;
}

// Red brick pavers in a running bond, one tile = 2 m.
function brickPavers(renderer) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#d9c3b0";            // light sand joints
  ctx.fillRect(0, 0, 128, 128);
  let seed = 99;
  const rand = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  const w = 12.8, h = 6.4;               // 0.2 m x 0.1 m bricks
  for (let row = 0, y = 0; y < 128; row++, y += h) {
    for (let x = row % 2 ? -w / 2 : 0; x < 128; x += w) {
      const d = (rand() - 0.5) * 14;      // even colour: clean, map-like paving
      ctx.fillStyle = `rgb(${182 + d}, ${92 + d * 0.6}, ${70 + d * 0.5})`;
      ctx.fillRect(x + 0.6, y + 0.6, w - 1.2, h - 1.2);
    }
  }
  const t = new THREE.CanvasTexture(canvas);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = renderer.capabilities.getMaxAnisotropy();
  t.repeat.set(0.5, 0.5);               // UVs are meters
  return t;
}

// Asphalt with white edge lines and a dashed yellow centre line. u is meters
// along the road (one 9 m dash period per 9 units), v runs 0 to 1 across.
function roadMarkings(renderer) {
  const canvas = document.createElement("canvas");
  canvas.width = 90;   // 10 px per meter
  canvas.height = 70;  // 10 px per meter across a 7 m road
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#3b3e43";
  ctx.fillRect(0, 0, 90, 70);
  ctx.fillStyle = "#eeece4";
  ctx.fillRect(0, 3, 90, 1.5);           // edge lines 0.3 m in from the kerb
  ctx.fillRect(0, 65.5, 90, 1.5);
  ctx.fillStyle = "#e8c547";
  ctx.fillRect(0, 34, 30, 2);            // 3 m dash, 6 m gap
  const t = new THREE.CanvasTexture(canvas);
  t.wrapS = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = renderer.capabilities.getMaxAnisotropy();
  t.repeat.set(1 / 9, 1);
  return t;
}

// White zebra bars, 0.5 m on and 0.5 m off along the crossing.
function zebra(renderer) {
  const canvas = document.createElement("canvas");
  canvas.width = 64;
  canvas.height = 8;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#45474b";
  ctx.fillRect(0, 0, 64, 8);
  ctx.fillStyle = "#ecebe6";
  ctx.fillRect(0, 0, 32, 8);
  const t = new THREE.CanvasTexture(canvas);
  t.wrapS = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;  // u is meters along the crossing: one 1 m period per unit
}

// Wide granite entrance steps, as in the photos of Snell, Hayden, Richards,
// Ell and Dodge. Each building gets one flight, on the wall that faces the
// nearest walkway (the real main entrances are on the walkway side).
const STEP_RISE = 0.18, STEP_TREAD = 0.4, STEP_COUNT = 5;
const STEP_FACADES = new Set(["quad", "granite"]);

function entranceEdge(ring, walkPoints) {
  let best = null;
  for (let i = 0; i < ring.length; i++) {
    const [ax, ay] = ring[i], [bx, by] = ring[(i + 1) % ring.length];
    const len = Math.hypot(bx - ax, by - ay);
    if (len < 10) continue;
    const ox = (by - ay) / len, oy = -(bx - ax) / len;  // outward normal of a counter-clockwise ring
    const mx = (ax + bx) / 2 + ox * 4, my = (ay + by) / 2 + oy * 4;
    let near = Infinity;
    for (const [px, py] of walkPoints) near = Math.min(near, Math.hypot(px - mx, py - my));
    if (!best || near < best.near) best = { near, mx: (ax + bx) / 2, my: (ay + by) / 2, ox, oy, len };
  }
  return best;
}

export function stepGeometries(edge, width = Math.min(10, edge.len * 0.5), count = STEP_COUNT) {
  const angle = Math.atan2(edge.oy, edge.ox);
  const pieces = [];
  for (let k = 0; k < count; k++) {
    const depth = (count - k) * STEP_TREAD;            // lower steps reach further out
    const height = (k + 1) * STEP_RISE;
    const g = new THREE.BoxGeometry(depth, height, width);
    // Box x runs outward from the wall; rotate to the wall's outward direction.
    g.translate(depth / 2, height / 2, 0);
    g.rotateY(angle);
    g.translate(edge.mx, 0, -edge.my);
    pieces.push(g.toNonIndexed());
  }
  return pieces;
}

function addEntranceSteps(scene, buildings, footways, material) {
  const walkPoints = footways.filter((f) => f.kind !== "crossing").flatMap((f) => f.points);
  const pieces = [], spots = [];
  for (const b of buildings) {
    if (b.id === null || !STEP_FACADES.has(b.facade)) continue;
    const edge = entranceEdge(b.outline, walkPoints);
    if (!edge) continue;
    pieces.push(...stepGeometries(edge));
    // Where the flight is, for the Stairs markers: just in front of the steps.
    spots.push({ x: edge.mx + edge.ox * 1.5, y: edge.my + edge.oy * 1.5, kind: "entrance", building: b.id });
  }
  if (!pieces.length) return spots;
  const mesh = new THREE.Mesh(mergeGeometries(pieces), material);
  mesh.castShadow = mesh.receiveShadow = true;
  scene.add(mesh);
  return spots;
}

// A free-standing staircase on each pathway the dataset records with stairs.
// The dataset does not say where on the pathway the stairs are, so it stands
// at the open-ground point nearest the middle of the drawn line, climbing in
// the direction of travel, up to a short landing.
const PATH_STAIRS_WIDTH = 4, PATH_STAIRS_STEPS = 8;

function insideAny(x, y, rings) {
  for (const ring of rings) {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i], [xj, yj] = ring[j];
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
    if (inside) return true;
  }
  return false;
}

function pathStairsSpot(points, rings) {
  // Sample the line every 2 m; keep samples on open ground, take the one
  // closest to the middle of the line.
  const samples = [];
  let total = 0;
  for (let i = 0; i < points.length - 1; i++) {
    const [ax, ay] = points[i], [bx, by] = points[i + 1];
    const len = Math.hypot(bx - ax, by - ay);
    for (let d = 0; d < len; d += 2) {
      const t = d / len;
      samples.push({ x: ax + (bx - ax) * t, y: ay + (by - ay) * t, at: total + d,
                     dx: (bx - ax) / len, dy: (by - ay) / len });
    }
    total += len;
  }
  const free = samples.filter((s) => !insideAny(s.x, s.y, rings) &&
    !insideAny(s.x + s.dx * PATH_STAIRS_STEPS * STEP_TREAD, s.y + s.dy * PATH_STAIRS_STEPS * STEP_TREAD, rings));
  if (!free.length) return null;
  return free.reduce((best, s) => (Math.abs(s.at - total / 2) < Math.abs(best.at - total / 2) ? s : best));
}

function addPathStairs(scene, paths, buildings, material) {
  const rings = buildings.map((b) => b.outline);
  const spots = [];
  const pieces = [];
  paths.forEach((p, row) => {
    if (!p.stairs) return;
    const s = pathStairsSpot(p.points, rings);
    if (!s) return;
    // stepGeometries builds outward from a wall: aim it back along the path so
    // the flight rises in the direction of travel.
    const edge = { mx: s.x + s.dx * PATH_STAIRS_STEPS * STEP_TREAD, my: s.y + s.dy * PATH_STAIRS_STEPS * STEP_TREAD,
                   ox: -s.dx, oy: -s.dy, len: PATH_STAIRS_WIDTH * 2 };
    pieces.push(...stepGeometries(edge, PATH_STAIRS_WIDTH, PATH_STAIRS_STEPS));
    const landing = new THREE.BoxGeometry(2, PATH_STAIRS_STEPS * STEP_RISE, PATH_STAIRS_WIDTH);
    landing.translate(-1, (PATH_STAIRS_STEPS * STEP_RISE) / 2, 0);
    landing.rotateY(Math.atan2(-s.dy, -s.dx));
    landing.translate(edge.mx, 0, -edge.my);
    pieces.push(landing.toNonIndexed());
    spots.push({ x: s.x, y: s.y, kind: "path", row, from: p.from, to: p.to });
  });
  if (pieces.length) {
    const mesh = new THREE.Mesh(mergeGeometries(pieces), material);
    mesh.castShadow = mesh.receiveShadow = true;
    scene.add(mesh);
  }
  return spots;
}

// ---- building names ------------------------------------------------------------
// Names are part of the 3D model, so they stay put on their building as the
// camera moves: lettering painted on the roof (read from above) and a name
// plaque on the entrance wall (read when walking).

function splitName(name) {
  if (name.length <= 18) return [name];
  const words = name.split(" ");
  let best = [name];
  let bestDiff = Infinity;
  for (let i = 1; i < words.length; i++) {
    const a = words.slice(0, i).join(" "), b = words.slice(i).join(" ");
    const diff = Math.abs(a.length - b.length);
    if (diff < bestDiff) { bestDiff = diff; best = [a, b]; }
  }
  return best;
}

// Text on a transparent canvas. Returns the texture and its width / height.
function nameTexture(lines, renderer, { fill, outline, plaque }) {
  const size = 64, pad = 18;
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  const font = `700 ${size}px system-ui, -apple-system, "Segoe UI", sans-serif`;
  ctx.font = font;
  const width = Math.ceil(Math.max(...lines.map((l) => ctx.measureText(l).width))) + pad * 2;
  const height = lines.length * size * 1.15 + pad * 2;
  canvas.width = width;
  canvas.height = Math.ceil(height);
  ctx.font = font;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  if (plaque) {
    ctx.fillStyle = plaque;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  lines.forEach((line, i) => {
    const y = pad + size * 1.15 * (i + 0.5);
    if (outline) {
      ctx.lineWidth = 10;
      ctx.lineJoin = "round";
      ctx.strokeStyle = outline;
      ctx.strokeText(line, canvas.width / 2, y);
    }
    ctx.fillStyle = fill;
    ctx.fillText(line, canvas.width / 2, y);
  });
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = renderer.capabilities.getMaxAnisotropy();
  return { texture: t, aspect: canvas.width / canvas.height };
}

// The roof's long direction and its size along and across it.
function roofFrame(ring) {
  let best = 0, angle = 0;
  for (let i = 0; i < ring.length; i++) {
    const [ax, ay] = ring[i], [bx, by] = ring[(i + 1) % ring.length];
    const len = Math.hypot(bx - ax, by - ay);
    if (len > best) { best = len; angle = Math.atan2(by - ay, bx - ax); }
  }
  if (angle > Math.PI / 2) angle -= Math.PI;        // never upside down seen from the south
  if (angle <= -Math.PI / 2) angle += Math.PI;
  const ux = Math.cos(angle), uy = Math.sin(angle);
  let minA = Infinity, maxA = -Infinity, minB = Infinity, maxB = -Infinity;
  for (const [x, y] of ring) {
    const a = x * ux + y * uy, b = -x * uy + y * ux;
    minA = Math.min(minA, a); maxA = Math.max(maxA, a);
    minB = Math.min(minB, b); maxB = Math.max(maxB, b);
  }
  const ca = (minA + maxA) / 2, cb = (minB + maxB) / 2;
  return { angle, along: maxA - minA, across: maxB - minB, cx: ca * ux - cb * uy, cy: ca * uy + cb * ux };
}

function textPlane(texture, width, height, color) {
  const material = new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false,
                                                 color, toneMapped: false, polygonOffset: true,
                                                 polygonOffsetFactor: -2 });
  return new THREE.Mesh(new THREE.PlaneGeometry(width, height), material);
}

const NAME_COLOR = new THREE.Color("#ffffff"), PICKED_COLOR = new THREE.Color("#8fc0ff");

function buildingName(m, building, height, walkPoints, renderer) {
  const group = new THREE.Group();
  const lines = splitName(m.name);
  // Roof lettering: white with a dark edge, as large as the roof allows.
  const roof = nameTexture(lines, renderer, { fill: "#ffffff", outline: "rgba(20, 24, 28, 0.9)" });
  const frame = building ? roofFrame(building.outline)
                         : { angle: 0, along: 30, across: 14, cx: m.x, cy: m.y };
  const w = Math.min(frame.along * 0.85, frame.across * 0.8 * roof.aspect, 60);
  const roofText = textPlane(roof.texture, w, w / roof.aspect, NAME_COLOR.clone());
  roofText.rotation.order = "YXZ";                    // lay flat, then turn along the roof
  roofText.rotation.set(-Math.PI / 2, frame.angle, 0);
  roofText.position.copy(toScene(frame.cx, frame.cy, height + 1.05));  // level with the roof edge
  roofText.renderOrder = 5;
  group.add(roofText);
  // A name plaque above the entrance, on the wall that faces the walkway.
  if (building) {
    const edge = entranceEdge(building.outline, walkPoints);
    if (edge) {
      const plaque = nameTexture(lines, renderer, { fill: "#2a2c2e", plaque: "#efeae0" });
      const pw = Math.min(edge.len * 0.6, lines.length > 1 ? 7 : 2 + 0.32 * lines[0].length);
      const sign = textPlane(plaque.texture, pw, pw / plaque.aspect, new THREE.Color("#ffffff"));
      sign.rotation.y = Math.atan2(edge.ox, -edge.oy);    // face out of the wall
      const signHeight = height > FLOOR * 2 ? FLOOR + 1.2 : Math.max(2.4, height - 1);
      sign.position.copy(toScene(edge.mx + edge.ox * 0.12, edge.my + edge.oy * 0.12, signHeight));
      group.add(sign);
    }
  }
  group.userData.setPicked = (on) => roofText.material.color.copy(on ? PICKED_COLOR : NAME_COLOR);
  return group;
}

// Black lamp posts with lantern heads.
function addLamps(scene, lamps) {
  if (!lamps.length) return;
  const pole = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.05, 0.08, 4, 8).translate(0, 2, 0),
    new THREE.MeshStandardMaterial({ color: "#1f2224", roughness: 0.5, metalness: 0.6, envMapIntensity: 0.6 }), lamps.length);
  const head = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.16, 0.22, 0.5, 8).translate(0, 4.2, 0),
    new THREE.MeshStandardMaterial({ color: "#e9e4d2", roughness: 0.3, emissive: "#3a3326", envMapIntensity: 0.6 }), lamps.length);
  const m = new THREE.Matrix4();
  lamps.forEach(([x, y], i) => {
    m.makeTranslation(x, 0, -y);
    pole.setMatrixAt(i, m);
    head.setMatrixAt(i, m);
  });
  for (const mesh of [pole, head]) {
    mesh.castShadow = true;
    scene.add(mesh);
  }
}

export function buildCampus(scene, campus, renderer, trees = [], drawnPathways = []) {
  // Daylight colours; the 3D scene does not follow the page theme.
  const materials = {
    ground: new THREE.MeshStandardMaterial({ roughness: 0.95, envMapIntensity: 0.3 }),
    road: new THREE.MeshStandardMaterial({ roughness: 0.85, envMapIntensity: 0.3 }),
    kerb: new THREE.MeshStandardMaterial({ color: "#cfcbc2", roughness: 0.9, envMapIntensity: 0.3 }),
    steps: new THREE.MeshStandardMaterial({ color: "#c9c7c1", roughness: 0.85, envMapIntensity: 0.3 }),  // granite
    footway: new THREE.MeshStandardMaterial({ color: "#d9d3c4", roughness: 0.9, envMapIntensity: 0.3 }),
    brick: new THREE.MeshStandardMaterial({ roughness: 0.9, envMapIntensity: 0.3 }),
    crossing: new THREE.MeshStandardMaterial({ roughness: 0.8, envMapIntensity: 0.3 }),
    green: new THREE.MeshStandardMaterial({ map: speckle(renderer, [66, 128, 34], 30, 6), roughness: 1, envMapIntensity: 0.3 }),
    campus: new THREE.MeshStandardMaterial({ roughness: 0.8, envMapIntensity: 0.3 }),
  };
  const detail = makeMaterials(renderer);
  // Everything generated (ground, paths, buildings, trees) lives in one group
  // so Real 3D can hide it; labels and routes stay on the scene.
  const model = new THREE.Group();
  scene.add(model);
  const applyTheme = () => {
    materials.campus.color = cssColor("--campus");
  };
  applyTheme();

  // Ground big enough for everything that was downloaded.
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const b of campus.buildings) {
    for (const [x, y] of b.outline) {
      minX = Math.min(minX, x); maxX = Math.max(maxX, x);
      minY = Math.min(minY, y); maxY = Math.max(maxY, y);
    }
  }
  const pad = 200;
  const groundW = maxX - minX + 2 * pad, groundH = maxY - minY + 2 * pad;
  materials.ground.map = speckle(renderer, [74, 138, 40], 26, 5);  // lawn everywhere between paths, roads and buildings
  materials.ground.map.repeat.set(groundW / 4, groundH / 4);          // plane UVs run 0 to 1
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(groundW, groundH), materials.ground);
  ground.rotation.x = -Math.PI / 2;
  ground.position.set((minX + maxX) / 2, 0, -(minY + maxY) / 2);
  ground.receiveShadow = true;
  model.add(ground);

  model.add(mergedMesh(campus.green.filter((g) => g.length >= 3).map((g) => flatPolygon(g, 0.05)), materials.green));
  // Light kerb strip under each road, then the marked asphalt on top.
  model.add(mergedMesh(campus.roads.map((r) => ribbon(r, ROAD_WIDTH + 1.2, 0.07)), materials.kerb));
  materials.road.map = roadMarkings(renderer);
  model.add(mergedMesh(campus.roads.map((r) => ribbon(r, ROAD_WIDTH, 0.1, "along")), materials.road));
  materials.brick.map = brickPavers(renderer);
  materials.crossing.map = zebra(renderer);
  const paths = (kind) => campus.footways.filter((f) => f.kind === kind);
  const addFlat = (geometries, material) => {
    if (!geometries.length) return;
    const mesh = mergedMesh(geometries, material);
    mesh.receiveShadow = true;
    model.add(mesh);
  };
  addFlat(paths("concrete").map((f) => ribbon(f.points, FOOTWAY_WIDTH, 0.15)), materials.footway);
  addFlat([...paths("brick").map((f) => ribbon(f.points, BRICK_PATH_WIDTH, 0.15)),
           ...(campus.plazas ?? []).filter((p) => p.length >= 3).map((p) => flatPolygon(p, 0.12))], materials.brick);
  addFlat(paths("crossing").map((f) => ribbon(f.points, 3, 0.16, "along")), materials.crossing);
  addLamps(model, campus.lamps ?? []);

  const { pickables, heightOf } = addBuildings(model, campus.buildings, detail);
  addPitches(model, campus.pitches ?? [], renderer);
  const stairs = [...addEntranceSteps(model, campus.buildings, campus.footways, materials.steps),
                  ...addPathStairs(model, drawnPathways, campus.buildings, materials.steps)];
  addTrees(model, trees);

  // A name per dataset building, plus a pillar if no outline matched.
  const labels = new Map();
  const outlineOf = new Map(campus.buildings.filter((b) => b.id !== null).map((b) => [b.id, b]));
  const walkPoints = campus.footways.filter((f) => f.kind !== "crossing").flatMap((f) => f.points);
  for (const m of campus.markers) {
    const height = heightOf.get(m.id) ?? 12;
    if (!m.matched) {
      const pillar = new THREE.Mesh(new THREE.CylinderGeometry(3, 3, height, 12), materials.campus);
      pillar.position.copy(toScene(m.x, m.y, height / 2));
      pillar.userData.buildingId = m.id;
      pickables.push(pillar);
      model.add(pillar);
    }
    const name = buildingName(m, outlineOf.get(m.id), height, walkPoints, renderer);
    scene.add(name);
    labels.set(m.id, name);
  }

  return { pickables, labels, heightOf, applyTheme, model, stairs, stairsMaterial: materials.steps,
           center: new THREE.Vector3((minX + maxX) / 2, 0, -(minY + maxY) / 2) };
}
