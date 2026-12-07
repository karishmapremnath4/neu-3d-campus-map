// Detailed buildings: brick, stone, concrete and glass walls with real-looking
// windows, a distinct ground floor, roofs, roof rims and rooftop units.
//
// Upper-floor textures cover 4 window bays by 2 floors so neighbouring windows
// differ (blinds, reflections); ground-floor textures cover 4 bays by 1 floor.
// A bay is 3.5 m wide and a floor 3.5 m tall, matching tools/building_style.py.
// Every random choice is seeded, so the campus looks the same on every load.

import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

export const FLOOR = 3.5;
const BAY = 3.5;
const TILE = 128;          // texture pixels per bay and per floor
const BAYS = 4, UPPER_FLOORS = 2;
const PARAPET_HEIGHT = 1.0;
const VARIANTS = 3;        // window layouts per facade type

export const FACADE_TYPES = ["brick", "limestone", "concrete", "glass", "quad", "granite"];

// ---- seeded randomness -------------------------------------------------------

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function seedOf(ring) {
  let h = 2166136261;
  for (const [x, y] of ring.slice(0, 4)) {
    h = Math.imul(h ^ Math.round(x * 10), 16777619);
    h = Math.imul(h ^ Math.round(y * 10), 16777619);
  }
  return h >>> 0;
}

// ---- painting ----------------------------------------------------------------
// Each texture is painted twice from the same seed: once in colour, once as a
// roughness map where glass is smooth (dark) and walls are rough (light), so
// windows pick up sky reflections and walls do not.

const ROUGH = { wall: "#eeeeee", trim: "#d4d4d4", frame: "#9a9a9a", glass: "#181818" };

function painter(ctx, mode) {
  return {
    mode,
    fill(kind, color, x, y, w, h) {
      ctx.fillStyle = mode === "rough" ? ROUGH[kind] : color;
      ctx.fillRect(x, y, w, h);
    },
    // Clean, cartoon-style glass: one flat blue with a bright band of sky
    // across the top and a soft diagonal glint, no blinds or grime.
    glass(x, y, w, h, r, tint = [74, 118, 160]) {
      if (mode === "rough") {
        ctx.fillStyle = ROUGH.glass;
        ctx.fillRect(x, y, w, h);
        return;
      }
      const lift = (r() - 0.5) * 12;
      const [cr, cg, cb] = tint.map((c) => Math.max(0, Math.min(255, c + lift)));
      ctx.fillStyle = `rgb(${cr}, ${cg}, ${cb})`;
      ctx.fillRect(x, y, w, h);
      ctx.fillStyle = `rgb(${cr + 60}, ${cg + 62}, ${cb + 58})`;
      ctx.fillRect(x, y, w, Math.max(2, h * 0.22));
      ctx.fillStyle = "rgba(255, 255, 255, 0.16)";
      ctx.beginPath();
      ctx.moveTo(x + w * 0.15, y + h); ctx.lineTo(x + w * 0.45, y + h);
      ctx.lineTo(x + w * 0.85, y); ctx.lineTo(x + w * 0.55, y);
      ctx.closePath(); ctx.fill();
    },
    noise(kind, base, amount, r, size = 2) {
      if (mode === "rough") return;
      const [br, bg, bb] = base;
      amount *= 0.3;  // cartoon style: walls read as clean colour, not texture
      for (let y = 0; y < ctx.canvas.height; y += size) {
        for (let x = 0; x < ctx.canvas.width; x += size) {
          if (r() > 0.35) continue;
          const d = (r() - 0.5) * amount;
          ctx.fillStyle = `rgb(${br + d}, ${bg + d}, ${bb + d})`;
          ctx.fillRect(x, y, size, size);
        }
      }
    },
  };
}

function bricks(ctx, p, r, base) {
  const W = ctx.canvas.width, H = ctx.canvas.height;
  p.fill("wall", `rgb(${base.join(",")})`, 0, 0, W, H);
  for (let y = 3; y < H; y += 4) p.fill("wall", "rgba(255, 236, 220, 0.10)", 0, y, W, 1);  // faint courses
}

function stone(ctx, p, r, base) {
  const W = ctx.canvas.width, H = ctx.canvas.height;
  p.fill("wall", `rgb(${base.join(",")})`, 0, 0, W, H);
  p.noise("wall", base, 18, r);
  for (let y = 0, row = 0; y < H; y += 16, row++) {
    p.fill("trim", "rgba(110, 96, 72, 0.35)", 0, y, W, 1);
    for (let x = row % 2 ? 16 : 0; x < W; x += 32) p.fill("trim", "rgba(110, 96, 72, 0.25)", x, y, 1, 16);
  }
}

