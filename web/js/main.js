// Scene, camera and controls for the 3D campus.

import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { CSS2DRenderer } from "three/addons/renderers/CSS2DRenderer.js";
import { Sky } from "three/addons/objects/Sky.js";
import { buildCampus, toScene } from "./campus.js";
import { setupUI } from "./ui.js";
import { checkServer } from "./api.js";
import { createWalkMode } from "./walkmode.js";
import { createJoystick } from "./joystick.js";
import { headingOf, moveDelta, WALK_SPEED } from "./walk.js";

window.campusStarted = true;  // tells the fallback message in index.html not to show

const container = document.getElementById("scene");
const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;  // film-like response to bright sun
renderer.toneMappingExposure = 0.62;  // bright, sunny campus look
container.append(renderer.domElement);

const labelRenderer = new CSS2DRenderer();
labelRenderer.domElement.style.position = "absolute";
labelRenderer.domElement.style.inset = "0";
labelRenderer.domElement.style.pointerEvents = "none";
container.append(labelRenderer.domElement);

const scene = new THREE.Scene();
// Daytime sky. The 3D scene stays in daylight in both page themes; only the
// panel follows light and dark mode.
// Compass bearing: 0 = north, 90 = east. North is -z in the scene, east +x,
// and Three.js measures its angle from +z, hence 180 - bearing.
const SUN_ELEVATION = 38, SUN_BEARING = 205;  // degrees; mid-afternoon, south-south-west
const sunDir = new THREE.Vector3().setFromSphericalCoords(
  1, THREE.MathUtils.degToRad(90 - SUN_ELEVATION), THREE.MathUtils.degToRad(180 - SUN_BEARING));
const sky = new Sky();
sky.scale.setScalar(9000);
sky.material.uniforms.turbidity.value = 1.6;  // clear air
sky.material.uniforms.rayleigh.value = 2.2;   // deeper blue
sky.material.uniforms.mieCoefficient.value = 0.004;
sky.material.uniforms.mieDirectionalG.value = 0.8;
sky.material.uniforms.sunPosition.value.copy(sunDir);
scene.add(sky);
// Reflections on glass and windows come from the same sky.
const pmrem = new THREE.PMREMGenerator(renderer);
const skyScene = new THREE.Scene();
skyScene.add(sky.clone());
scene.environment = pmrem.fromScene(skyScene).texture;
scene.add(new THREE.HemisphereLight(0xd8e8ff, 0x6f8f4a, 0.6));  // sky blue above, grass green bounce below
const sun = new THREE.DirectionalLight(0xfff0d6, 3.0);
sun.castShadow = true;
sun.shadow.mapSize.set(4096, 4096);
sun.shadow.bias = -0.0005;
Object.assign(sun.shadow.camera, { left: -900, right: 900, top: 900, bottom: -900, near: 10, far: 2500 });
scene.add(sun, sun.target);

const camera = new THREE.PerspectiveCamera(45, 1, 1, 20000);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.minDistance = 50;
controls.maxDistance = 1500;
controls.maxPolarAngle = Math.PI / 2 - 0.08;  // never under the ground

function applyTheme() {
  scene.fog = new THREE.Fog(0xcfe3f5, 2200, 6500);  // only a faint blue haze far away
}
applyTheme();

