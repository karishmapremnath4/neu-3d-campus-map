// Walk mode: eye-level camera, keyboard, drag to look, and the shared on-screen joystick.

import * as THREE from "three";
import { buildIndex, findFreeSpot, moveDelta, openHeading, step, EYE_HEIGHT, RADIUS } from "./walk.js";

const LOOK_SPEED = 0.005;        // radians per pixel dragged
const MAX_PITCH = 1.3;           // radians, about 75 degrees up or down
const START_CLEARANCE = 4;       // m of open ground around the start spot, so you do not start nose to a wall
const KEYS = {
  KeyW: ["forward", 1], ArrowUp: ["forward", 1],
  KeyS: ["forward", -1], ArrowDown: ["forward", -1],
  KeyD: ["right", 1], ArrowRight: ["right", 1],
  KeyA: ["right", -1], ArrowLeft: ["right", -1],
};

const TRUNK_RADIUS = 0.35;       // m; trees are solid where the trunk is

export function createWalkMode({ camera, controls, canvas, buildings, trees = [], joystick, ui }) {
  const index = buildIndex(buildings.filter((b) => b.outline.length >= 3).map((b) => b.outline),
                           undefined, trees.map(([x, y]) => [x, y, TRUNK_RADIUS]));
  const $ = (id) => document.getElementById(id);
  const held = new Set();
  let run = false;
  let pos = [0, 0], yaw = Math.PI / 2, pitch = 0;
  let active = false;

  function typing() {
    const el = document.activeElement;
    return el && ["INPUT", "SELECT", "TEXTAREA"].includes(el.tagName);
  }

  function enter(x, y, facing) {
    const spot = findFreeSpot(index, x, y, START_CLEARANCE) ?? findFreeSpot(index, x, y, RADIUS);
    if (!spot) return;
    pos = spot;
    yaw = openHeading(index, spot[0], spot[1], facing ?? Math.PI / 2);
    pitch = 0;
    active = true;
    held.clear();
    controls.enabled = false;
    camera.near = 0.1;
    camera.updateProjectionMatrix();
    document.body.classList.add("walking");
    $("walk-toggle").textContent = "Exit walk";
    $("walk-hud").hidden = false;
    ui.setWalking(true);
    canvas.focus?.();
  }

  function exit() {
    if (!active) return;
    active = false;
    controls.enabled = true;
    camera.near = 1;
    camera.updateProjectionMatrix();
    const here = new THREE.Vector3(pos[0], 0, -pos[1]);
    controls.target.copy(here);
    camera.position.copy(here).add(new THREE.Vector3(-120, 160, 160));
    controls.update();
    document.body.classList.remove("walking");
    $("walk-toggle").textContent = "Walk mode";
    $("walk-hud").hidden = true;
    ui.setWalking(false);
  }

  function update(dt) {
    if (!active) return;
    let forward = joystick.forward, right = joystick.right;
    for (const code of held) {
      const [axis, sign] = KEYS[code];
      if (axis === "forward") forward += sign; else right += sign;
    }
    pos = step(index, pos, moveDelta(yaw, { forward, right, run }, dt), RADIUS);
    camera.position.set(pos[0], EYE_HEIGHT, -pos[1]);
    const dir = new THREE.Vector3(Math.cos(yaw) * Math.cos(pitch), Math.sin(pitch),
                                  -Math.sin(yaw) * Math.cos(pitch));
    camera.lookAt(camera.position.clone().add(dir));
  }

  // Keyboard
  window.addEventListener("keydown", (e) => {
    if (!active || typing()) return;
    if (e.code === "Escape") { exit(); return; }
    if (e.key === "Shift") run = true;
    if (KEYS[e.code]) { held.add(e.code); e.preventDefault(); }
  });
  window.addEventListener("keyup", (e) => {
    if (e.key === "Shift") run = false;
    held.delete(e.code);
  });
  window.addEventListener("blur", () => { held.clear(); run = false; });

  // Drag to look
  let drag = null;
  canvas.addEventListener("pointerdown", (e) => {
    if (!active) return;
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
    try { canvas.setPointerCapture(e.pointerId); } catch { /* still works without capture */ }
  });
  canvas.addEventListener("pointermove", (e) => {
    if (!active || !drag || e.pointerId !== drag.id) return;
    yaw -= (e.clientX - drag.x) * LOOK_SPEED;
    pitch = Math.max(-MAX_PITCH, Math.min(MAX_PITCH, pitch - (e.clientY - drag.y) * LOOK_SPEED));
    drag.x = e.clientX;
    drag.y = e.clientY;
  });
  const endDrag = (e) => { if (drag && e.pointerId === drag.id) drag = null; };
  canvas.addEventListener("pointerup", endDrag);
  canvas.addEventListener("pointercancel", endDrag);


  return {
    enter,
    exit,
    update,
    get active() { return active; },
    get position() { return pos; },
  };
}