// Pale glazed brick of the old Huntington Avenue quad (Hayden, Richards, Ell,
// Dodge): light grey brick with fine courses.
function paleBrick(ctx, p, base) {
  const W = ctx.canvas.width, H = ctx.canvas.height;
  p.fill("wall", `rgb(${base.join(",")})`, 0, 0, W, H);
  for (let y = 3; y < H; y += 4) p.fill("wall", "rgba(120, 124, 126, 0.16)", 0, y, W, 1);
}

// A tall window strip: steel frame with a grid of panes, 3 across and 4 per
// floor; the upper panes of each floor lighter (clear) and the lower darker.
function windowStrip(p, r, x, y, w, h, floors, light, dark) {
  p.fill("frame", "#c4c9cb", x, y, w, h);
  const cols = 3, rows = 4 * floors;
  const pw = (w - 4) / cols, ph = (h - 4) / rows;
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const tint = j % 4 < 1 ? light : dark;
      p.glass(x + 2 + i * pw + 1, y + 2 + j * ph + 1, pw - 2, ph - 2, r, tint);
    }
  }
}

// Speckled grey granite panels, as on Snell Library and Snell Engineering.
function granite(ctx, p, r, base) {
  const W = ctx.canvas.width, H = ctx.canvas.height;
  p.fill("wall", `rgb(${base.join(",")})`, 0, 0, W, H);
  if (p.mode !== "rough") {
    for (let i = 0; i < W * H / 6; i++) {                     // fine speckle stays even when walls are "clean"
      const d = (r() - 0.5) * 40;
      ctx.fillStyle = `rgb(${base[0] + d}, ${base[1] + d}, ${base[2] + d})`;
      ctx.fillRect(r() * W, r() * H, 1, 1);
    }
  }
  for (let y = 0; y < H; y += TILE) p.fill("trim", "rgba(90, 92, 94, 0.45)", 0, y, W, 2);       // floor joints
  for (let x = 0; x < W; x += TILE * 2) p.fill("trim", "rgba(90, 92, 94, 0.3)", x, 0, 2, H);  // panel joints
}

