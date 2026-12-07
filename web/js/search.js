// Building search: exact code, then code prefix, then name contains.
// Case and surrounding spaces are ignored. An empty query finds nothing.

export function findBuildings(query, markers) {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const exact = [], prefix = [], name = [];
  for (const m of markers) {
    const code = m.code.toLowerCase();
    if (code === q) exact.push(m);
    else if (code.startsWith(q)) prefix.push(m);
    else if (m.name.toLowerCase().includes(q)) name.push(m);
  }
  return [...exact, ...prefix, ...name];
}
