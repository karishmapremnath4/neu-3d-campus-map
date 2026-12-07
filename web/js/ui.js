// Panel controls: search, From/To pickers, route drawing and messages.

import * as THREE from "three";
import { findBuildings } from "./search.js";
import { getRoute, isOffline } from "./api.js";
import { ribbon } from "./campus.js";

const WALK_SPEED = 1.4;  // m/s, for the time estimate
const ROUTE_WIDTH = 3;
const ROUTE_LIFT = 1.5;
const STAIRS_COLOR = "#e8902a";  // amber: the parts of a route with stairs
const DASH = 6, GAP = 4;  // meters, for tunnel and straight-line segments

const $ = (id) => document.getElementById(id);

// Cut a polyline into dash pieces.
function dashes(points) {
  const pieces = [];
  let current = [points[0]], drawn = 0, on = true;
  for (let i = 0; i < points.length - 1; i++) {
    let [ax, ay] = points[i];
    const [bx, by] = points[i + 1];
    let left = Math.hypot(bx - ax, by - ay);
    while (left > 0) {
      const room = (on ? DASH : GAP) - drawn;
      const step = Math.min(room, left);
      const t = step / Math.hypot(bx - ax, by - ay);
      const p = [ax + (bx - ax) * t, ay + (by - ay) * t];
      if (on) current.push(p);
      [ax, ay] = p;
      left -= step;
      drawn += step;
      if (drawn >= (on ? DASH : GAP) - 1e-9) {
        if (on && current.length > 1) pieces.push(current);
        on = !on;
        drawn = 0;
        current = [p];
      }
    }
  }
  if (on && current.length > 1) pieces.push(current);
  return pieces;
}