// Upper floors: draw(ctx, p, r, variant) over BAYS x UPPER_FLOORS tiles.
const UPPER = {
  brick(ctx, p, r, v) {
    const base = [[178, 86, 62], [160, 74, 54], [186, 104, 74]][v];
    bricks(ctx, p, r, base);
    forEachTile(UPPER_FLOORS, (x, y) => {
      if (v === 1) {                                            // paired windows
        for (const dx of [22, 70]) {
          p.fill("trim", "#e8e0d2", x + dx - 3, y + 92, 42, 5);
          p.fill("frame", "#3a3532", x + dx - 1, y + 30, 38, 62);
          p.glass(x + dx + 1, y + 32, 34, 58, r);
        }
      } else {
        p.fill("trim", "#e8e0d2", x + 30, y + 24, 68, 7);       // stone lintel
        p.fill("trim", "#e8e0d2", x + 30, y + 96, 68, 6);       // sill
        p.fill("frame", "#f1ede6", x + 34, y + 31, 60, 65);
        p.glass(x + 37, y + 34, 25, 59, r);
        p.glass(x + 66, y + 34, 25, 59, r);
        if (v === 2) p.fill("frame", "#f1ede6", x + 34, y + 54, 60, 3);  // transom
      }
    });
  },
  limestone(ctx, p, r, v) {
    const base = [[238, 228, 204], [228, 218, 194], [242, 236, 220]][v];  // cream stone
    stone(ctx, p, r, base);
    forEachTile(UPPER_FLOORS, (x, y) => {
      if (v === 2) {                                            // horizontal band windows
        p.fill("frame", "#5e5648", x + 6, y + 36, 116, 50);
        p.glass(x + 8, y + 38, 54, 46, r);
        p.glass(x + 66, y + 38, 54, 46, r);
      } else {
        p.fill("frame", "#7c715d", x + 28, y + 16, 72, 90);      // deep reveal
        p.glass(x + 33, y + 21, 62, 80, r);
        if (v === 1) {
          p.fill("frame", "#e9e3d6", x + 62, y + 21, 3, 80);     // mullion
          p.fill("frame", "#e9e3d6", x + 33, y + 52, 62, 3);
          p.fill("trim", "rgba(120, 104, 80, 0.4)", x, y, 6, TILE);  // pilaster
        }
      }
    });
  },
  concrete(ctx, p, r, v) {
    const base = [[222, 217, 205], [208, 205, 197], [230, 225, 212]][v];  // pale, warm concrete like Snell
    p.fill("wall", `rgb(${base.join(",")})`, 0, 0, ctx.canvas.width, ctx.canvas.height);
    p.noise("wall", base, 22, r);
    forEachTile(UPPER_FLOORS, (x, y) => {
      if (v === 0) {                                            // ribbon window
        p.glass(x, y + 38, TILE, 50, r);
        p.fill("frame", "#8f8d86", x, y + 38, 3, 50);
        p.fill("frame", "#8f8d86", x + 64, y + 38, 3, 50);
      } else if (v === 1) {                                     // square punched
        p.fill("frame", "#55534f", x + 32, y + 30, 64, 64);
        p.glass(x + 35, y + 33, 58, 58, r);
      } else {                                                  // vertical fins
        p.glass(x + 10, y + 12, 108, 100, r);
        for (const fx of [8, 46, 84, 120]) p.fill("trim", `rgb(${base.join(",")})`, x + fx, y, 8, TILE);
      }
      p.fill("trim", "rgba(90, 90, 86, 0.35)", x, y + TILE - 2, TILE, 2);  // panel joint
    });
  },
  quad(ctx, p, r, v) {
    paleBrick(ctx, p, [[172, 176, 176], [166, 170, 171], [178, 181, 180]][v]);
    // One strip per bay, running through both floors with a thin spandrel.
    for (let b = 0; b < BAYS; b++) {
      windowStrip(p, r, b * TILE + 30, 4, 68, UPPER_FLOORS * TILE - 8, UPPER_FLOORS,
                  [150, 186, 192], [46, 70, 82]);
    }
  },
  granite(ctx, p, r, v) {
    granite(ctx, p, r, [[150, 152, 152], [144, 146, 147], [156, 158, 157]][v]);
    forEachTile(UPPER_FLOORS, (x, y) => {
      if (v === 0) {                                            // long ribbon windows, narrow units
        p.fill("frame", "#3c4146", x, y + 46, TILE, 34);
        for (let u = 0; u < TILE; u += 16) p.glass(x + u + 2, y + 48, 13, 30, r, [120, 150, 172]);
      } else if (v === 1) {                                     // punched windows in deep reveals
        p.fill("trim", "#9ea2a4", x + 34, y + 30, 60, 58);
        p.fill("frame", "#4a5056", x + 38, y + 34, 52, 50);
        p.glass(x + 40, y + 36, 48, 46, r, [86, 128, 168]);
      } else {                                                  // a wide glazed band with mullions
        p.fill("frame", "#3c4146", x, y + 22, TILE, 76);
        for (let u = 0; u < TILE; u += 32) p.glass(x + u + 2, y + 24, 28, 72, r, [96, 136, 170]);
      }
    });
  },
  glass(ctx, p, r, v) {
    const tints = [[88, 140, 182], [76, 126, 164], [100, 150, 188]];
    forEachTile(UPPER_FLOORS, (x, y) => {
      for (const gx of [0, 64]) {
        p.glass(x + gx, y, 64, v === 1 ? 92 : TILE, r, tints[v]);
        p.fill("frame", "#c9d2d8", x + gx, y, 3, TILE);          // mullion
      }
      if (v === 1) p.fill("wall", "#4e5a62", x, y + 92, TILE, 36);  // spandrel band
      p.fill("frame", "#c9d2d8", x, y + TILE - 4, TILE, 4);      // floor line
    });
  },
};

