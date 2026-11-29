// Picks outfits that suit a day's weather and occasion. Pure functions, no React.
import { dressTemp, isWet } from './weather.js';

const pad = (n) => String(n).padStart(2, '0');
export const dayKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const addDays = (key, n) => { const [y, m, d] = key.split('-').map(Number); return dayKey(new Date(y, m - 1, d + n)); };
export const daysBetween = (a, b) => Math.round((Date.parse(b + 'T12:00:00') - Date.parse(a + 'T12:00:00')) / 86400000);
export function seasonOf(key) {
  const m = Number(key.slice(5, 7));
  return m >= 3 && m <= 5 ? 'spring' : m >= 6 && m <= 8 ? 'summer' : m >= 9 && m <= 11 ? 'fall' : 'winter';
}

// Comfortable "getting dressed" temperature for each warmth level of a piece (°F)
const WARMTH_TEMP = { 1: 85, 2: 75, 3: 63, 4: 52, 5: 38 };

/** The °F range an outfit suits: its own range if set, otherwise worked out from how warm its pieces are. */
export function lookRange(look, closetById) {
  if (look.tempMin != null || look.tempMax != null) return { min: look.tempMin ?? -40, max: look.tempMax ?? 120, set: true };
  const pieces = look.itemIds.map((id) => closetById[id]).filter(Boolean);
  if (!pieces.length) return null;
  // the warmest layer decides most of it
  const top = Math.max(...pieces.map((p) => p.warmth)), avg = pieces.reduce((s, p) => s + p.warmth, 0) / pieces.length;
  const center = WARMTH_TEMP[Math.round(top * 0.6 + avg * 0.4)] || 63;
  return { min: center - 10, max: center + 10, set: false };
}

/**
 * Scores every outfit for a day. weather may be null (no forecast yet); occasion may be ''.
 * Returns [{ look, score, reasons: [] }] best first.
 */
export function rankLooks(looks, { closetById, wear, date, weather, occasion }) {
  const season = seasonOf(date);
  const t = weather ? dressTemp(weather) : null;
  const wet = isWet(weather);
  const occ = (occasion || '').trim().toLowerCase();
  return looks.filter((l) => l.itemIds.some((id) => closetById[id])).map((look) => {
    let score = 0; const reasons = [];
    const range = lookRange(look, closetById);
    if (t != null && range) {
      if (t >= range.min && t <= range.max) { score += 3; reasons.push(`Right for ${t}°`); }
      else { const off = t < range.min ? range.min - t : t - range.max; score -= off / 4; if (off > 12) reasons.push(t < range.min ? 'Might be chilly' : 'Might be warm'); }
    }
    if (look.seasons.length) { if (look.seasons.includes(season)) score += 1; else score -= 1.5; }
    const pieces = look.itemIds.map((id) => closetById[id]).filter(Boolean);
    if (wet) {
      if (!look.rainOk || pieces.some((p) => !p.rainOk)) { score -= 3; reasons.push('Not great in rain'); }
      else { score += 0.5; reasons.push('Rain-friendly'); }
    }
    if (occ) {
      if (look.occasions.includes(occ)) { score += 2.5; reasons.push(`For ${occ}`); }
      else if (look.occasions.length) score -= 1.5;
    }
    const w = wear.looks[look.id];
    if (w && w.last && daysBetween(w.last, date) >= 0 && daysBetween(w.last, date) < 7) { score -= 2; reasons.push('Worn this week'); }
    else if (!w) score += 0.3;
    if (look.favorite) score += 0.5;
    return { look, score, reasons };
  }).sort((a, b) => b.score - a.score || a.look.name.localeCompare(b.look.name));
}