function resize() {
  const w = container.clientWidth, h = container.clientHeight;
  renderer.setSize(w, h);
  labelRenderer.setSize(w, h);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
window.addEventListener("resize", resize);
resize();

// Smooth camera move to look at a campus point.
let flight = null;
let walk = null;
const joystick = createJoystick(document.getElementById("joystick"));
const PAN_RATE = 0.9;  // overview pan: share of the viewing distance per second at full push

// In the overview the joystick slides the map along the ground, relative to
// the way the camera faces, faster when zoomed out.
const panDir = new THREE.Vector3();
function panWithJoystick(dt) {
  if (!joystick.active || (!joystick.forward && !joystick.right)) return;
  camera.getWorldDirection(panDir);
  const yaw = headingOf(panDir.x, panDir.z);
  const scale = (camera.position.distanceTo(controls.target) * PAN_RATE) / WALK_SPEED;
  const [dx, dy] = moveDelta(yaw, { forward: joystick.forward, right: joystick.right, run: false }, dt * scale);
  const move = new THREE.Vector3(dx, 0, -dy);
  camera.position.add(move);
  controls.target.add(move);
}
let walkLabels = null;
let ui = null;
const guideDir = new THREE.Vector3();
let tour = null;

// ---- compass and full screen ---------------------------------------------------
// The needle always points to campus north on screen; a click turns the view
// to look north (from the south of the current centre).
const compassNeedle = document.querySelector("#compass .needle");
const viewDir = new THREE.Vector3();
function updateCompass() {
  camera.getWorldDirection(viewDir);
  const bearing = Math.atan2(viewDir.x, -viewDir.z);  // 0 = facing north, positive = east
  compassNeedle.style.transform = `rotate(${-bearing}rad)`;
}
document.getElementById("compass").addEventListener("click", () => {
  if (walk?.active) return;
  const offset = camera.position.clone().sub(controls.target);
  const flat = Math.hypot(offset.x, offset.z);
  flight = {
    duration: 700,
    t0: performance.now(),
    fromTarget: controls.target.clone(),
    fromPos: camera.position.clone(),
    toTarget: controls.target.clone(),
    toPos: controls.target.clone().add(new THREE.Vector3(0, offset.y, flat)),
  };
});
const fullscreenButton = document.getElementById("fullscreen");
if (!document.fullscreenEnabled) fullscreenButton.hidden = true;  // e.g. iPhone Safari
fullscreenButton.addEventListener("click", () => {
  if (document.fullscreenElement) document.exitFullscreen();
  else document.documentElement.requestFullscreen().catch(() => {});
});

// Slow turn around the current building during the Grand Tour.
const UP = new THREE.Vector3(0, 1, 0);
function orbitTarget(dt) {
  const offset = camera.position.clone().sub(controls.target).applyAxisAngle(UP, dt * 0.16);
  camera.position.copy(controls.target).add(offset);
}
let lastFrame = null;
function flyTo(x, y, height, duration = 700, offset = new THREE.Vector3(-120, 160, 160)) {
  const target = toScene(x, y, height / 2);
  flight = {
    duration,
    t0: performance.now(),
    fromTarget: controls.target.clone(),
    fromPos: camera.position.clone(),
    toTarget: target,
    toPos: target.clone().add(offset),
  };
}

function animate(now) {
  const dt = lastFrame === null ? 0 : Math.min(0.1, (now - lastFrame) / 1000);
  lastFrame = now;
  if (walk?.active) {
    walk.update(dt);
    walkLabels?.(walk.position);
    camera.getWorldDirection(guideDir);
    ui?.walkGuide(walk.position, headingOf(guideDir.x, guideDir.z));
  } else if (flight) {
    const t = Math.min(1, (now - flight.t0) / (flight.duration ?? 700));
    const k = t * t * (3 - 2 * t);
    controls.target.lerpVectors(flight.fromTarget, flight.toTarget, k);
    camera.position.lerpVectors(flight.fromPos, flight.toPos, k);
    if (t === 1) flight = null;
  }
  if (!walk?.active) {
    if (tour?.active && !flight) orbitTarget(dt);
    panWithJoystick(dt);
    controls.update();
  }
  updateCompass();
  renderer.render(scene, camera);
  labelRenderer.render(scene, camera);
  requestAnimationFrame(animate);
}

async function start() {
  const campus = await (await fetch("assets/campus.json")).json();
  // Trees are scenery: the map still works if they fail to load.
  const trees = await fetch("assets/trees.json").then((r) => (r.ok ? r.json() : [])).catch(() => []);
  // Drawn pathways: the ones recorded with stairs get a 3D staircase.
  const paths = await fetch("assets/paths.json").then((r) => (r.ok ? r.json() : [])).catch(() => []);
  const campusView = buildCampus(scene, campus, renderer, trees, paths);
  sun.target.position.copy(campusView.center);
  sun.position.copy(campusView.center).addScaledVector(sunDir, 1200);

  // Start looking at the middle of the dataset buildings from the south-west.
  const xs = campus.markers.map((m) => m.x), ys = campus.markers.map((m) => m.y);
  const mid = toScene((Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2);
  controls.target.copy(mid);
  camera.position.copy(mid).add(new THREE.Vector3(-380, 520, 520));
  controls.update();  // aim the camera now, not only once the render loop starts

  ui = setupUI({ scene, markers: campus.markers, campusView, flyTo });
  // For close-up checks: http://localhost:8000/?debug exposes the camera.
  if (new URLSearchParams(location.search).has("debug")) window.campusDebug = { camera, controls, campus, THREE };

  // Walk mode starts at the From building (or Snell Library) facing To.
  walk = createWalkMode({ camera, controls, canvas: renderer.domElement, buildings: campus.buildings, trees, joystick, ui });
  const markerById = new Map(campus.markers.map((m) => [m.id, m]));
  walkLabels = (position) => ui.nearLabels(position);
  function startWalk() {
    flight = null;
    const { from, to } = ui.selected();
    const start = markerById.get(from ?? 0);
    const goal = to === null ? null : markerById.get(to);
    const facing = goal ? Math.atan2(goal.y - start.y, goal.x - start.x) : undefined;
    // With From and To chosen, walking comes with directions: find the route
    // first if it is not already on the map.
    if (from !== null && to !== null && from !== to && !ui.hasRouteTo(from, to)) ui.findRoute();
    walk.enter(start.x, start.y, facing);
  }
  document.getElementById("walk").addEventListener("click", startWalk);
  document.getElementById("walk-toggle").addEventListener("click", () => (walk.active ? walk.exit() : startWalk()));

  // Click a red campus building to pick it. A drag is not a click.
  const raycaster = new THREE.Raycaster();
  let down = null;
  renderer.domElement.addEventListener("pointerdown", (e) => { down = [e.clientX, e.clientY]; });
  renderer.domElement.addEventListener("pointerup", (e) => {
    if (walk.active) return;  // in walk mode a drag looks around
    if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 5) return;
    const rect = renderer.domElement.getBoundingClientRect();
    const pointer = new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1,
                                      -((e.clientY - rect.top) / rect.height) * 2 + 1);
    controls.update();  // the render loop may not have run yet (e.g. hidden tab)
    camera.updateMatrixWorld();
    raycaster.setFromCamera(pointer, camera);
    const hit = raycaster.intersectObjects(campusView.pickables)[0];
    if (hit) ui.pick(hit.object.userData.buildingId);
  });

  tour = setupTour(campus.markers, campusView);
  renderer.domElement.addEventListener("pointerdown", () => tour.stop());
  document.getElementById("walk").addEventListener("click", () => tour.stop());
  document.getElementById("walk-toggle").addEventListener("click", () => tour.stop());

  window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
    applyTheme();
    campusView.applyTheme();
    ui.applyTheme();
  });

  const online = await checkServer();
  document.getElementById("offline").hidden = online;
  requestAnimationFrame(animate);
}