// Ground floor: one floor tall, with entrances.
const GROUND = {
  brick(ctx, p, r) {
    bricks(ctx, p, r, [168, 80, 58]);
    forEachTile(1, (x, y, i) => {
      p.fill("trim", "#e4dccd", x, y + TILE - 14, TILE, 14);    // stone base
      if (i === 1) {                                            // entrance
        p.fill("frame", "#2e2b29", x + 30, y + 22, 68, TILE - 36);
        p.glass(x + 34, y + 26, 28, TILE - 40, r, [44, 56, 64]);
        p.glass(x + 66, y + 26, 28, TILE - 40, r, [44, 56, 64]);
      } else {
        p.fill("frame", "#2e2b29", x + 22, y + 22, 84, 78);
        p.glass(x + 25, y + 25, 78, 72, r);
      }
    });
  },
  limestone(ctx, p, r) {
    stone(ctx, p, r, [230, 219, 194]);
    forEachTile(1, (x, y, i) => {
      p.fill("trim", "#a99b80", x, y + TILE - 12, TILE, 12);
      p.fill("frame", "#6e6452", x + 20, y + 14, 88, i === 1 ? TILE - 26 : 84);
      p.glass(x + 24, y + 18, 80, i === 1 ? TILE - 34 : 76, r, i === 1 ? [44, 56, 64] : undefined);
    });
  },
  concrete(ctx, p, r) {
    const base = [176, 174, 168];
    p.fill("wall", `rgb(${base.join(",")})`, 0, 0, ctx.canvas.width, ctx.canvas.height);
    p.noise("wall", base, 22, r);
    forEachTile(1, (x, y) => {
      p.glass(x + 14, y + 10, 100, TILE - 10, r, [52, 66, 76]);  // recessed glazing
      p.fill("trim", `rgb(${base.join(",")})`, x, y, 14, TILE);  // column
    });
  },
  quad(ctx, p, r) {
    paleBrick(ctx, p, [168, 172, 172]);
    forEachTile(1, (x, y, i) => {
      p.fill("trim", "#d3cdbf", x, y + TILE - 16, TILE, 16);    // granite base course
      if (i === 1) {                                            // limestone door surround, bronze doors
        p.fill("trim", "#d9d2c1", x + 22, y + 6, 84, TILE - 22);
        p.fill("frame", "#3b3631", x + 32, y + 30, 64, TILE - 46);
        p.glass(x + 35, y + 33, 27, TILE - 52, r, [40, 52, 58]);
        p.glass(x + 66, y + 33, 27, TILE - 52, r, [40, 52, 58]);
        p.glass(x + 32, y + 12, 64, 14, r, [60, 80, 90]);        // transom
      } else {
        windowStrip(p, r, x + 30, y + 4, 68, TILE - 24, 1, [150, 186, 192], [46, 70, 82]);
      }
    });
  },
  granite(ctx, p, r) {
    granite(ctx, p, r, [146, 148, 148]);
    forEachTile(1, (x, y, i) => {
      // Recessed glazing behind square granite columns, like Snell's entrances.
      p.fill("frame", "#4c5258", x + 20, y + 10, TILE - 20, TILE - 10);
      for (let u = 22; u < TILE; u += 26) p.glass(x + u, y + 14, 22, TILE - 18, r, [60, 84, 100]);
      if (i === 2) p.fill("frame", "#2f3438", x + 52, y + 40, 44, TILE - 40);  // doors
    });
  },
  glass(ctx, p, r) {
    forEachTile(1, (x, y, i) => {
      p.glass(x, y, TILE, TILE, r, [60, 84, 98]);
      p.fill("frame", "#b7c0c6", x, y, 4, TILE);
      p.fill("frame", "#b7c0c6", x, y + 30, TILE, 3);
      if (i === 2) p.fill("frame", "#3a4248", x + 44, y + 34, 40, TILE - 34);  // door
    });
  },
};

function forEachTile(floors, draw) {
  for (let f = 0; f < floors; f++) {
    for (let b = 0; b < BAYS; b++) draw(b * TILE, f * TILE, b, f);
  }
}

function paint(drawer, floors, seed, mode) {
  const canvas = document.createElement("canvas");
  canvas.width = BAYS * TILE;
  canvas.height = floors * TILE;
  const ctx = canvas.getContext("2d");
  drawer(ctx, painter(ctx, mode), rng(seed), mode);
  return canvas;
}

function texture(canvas, renderer, srgb) {
  const t = new THREE.CanvasTexture(canvas);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = renderer.capabilities.getMaxAnisotropy();
  return t;
}

function facadeMaterial(drawer, floors, seed, renderer, metalness) {
  const color = paint(drawer, floors, seed, "color");
  const rough = paint(drawer, floors, seed, "rough");
  return new THREE.MeshStandardMaterial({
    map: texture(color, renderer, true),
    roughnessMap: texture(rough, renderer, false),
    roughness: 1,
    metalness,
    vertexColors: true,
    envMapIntensity: metalness > 0.2 ? 1.0 : 0.35,  // sky reflections strong on glass, faint on masonry
  });
}

function gravel(renderer, base) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext("2d");
  const p = painter(ctx, "color");
  p.fill("wall", `rgb(${base.join(",")})`, 0, 0, 128, 128);
  p.noise("wall", base, 26, rng(7), 2);
  const t = texture(canvas, renderer, true);
  t.repeat.set(1 / 12, 1 / 12);  // one tile per 12 m of roof
  return t;
}

