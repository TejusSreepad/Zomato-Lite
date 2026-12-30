const tokens = s => String(s || '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);

function distance(a, b) {
  if (Math.abs(a.length - b.length) > 3) return 99;
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev.splice(0, prev.length, ...cur);
  }
  return prev[b.length];
}

function matchToken(tok, hayTokens, hayText) {
  if (hayTokens.includes(tok)) return 30;
  if (hayTokens.some(t => t.startsWith(tok))) return 22;
  if (hayText.includes(tok)) return 14;
  let best = 99;
  for (const t of hayTokens) if (Math.abs(t.length - tok.length) <= 2) best = Math.min(best, distance(tok, t));
  const allowed = tok.length >= 7 ? 2 : tok.length >= 4 ? 1 : 0;
  if (best <= allowed) return 16 - best * 4;
  return 0;
}

// Typo-tolerant search over name, area, cuisine and dish tags.
function rankRestaurants(rows, query) {
  const q = String(query || '').trim().toLowerCase();
  if (!q) return rows;
  const qTokens = tokens(q);
  if (!qTokens.length) return rows;
  const scored = [];
  for (const r of rows) {
    const name = String(r.name || '').toLowerCase();
    const text = [name, r.area, r.cuisine, ...(r.dishes || [])].filter(Boolean).join(' ').toLowerCase();
    const hayTokens = tokens(text);
    let score = 0;
    if (name.includes(q)) score += 60;
    else if (text.includes(q)) score += 40;
    for (const tok of qTokens) score += matchToken(tok, hayTokens, text);
    if (score > 0) scored.push({ r, score });
  }
  scored.sort((a, b) => b.score - a.score || a.r.name.localeCompare(b.r.name));
  return scored.slice(0, 50).map(x => x.r);
}

module.exports = { rankRestaurants };
