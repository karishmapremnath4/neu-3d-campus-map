// Route lookups. Uses the server when it is running; otherwise falls back to
// precomputed tables (one per route option), so the page works as a static site.

const TIMEOUT_MS = 2000;
let offline = location.protocol === "file:";
const demoTables = {};
const DEMO_FILES = { standard: "demo_routes.json", no_stairs: "demo_routes_no_stairs.json",
                     prefer_indoor: "demo_routes_prefer_indoor.json" };

export function isOffline() {
  return offline;
}

async function fetchWithTimeout(url) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    return await fetch(url, { signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
}

// Resolves to true when the server answers. Sets offline mode otherwise.
export async function checkServer() {
  if (offline) return false;
  try {
    const r = await fetchWithTimeout("api/buildings");
    if (r.ok) return true;
  } catch { /* fall through */ }
  offline = true;
  return false;
}

async function demoRoutes(mode) {
  if (!demoTables[mode]) demoTables[mode] = await (await fetch(`assets/${DEMO_FILES[mode]}`)).json();
  return demoTables[mode];
}

export async function getRoute(from, to, mode) {
  if (!offline) {
    try {
      const r = await fetchWithTimeout(`api/route?from=${from}&to=${to}&mode=${mode}`);
      if (r.ok) return { ...(await r.json()), offline: false };
    } catch { /* fall through to offline */ }
    offline = true;
  }
  if (from === to) {
    return { found: true, buildings: [from], distance: 0, polyline: [], segments: [], offline: true };
  }
  if (!DEMO_FILES[mode]) return { found: false, offlineModeUnavailable: true, offline: true };
  const route = (await demoRoutes(mode))[`${from}-${to}`];
  return route ? { ...route, offline: true } : { found: false, offline: true };
}
