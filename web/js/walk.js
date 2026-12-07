// Walking on campus: movement from keys or joystick, and not walking through walls.
// Pure functions in campus meters (x east, y north) so they can be tested
// without a 3D scene.

export const WALK_SPEED = 4;   // m/s; brisker than real walking so the campus is not tedious
export const RUN_SPEED = 10;   // m/s with Shift
export const RADIUS = 0.4;     // m; how close you can get to a wall
export const EYE_HEIGHT = 1.7; // m
const CELL = 40;               // m; grid cell size for the wall lookup

// Grid of building outlines and tree trunks ([x, y, radius]) so a collision
// check only looks at nearby obstacles.
export function buildIndex(rings, cell = CELL, trunks = []) {
  const grid = new Map();
  const add = (key, entry) => {
    if (!grid.has(key)) grid.set(key, []);
    grid.get(key).push(entry);
  };
  for (const [x, y, r] of trunks) {
    const entry = { trunk: [x, y, r], minX: x - r, minY: y - r, maxX: x + r, maxY: y + r };
    for (let i = Math.floor((x - r - 1) / cell); i <= Math.floor((x + r + 1) / cell); i++) {
      for (let j = Math.floor((y - r - 1) / cell); j <= Math.floor((y + r + 1) / cell); j++) add(`${i},${j}`, entry);
    }
  }
  for (const ring of rings) {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const [x, y] of ring) {
      minX = Math.min(minX, x); maxX = Math.max(maxX, x);
      minY = Math.min(minY, y); maxY = Math.max(maxY, y);
    }
    const entry = { ring, minX, minY, maxX, maxY };
    for (let i = Math.floor((minX - 1) / cell); i <= Math.floor((maxX + 1) / cell); i++) {
      for (let j = Math.floor((minY - 1) / cell); j <= Math.floor((maxY + 1) / cell); j++) {
        add(`${i},${j}`, entry);
      }
    }
  }
  return { grid, cell };
}

function insideRing(ring, x, y) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function distanceToRing(ring, x, y) {
  let best = Infinity;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, ay] = ring[j], [bx, by] = ring[i];
    const dx = bx - ax, dy = by - ay;
    const len2 = dx * dx + dy * dy;
    const t = len2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / len2)) : 0;
    best = Math.min(best, Math.hypot(x - (ax + t * dx), y - (ay + t * dy)));
  }
  return best;
}

// True when a person of the given radius standing at (x, y) would overlap a building.
export function blocked(index, x, y, radius) {
  const key = `${Math.floor(x / index.cell)},${Math.floor(y / index.cell)}`;
  for (const e of index.grid.get(key) ?? []) {
    if (x < e.minX - radius || x > e.maxX + radius || y < e.minY - radius || y > e.maxY + radius) continue;
    if (e.trunk) {
      if (Math.hypot(x - e.trunk[0], y - e.trunk[1]) < e.trunk[2] + radius) return true;
      continue;
    }
    if (insideRing(e.ring, x, y) || distanceToRing(e.ring, x, y) < radius) return true;
  }
  return false;
}

// Movement for one frame. yaw is the heading: 0 = east, PI/2 = north.
// input.forward and input.right run from -1 to 1 (keys give whole steps,
// the joystick anything in between). Diagonals are not faster.
export function moveDelta(yaw, input, dt) {
  let f = input.forward, r = input.right;
  const mag = Math.hypot(f, r);
  if (mag === 0) return [0, 0];
  if (mag > 1) { f /= mag; r /= mag; }
  const speed = (input.run ? RUN_SPEED : WALK_SPEED) * dt;
  const cos = Math.cos(yaw), sin = Math.sin(yaw);
  // forward is (cos, sin); right is a quarter turn clockwise: (sin, -cos)
  return [(f * cos + r * sin) * speed, (f * sin - r * cos) * speed];
}

// Take a step, sliding along a wall instead of stopping dead when only one
// direction is blocked.
export function step(index, [x, y], [dx, dy], radius) {
  if (!blocked(index, x + dx, y + dy, radius)) return [x + dx, y + dy];
  if (dx && !blocked(index, x + dx, y, radius)) return [x + dx, y];
  if (dy && !blocked(index, x, y + dy, radius)) return [x, y + dy];
  return [x, y];
}

// Nearest open spot to (x, y), searching outwards, for starting a walk at a
// building whose point lies inside its outline. null if none within 80 m.
export function findFreeSpot(index, x, y, radius) {
  if (!blocked(index, x, y, radius)) return [x, y];
  for (let r = 1; r <= 80; r += 1) {
    const steps = Math.max(8, Math.round(r * 2));
    for (let k = 0; k < steps; k++) {
      const a = (k / steps) * Math.PI * 2;
      const px = x + r * Math.cos(a), py = y + r * Math.sin(a);
      if (!blocked(index, px, py, radius)) return [px, py];
    }
  }
  return null;
}

// How far you can see along a heading before a wall, up to `max` meters.
function clearDistance(index, x, y, heading, max) {
  for (let d = 1; d <= max; d++) {
    if (blocked(index, x + Math.cos(heading) * d, y + Math.sin(heading) * d, 0.1)) return d - 1;
  }
  return max;
}

// A starting heading: the preferred one if there are 25 m of open view along
// it, otherwise the most open direction, leaning toward the preferred one.
export function openHeading(index, x, y, preferred, max = 40) {
  if (clearDistance(index, x, y, preferred, max) >= 25) return preferred;
  let best = preferred, bestScore = -Infinity;
  for (let k = 0; k < 24; k++) {
    const h = preferred + (k / 24) * Math.PI * 2;
    const score = clearDistance(index, x, y, h, max) + 10 * Math.cos(h - preferred);
    if (score > bestScore) { bestScore = score; best = h; }
  }
  return best;
}

// Joystick knob offset in pixels (screen y grows downward) -> movement push.
// Returns forward/right from -1 to 1 plus the clamped knob position.
// Pushes under `dead` of the range are ignored, so a resting thumb does not drift.
export function stickVector(dx, dy, range, dead = 0.12) {
  const len = Math.hypot(dx, dy);
  if (len > range) { dx *= range / len; dy *= range / len; }
  const forward = -dy / range, right = dx / range;
  if (Math.hypot(forward, right) < dead) return { forward: 0, right: 0, knobX: dx, knobY: dy };
  return { forward, right, knobX: dx, knobY: dy };
}

// Campus heading (0 = east, PI/2 = north) of a Three.js direction (x, z),
// where north is -z.
export function headingOf(dirX, dirZ) {
  return Math.atan2(-dirZ, dirX);
}