// ---- Grand Tour ----------------------------------------------------------------
// Flies from building to building (Snell Library first, then always the
// nearest one not yet visited), circling each for a few seconds with its name
// on screen. Any click on the map, Esc or the button stops it.
const TOUR_FLIGHT = 1600, TOUR_STAY = 6000;  // milliseconds

function tourOrder(markers) {
  const left = [...markers];
  const start = left.findIndex((m) => m.code === "SL");
  const order = left.splice(Math.max(0, start), 1);
  while (left.length) {
    const last = order[order.length - 1];
    let best = 0;
    left.forEach((m, i) => {
      if (Math.hypot(m.x - last.x, m.y - last.y) < Math.hypot(left[best].x - last.x, left[best].y - last.y)) best = i;
    });
    order.push(left.splice(best, 1)[0]);
  }
  return order;
}

function setupTour(markers, campusView) {
  const button = document.getElementById("tour");
  const caption = document.getElementById("tour-caption");
  const stops = tourOrder(markers);
  let active = false, index = 0, timer = null;

  function show(m, k) {
    const name = document.createElement("strong");
    name.textContent = m.name;
    const where = document.createElement("span");
    where.textContent = `Stop ${k + 1} of ${stops.length}`;
    caption.replaceChildren(name, where);
    caption.hidden = false;
  }
  function next() {
    if (!active) return;
    const k = index % stops.length;
    const m = stops[k];
    flyTo(m.x, m.y, campusView.heightOf.get(m.id) ?? 12, TOUR_FLIGHT);
    show(m, k);
    index++;
    timer = setTimeout(next, TOUR_FLIGHT + TOUR_STAY);
  }
  function stop() {
    if (!active) return;
    active = false;
    clearTimeout(timer);
    caption.hidden = true;
    button.textContent = "Grand Tour";
    button.classList.remove("on");
  }
  button.addEventListener("click", () => {
    if (active) return stop();
    active = true;
    index = 0;
    button.textContent = "Stop tour";
    button.classList.add("on");
    next();
  });
  window.addEventListener("keydown", (e) => { if (e.key === "Escape") stop(); });
  return { stop, get active() { return active; } };
}

start().catch((err) => {
  document.getElementById("route").innerHTML =
    `<p class="note">The map could not load: ${err.message}</p>`;
  console.error(err);
});
