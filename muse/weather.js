// Weather for the Wardrobe, from Open-Meteo (free, no account, no key).
// The place is chosen by name in MUSE and remembered on this device only.

const PLACE_KEY = 'muse-weather-place';
const CACHE_KEY = 'muse-weather-cache';

export function getPlace() {
  try { const p = JSON.parse(localStorage.getItem(PLACE_KEY) || 'null'); return p && Number.isFinite(p.lat) && Number.isFinite(p.lon) ? p : null; } catch { return null; }
}
export function setPlace(p) {
  try { if (p) localStorage.setItem(PLACE_KEY, JSON.stringify(p)); else localStorage.removeItem(PLACE_KEY); localStorage.removeItem(CACHE_KEY); } catch { /* optional */ }
  window.dispatchEvent(new Event('muse-weather-place'));
}

/** Up to 5 matching places for a city name. */
export async function searchPlaces(q) {
  const r = await fetch(`https://geocoding-api.open-meteo.com/v1/search?count=5&language=en&format=json&name=${encodeURIComponent(q.trim())}`);
  if (!r.ok) throw new Error("Couldn't look up places right now.");
  const j = await r.json();
  return (j.results || []).map((x) => ({
    name: x.name, region: [x.admin1, x.country_code === 'US' ? '' : x.country].filter(Boolean).join(', '),
    lat: x.latitude, lon: x.longitude,
  }));
}

/** Daily forecast for the next 16 days: { 'YYYY-MM-DD': { hi, lo, rain, code } }, cached for an hour. */
export async function getForecast(place) {
  if (!place) return null;
  const key = `${place.lat.toFixed(2)},${place.lon.toFixed(2)}`;
  try {
    const c = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null');
    if (c && c.key === key && Date.now() - c.at < 60 * 60 * 1000) return c.days;
  } catch { /* refetch */ }
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${place.lat}&longitude=${place.lon}&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max,weather_code&temperature_unit=fahrenheit&timezone=auto&forecast_days=16`;
  const r = await fetch(url);
  if (!r.ok) throw new Error("Couldn't load the forecast right now.");
  const d = (await r.json()).daily || {};
  const days = {};
  (d.time || []).forEach((t, i) => {
    days[t] = { hi: Math.round(d.temperature_2m_max[i]), lo: Math.round(d.temperature_2m_min[i]), rain: d.precipitation_probability_max?.[i] ?? 0, code: d.weather_code?.[i] ?? 0 };
  });
  try { localStorage.setItem(CACHE_KEY, JSON.stringify({ key, at: Date.now(), days })); } catch { /* optional */ }
  return days;
}

const RAINY = new Set([51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82, 95, 96, 99]);
const SNOWY = new Set([71, 73, 75, 77, 85, 86]);
export const isWet = (w) => !!w && (w.rain >= 50 || RAINY.has(w.code) || SNOWY.has(w.code));

export function describe(w) {
  if (!w) return { icon: '', text: '' };
  const c = w.code;
  if (SNOWY.has(c)) return { icon: '❄️', text: 'Snow' };
  if (c >= 95) return { icon: '⛈️', text: 'Storms' };
  if (RAINY.has(c) || w.rain >= 60) return { icon: '🌧️', text: w.rain >= 60 ? 'Rain likely' : 'Showers' };
  if (c === 45 || c === 48) return { icon: '🌫️', text: 'Foggy' };
  if (c === 0) return { icon: '☀️', text: 'Sunny' };
  if (c <= 2) return { icon: '⛅', text: 'Partly cloudy' };
  return { icon: '☁️', text: 'Cloudy' };
}

/** Short text saved with a worn day, e.g. "52°/41° Rain likely". */
export const weatherNote = (w) => (w ? `${w.hi}°/${w.lo}° ${describe(w).text}` : '');
/** The temperature that matters most for getting dressed: closer to the high than the low. */
export const dressTemp = (w) => Math.round(w.hi * 0.7 + w.lo * 0.3);