// Real roofs are flat membrane or gravel in greys; a slight difference by
// building type keeps neighbours apart from above.
const ROOF_COLORS = {
  brick: [148, 143, 136],
  limestone: [160, 157, 150],
  concrete: [172, 168, 160],
  glass: [140, 144, 146],
  quad: [128, 130, 130],
  granite: [178, 178, 174],
};

export function makeMaterials(renderer) {
  const walls = {};
  for (const type of FACADE_TYPES) {
    const metal = type === "glass" ? 0.35 : 0.05;
    for (let v = 0; v < VARIANTS; v++) {
      walls[`${type}:${v}`] = facadeMaterial((c, p, r) => UPPER[type](c, p, r, v), UPPER_FLOORS, 101 + v, renderer, metal);
    }
    walls[`${type}:ground`] = facadeMaterial((c, p, r) => GROUND[type](c, p, r), 1, 77, renderer, metal);
  }
  return {
    walls,
    roof: new THREE.MeshStandardMaterial({ map: gravel(renderer, [168, 162, 152]), roughness: 0.95, envMapIntensity: 0.3 }),
    roofs: Object.fromEntries(Object.entries(ROOF_COLORS).map(([type, rgb]) =>
      [type, new THREE.MeshStandardMaterial({ map: gravel(renderer, rgb), roughness: 0.9, envMapIntensity: 0.3 })])),
    trim: new THREE.MeshStandardMaterial({ color: "#f3eee3", roughness: 0.7, envMapIntensity: 0.3 }),  // white cornice
    // The quad buildings have a thin dark metal cornice (see the photos of Ell and Dodge).
    trims: { quad: new THREE.MeshStandardMaterial({ color: "#3d4447", roughness: 0.5, metalness: 0.4, envMapIntensity: 0.5 }) },
    unit: new THREE.MeshStandardMaterial({ color: "#c4c3be", roughness: 0.6, metalness: 0.3, envMapIntensity: 0.5 }),
    // Buildings outside the campus: plain soft shapes, so Northeastern stands out.
    background: new THREE.MeshStandardMaterial({ color: "#d8d2c5", roughness: 0.95, envMapIntensity: 0.2 }),
    backgroundRoof: new THREE.MeshStandardMaterial({ color: "#c9c3b6", roughness: 0.95, envMapIntensity: 0.2 }),
  };
}

// ---- geometry ----------------------------------------------------------------