export function setupUI({ scene, markers, campusView, flyTo }) {
  const byId = new Map(markers.map((m) => [m.id, m]));
  const sorted = [...markers].sort((a, b) => a.name.localeCompare(b.name));
  const routeColor = () => getComputedStyle(document.documentElement).getPropertyValue("--route").trim();
  const routeMaterial = new THREE.MeshBasicMaterial({ color: routeColor() });
  // Tunnels run under buildings, so their dashes are drawn on top of everything.
  const hiddenMaterial = new THREE.MeshBasicMaterial({ color: routeColor(), depthTest: false,
                                                       transparent: true, opacity: 0.9 });
  // Stairs parts in amber, solid or dashed like the rest of the route.
  const stairsMaterial = new THREE.MeshBasicMaterial({ color: STAIRS_COLOR });
  const stairsHiddenMaterial = new THREE.MeshBasicMaterial({ color: STAIRS_COLOR, depthTest: false,
                                                             transparent: true, opacity: 0.9 });
  let routeGroup = null;
  let shownRoute = null;  // the route on screen, for "Show me where"
  let walking = false;
  const WALK_DROP = 1.3;  // while walking, lower the route from 1.5 m to 0.2 m above the ground

  for (const select of [$("from"), $("to")]) {
    select.append(new Option("Choose a building", ""));
    for (const m of sorted) select.append(new Option(m.name, m.id));
  }

  function highlightPicks() {
    const picked = new Set([$("from").value, $("to").value].filter(Boolean).map(Number));
    for (const [id, label] of campusView.labels) label.userData.setPicked(picked.has(id));
  }

  // Fill whichever of From and To is empty (From first).
  function pick(id) {
    if (!$("from").value) $("from").value = id;
    else if (!$("to").value && Number($("from").value) !== id) $("to").value = id;
    else $("to").value = id;
    highlightPicks();
  }

  function focusBuilding(id) {
    const m = byId.get(id);
    flyTo(m.x, m.y, campusView.heightOf.get(id) ?? 12);
    pick(id);
  }

  // Search
  $("search").addEventListener("input", () => {
    const list = $("results");
    list.replaceChildren();
    const q = $("search").value;
    if (!q.trim()) return;
    const found = findBuildings(q, markers).slice(0, 6);
    if (!found.length) {
      const li = document.createElement("li");
      li.className = "empty";
      li.textContent = "No building found";
      list.append(li);
      return;
    }
    for (const m of found) {
      const li = document.createElement("li");
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = m.name;  // codes still match when typed, but only names are shown
      button.addEventListener("click", () => {
        focusBuilding(m.id);
        $("search").value = "";
        list.replaceChildren();
      });
      li.append(button);
      list.append(li);
    }
  });
  $("search").addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      $("results").querySelector("button")?.click();
    }
  });

  function clearRoute() {
    if (routeGroup) {
      scene.remove(routeGroup);
      routeGroup.traverse((o) => o.geometry?.dispose());
      routeGroup = null;
    }
  }

  function drawRoute(route) {
    clearRoute();
    routeGroup = new THREE.Group();
    for (const seg of route.segments) {
      const hidden = seg.straight || seg.tunnel;
      const pieces = hidden ? dashes(seg.points) : [seg.points];
      for (const piece of pieces) {
        const material = seg.stairs ? (hidden ? stairsHiddenMaterial : stairsMaterial)
                                    : (hidden ? hiddenMaterial : routeMaterial);
        const mesh = new THREE.Mesh(ribbon(piece, ROUTE_WIDTH, ROUTE_LIFT), material);
        if (hidden) mesh.renderOrder = 10;
        routeGroup.add(mesh);
      }
    }
    routeGroup.position.y = walking ? -WALK_DROP : 0;
    scene.add(routeGroup);
  }

  function show(html) {
    $("route").innerHTML = html;
  }

  // ---- walking directions helpers -------------------------------------------
  const OFF_ROUTE = 20, ARRIVED = 12, LOOK_AHEAD = 12;  // meters
  let pathCache = null;
  // The route as one line in travel order, with the distance along it, scaled
  // so "meters left" matches the dataset distance rather than the drawn line.
  function routePath() {
    if (!shownRoute || shownRoute.buildings.length < 2) return null;
    if (pathCache?.route === shownRoute) return pathCache;
    const points = [], segOf = [], at = [0];
    shownRoute.segments.forEach((seg, k) => {
      seg.points.forEach((p, i) => {
        if (points.length && i === 0) return;                 // joint already added
        if (points.length) at.push(at.at(-1) + Math.hypot(p[0] - points.at(-1)[0], p[1] - points.at(-1)[1]));
        points.push(p);
        segOf.push(k);
      });
    });
    const total = at.at(-1) || 1;
    pathCache = { route: shownRoute, points, segOf, at, total, scale: shownRoute.distance / total };
    return pathCache;
  }
  function nearestOnPath(path, [x, y]) {
    let best = { dist: Infinity };
    for (let i = 0; i < path.points.length - 1; i++) {
      const [ax, ay] = path.points[i], [bx, by] = path.points[i + 1];
      const len2 = (bx - ax) ** 2 + (by - ay) ** 2 || 1;
      const t = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / len2));
      const px = ax + (bx - ax) * t, py = ay + (by - ay) * t;
      const dist = Math.hypot(x - px, y - py);
      if (dist < best.dist) {
        best = { dist, point: [px, py], at: path.at[i] + t * (path.at[i + 1] - path.at[i]), segment: path.segOf[i + 1] };
      }
    }
    return best;
  }
  function pointAt(path, d) {
    d = Math.min(d, path.total);
    for (let i = 0; i < path.points.length - 1; i++) {
      if (path.at[i + 1] >= d) {
        const t = (d - path.at[i]) / ((path.at[i + 1] - path.at[i]) || 1);
        const [ax, ay] = path.points[i], [bx, by] = path.points[i + 1];
        return [ax + (bx - ax) * t, ay + (by - ay) * t];
      }
    }
    return path.points.at(-1);
  }
  function setGuide(rel, step, next, left, arrived) {
    const box = $("walk-guide");
    box.classList.toggle("arrived", arrived);
    box.querySelector(".guide-arrow").style.transform = `rotate(${-rel}rad)`;
    $("guide-step").textContent = step;
    $("guide-next").textContent = next;
    $("guide-left").textContent = left;
  }

  // Does the route have stairs, where, and what does avoiding them cost?
  // Only what the dataset records: building entrance steps are not in it.
  function stairsSummary(route, mode, escape) {
    const name = (id) => escape(byId.get(id).name);
    if (mode === "no_stairs") return `<p class="stairs ok">Step-free: this route avoids all recorded stairs.</p>`;
    const stairs = route.stairs ?? { count: 0, between: [] };
    if (!stairs.count) return `<p class="stairs ok">No stairs recorded on this route.</p>`;
    const where = stairs.between.map(([a, b]) => `${name(a)} and ${name(b)}`).join("; ");
    let alternative = `<p class="note">There is no step-free route between these buildings in the dataset.</p>`;
    if (route.step_free?.found) {
      const extra = Math.round(route.step_free.distance - route.distance);
      alternative = `<p class="note">Step-free route: ${Math.round(route.step_free.distance)} m
        (${extra > 0 ? `${extra} m longer` : "same length"}).
        <button type="button" class="link" id="step-free">Show step-free route</button></p>`;
    }
    return `<p class="stairs warn">Has stairs: ${stairs.count === 1 ? "1 part" : `${stairs.count} parts`},
      between ${where} (amber on the map).
      <button type="button" class="link" id="stairs-where">Show me where</button></p>${alternative}`;
  }

  // "Show step-free route" re-runs the search with the No stairs option.
  $("route").addEventListener("click", (e) => {
    if (e.target.id === "stairs-where" && shownRoute) {
      // Fly to the 3D staircase on the first part with stairs and light it up.
      const seg = shownRoute.segments.find((s) => s.stairs);
      const spot = campusView.stairs.find((p) => p.kind === "path" &&
        ((p.from === seg.from && p.to === seg.to) || (p.from === seg.to && p.to === seg.from)));
      const [x, y] = spot ? [spot.x, spot.y] : seg.points[Math.floor(seg.points.length / 2)];
      flyTo(x, y, 2, 900, new THREE.Vector3(-18, 14, 22));  // close enough to see each step
      setStairs(true);
      return;
    }
    if (e.target.id !== "step-free") return;
    $("mode").value = "no_stairs";
    $("route-form").requestSubmit();
  });

  $("route-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const from = $("from").value, to = $("to").value;
    if (!from || !to) {
      show(`<p class="note">Choose both From and To.</p>`);
      return;
    }
    const route = await getRoute(Number(from), Number(to), $("mode").value);
    $("offline").hidden = !isOffline();
    clearRoute();
    if (route.offlineModeUnavailable) {
      show(`<p class="note">Offline demo has standard routes only</p>`);
      return;
    }
    if (!route.found) {
      show(`<p class="note">No route with these options</p>`);
      return;
    }
    if (route.buildings.length === 1) {
      show(`<p class="note">You are already there</p>`);
      return;
    }
    drawRoute(route);
    shownRoute = route;
    const minutes = Math.max(1, Math.round(route.distance / WALK_SPEED / 60));
    const escape = (text) => text.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
    const stops = route.buildings.map((id) => escape(byId.get(id).name)).join(" &rarr; ");
    const stairsNote = stairsSummary(route, $("mode").value, escape);
    const tunnels = route.segments.some((s) => s.tunnel);
    const approximate = route.segments.some((s) => s.straight && !s.tunnel);
    show(`<div class="distance">${Math.round(route.distance)} m &middot; about ${minutes} min</div>
          <div class="stops">${stops}</div>
          ${stairsNote}
          ${tunnels ? `<p class="note">Dashed parts go through the tunnels.</p>` : ""}
          ${approximate ? `<p class="note">Some dashed parts have no mapped walkway yet, so they are drawn straight. The distance is still the measured one.</p>` : ""}`);
  });

  $("clear").addEventListener("click", () => {
    $("from").value = "";
    $("to").value = "";
    clearRoute();
    show("");
    highlightPicks();
  });
  $("from").addEventListener("change", highlightPicks);
  $("to").addEventListener("change", highlightPicks);

  // ---- Stairs ---------------------------------------------------------------
  // The stairs are part of the 3D model (entrance steps, and a staircase on
  // each pathway the dataset records with stairs). The Stairs button lights
  // them up in amber so they stand out; nothing is added as a label.
  let stairsOn = false;
  const stairsLook = campusView.stairsMaterial;
  const granite = stairsLook.color.clone();
  function setStairs(on) {
    stairsOn = on;
    stairsLook.color.set(on ? STAIRS_COLOR : granite);
    stairsLook.emissive.set(on ? "#7a3d00" : "#000000");
    $("stairs").setAttribute("aria-pressed", String(on));
  }
  $("stairs").addEventListener("click", () => setStairs(!stairsOn));

  let labelsOn = true;
  $("labels").addEventListener("click", () => {
    labelsOn = !labelsOn;
    for (const label of campusView.labels.values()) label.visible = labelsOn;
    $("labels").setAttribute("aria-pressed", String(labelsOn));
  });

  return {
    pick: focusBuilding,
    selected() {
      return { from: $("from").value === "" ? null : Number($("from").value),
               to: $("to").value === "" ? null : Number($("to").value) };
    },
    // Walking directions: an arrow toward the next point on the route, the
    // next building, and the distance left. position is [x, y] in campus
    // meters, yaw the view direction (0 = east, counter-clockwise).
    walkGuide(position, yaw) {
      const box = $("walk-guide");
      const path = routePath();
      if (!walking || !path) { box.hidden = true; return; }
      box.hidden = false;
      const near = nearestOnPath(path, position);
      const offRoute = near.dist > OFF_ROUTE;
      const remaining = Math.max(0, (path.total - near.at) * path.scale);
      const end = path.points[path.points.length - 1];
      if (remaining < ARRIVED || Math.hypot(end[0] - position[0], end[1] - position[1]) < ARRIVED) {
        setGuide(0, `You have arrived at ${byId.get(shownRoute.buildings.at(-1)).name}`, "", "", true);
        return;
      }
      const target = offRoute ? near.point : pointAt(path, near.at + LOOK_AHEAD);
      const bearing = Math.atan2(target[1] - position[1], target[0] - position[0]);
      let rel = bearing - yaw;
      rel = Math.atan2(Math.sin(rel), Math.cos(rel));          // -PI..PI, positive = to the left
      const deg = Math.abs(rel) * 180 / Math.PI;
      const side = rel > 0 ? "left" : "right";
      const step = offRoute ? "Off the route: follow the arrow back"
        : deg < 25 ? "Go straight" : deg < 60 ? `Bear ${side}` : deg < 150 ? `Turn ${side}` : "Turn around";
      const seg = shownRoute.segments[near.segment];
      const next = `Toward ${byId.get(seg.to).name}${seg.stairs ? " (stairs on this part)" : ""}`;
      const minutes = Math.max(1, Math.round(remaining / WALK_SPEED / 60));
      setGuide(rel, step, next, `${Math.round(remaining)} m left, about ${minutes} min`, false);
    },
    hasRouteTo(from, to) {
      return !!shownRoute && shownRoute.buildings[0] === from && shownRoute.buildings.at(-1) === to;
    },
    findRoute() {
      $("route-form").requestSubmit();
    },
    setWalking(on) {
      walking = on;
      if (routeGroup) routeGroup.position.y = on ? -WALK_DROP : 0;
      if (!on) this.nearLabels(null);
    },
    // In walk mode, show only labels of buildings within `range` meters, so far
    // labels do not float over the walls in front of you. null shows them all.
    nearLabels(position, range = 150) {
      for (const [id, label] of campusView.labels) {
        const m = byId.get(id);
        label.visible = labelsOn && (!position || Math.hypot(m.x - position[0], m.y - position[1]) < range);
      }
    },
    applyTheme() {
      routeMaterial.color.set(routeColor());
      hiddenMaterial.color.set(routeColor());
    },
  };
}