// Walls of a counter-clockwise ring from `base` up `height` meters, facing out.
// One texture repeat covers `bays` bays and `floors` floors.
export function wallGeometry(ring, height, base = 0, bays = BAYS, floors = UPPER_FLOORS, tint = null) {
  const positions = [], uvs = [];
  let along = 0;
  const spanU = bays * BAY, spanV = floors * FLOOR;
  for (let i = 0; i < ring.length; i++) {
    const [ax, ay] = ring[i];
    const [bx, by] = ring[(i + 1) % ring.length];
    const len = Math.hypot(bx - ax, by - ay);
    if (len < 1e-6) continue;
    const u0 = along / spanU, u1 = (along + len) / spanU;
    const v0 = 0, v1 = height / spanV;
    const A0 = [ax, base, -ay], B0 = [bx, base, -by], B1 = [bx, base + height, -by], A1 = [ax, base + height, -ay];
    positions.push(...A0, ...B0, ...B1, ...A0, ...B1, ...A1);
    uvs.push(u0, v0, u1, v0, u1, v1, u0, v0, u1, v1, u0, v1);
    along += len;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  const t = tint ?? [1, 1, 1];
  g.setAttribute("color", new THREE.Float32BufferAttribute(new Array(positions.length / 3).fill(t).flat(), 3));
  g.computeVertexNormals();
  return g;
}

function shapeOf(ring) {
  return new THREE.Shape(ring.map(([x, y]) => new THREE.Vector2(x, y)));
}

export function roofGeometry(ring, height) {
  const g = new THREE.ShapeGeometry(shapeOf(ring));
  // ShapeGeometry UVs are in meters, which the gravel texture's repeat expects.
  g.rotateX(-Math.PI / 2);
  g.translate(0, height, 0);
  return g;
}

function parapetGeometry([outer, inner], height) {
  const shape = shapeOf(outer);
  shape.holes.push(new THREE.Path(inner.map(([x, y]) => new THREE.Vector2(x, y))));
  const g = new THREE.ExtrudeGeometry(shape, { depth: PARAPET_HEIGHT, bevelEnabled: false });
  g.rotateX(-Math.PI / 2);
  g.translate(0, height, 0);
  return g;
}

function unitGeometry([x, y, w, d, h], roofHeight) {
  const g = new THREE.BoxGeometry(w, h, d);
  g.translate(x, roofHeight + h / 2, -y);
  return g;
}

const KEEP = ["position", "normal", "uv", "color"];
function merged(geometries, material) {
  const usable = geometries.filter((g) => g.attributes.position.count > 0);
  if (!usable.length) return null;
  // Box and extruded geometry are indexed, walls and roofs are not;
  // mergeGeometries needs them all alike.
  const flat = usable.map((g) => {
    const out = g.index ? g.toNonIndexed() : g;
    for (const name of Object.keys(out.attributes)) if (!KEEP.includes(name)) out.deleteAttribute(name);
    if (!out.attributes.uv) out.setAttribute("uv", new THREE.Float32BufferAttribute(new Float32Array(out.attributes.position.count * 2), 2));
    return out;
  });
  const mesh = new THREE.Mesh(mergeGeometries(flat), material);
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}

// The parts of one building, each tagged with the material it uses.
function buildingParts(b) {
  const r = rng(seedOf(b.outline));
  const variant = b.variant ?? Math.floor(r() * VARIANTS);  // fixed from photos when known
  const shade = 0.88 + r() * 0.2;                       // slight colour difference between buildings
  const tint = [shade * (0.98 + r() * 0.04), shade, shade * (0.97 + r() * 0.04)];
  const parts = [];
  const groundHeight = Math.min(FLOOR, b.height);
  parts.push([`${b.facade}:ground`, wallGeometry(b.outline, groundHeight, 0, BAYS, 1, tint)]);
  if (b.height > FLOOR) {
    parts.push([`${b.facade}:${variant}`, wallGeometry(b.outline, b.height - FLOOR, FLOOR, BAYS, UPPER_FLOORS, tint)]);
  }
  parts.push([b.id === null ? "roof" : `roof:${b.facade}`, roofGeometry(b.outline, b.height)]);
  if (b.parapet) parts.push([b.id === null ? "trim" : `trim:${b.facade}`, parapetGeometry(b.parapet, b.height)]);
  // Campus roofs stay clear: their names are painted there (see campus.js).
  if (b.id === null) for (const u of b.units) parts.push(["unit", unitGeometry(u, b.height)]);
  return parts;
}

// Builds every building. Background buildings are merged by material for
// speed; each campus building is its own group so it can be clicked.
export function addBuildings(scene, buildings, materials) {
  const byMaterial = new Map();
  const pickables = [];
  const heightOf = new Map();
  const materialFor = (key, campus) =>
    key === "background:wall" ? materials.background
      : key === "background:roof" ? materials.backgroundRoof
      : key.startsWith("roof:") ? materials.roofs[key.slice(5)] ?? materials.roof
      : key === "roof" ? materials.roof
      : key.startsWith("trim:") ? materials.trims[key.slice(5)] ?? materials.trim
      : key === "trim" ? materials.trim
        : key === "unit" ? materials.unit
          : materials.walls[key];

  for (const b of buildings) {
    if (b.outline.length < 3) continue;
    const parts = buildingParts(b);
    if (b.id === null) {
      // Outside the campus: walls and roof only, no facade detail or rooftop units.
      for (const [key, g] of parts) {
        if (key === "trim" || key === "unit") continue;
        const plain = key === "roof" ? "background:roof" : "background:wall";
        if (!byMaterial.has(plain)) byMaterial.set(plain, []);
        byMaterial.get(plain).push(g);
      }
      continue;
    }
    const group = new THREE.Group();
    const grouped = new Map();
    for (const [key, g] of parts) {
      if (!grouped.has(key)) grouped.set(key, []);
      grouped.get(key).push(g);
    }
    for (const [key, geometries] of grouped) {
      const mesh = merged(geometries, materialFor(key, true));
      mesh.userData.buildingId = b.id;
      group.add(mesh);
      pickables.push(mesh);
    }
    scene.add(group);
    heightOf.set(b.id, b.height);
  }

  for (const [key, geometries] of byMaterial) {
    const mesh = merged(geometries, materialFor(key, false));
    if (mesh) scene.add(mesh);
  }
  return { pickables, heightOf };
}
