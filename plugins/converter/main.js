// Size of each unit in its group's base unit.
const GROUPS = [
  { mm: 0.001, cm: 0.01, m: 1, km: 1000, in: 0.0254, ft: 0.3048, yd: 0.9144, mi: 1609.344, nmi: 1852 },
  { mg: 0.001, g: 1, kg: 1000, t: 1e6, oz: 28.349523125, lb: 453.59237, st: 6350.29318 },
  { ml: 0.001, cl: 0.01, l: 1, tsp: 0.00492892159375, tbsp: 0.01478676478125, floz: 0.0295735295625, cup: 0.2365882365, pt: 0.473176473, qt: 0.946352946, gal: 3.785411784 },
  { sqm: 1, sqkm: 1e6, sqft: 0.09290304, sqmi: 2589988.110336, acre: 4046.8564224, ha: 10000 },
  { kmh: 1 / 3.6, mph: 0.44704, mps: 1, kn: 1852 / 3600 },
  { b: 1, kb: 1e3, mb: 1e6, gb: 1e9, tb: 1e12, kib: 1024, mib: 1024 ** 2, gib: 1024 ** 3, tib: 1024 ** 4 },
  { sec: 1, min: 60, h: 3600, day: 86400, week: 604800, year: 31557600 },
  { j: 1, kj: 1000, cal: 4.184, kcal: 4184, wh: 3600, kwh: 3.6e6 },
];
const NAMES = {
  mile: 'mi', miles: 'mi', kilometer: 'km', kilometers: 'km', meter: 'm', meters: 'm', foot: 'ft', feet: 'ft', inch: 'in', inches: 'in', '"': 'in', "'": 'ft', yard: 'yd', yards: 'yd', centimeters: 'cm',
  pound: 'lb', pounds: 'lb', lbs: 'lb', kilo: 'kg', kilos: 'kg', kilogram: 'kg', kilograms: 'kg', gram: 'g', grams: 'g', ounce: 'oz', ounces: 'oz', stone: 'st', liter: 'l', liters: 'l', litre: 'l', litres: 'l', cups: 'cup', pint: 'pt', pints: 'pt', gallon: 'gal', gallons: 'gal',
  'km/h': 'kmh', kph: 'kmh', 'm/s': 'mps', knots: 'kn', s: 'sec', seconds: 'sec', minutes: 'min', hours: 'h', hour: 'h', days: 'day', weeks: 'week', years: 'year', acres: 'acre', celsius: 'c', fahrenheit: 'f', kelvin: 'k', '°c': 'c', '°f': 'f',
};
const LIKELY = { km: 'mi', mi: 'km', m: 'ft', ft: 'm', cm: 'in', in: 'cm', kg: 'lb', lb: 'kg', g: 'oz', oz: 'g', l: 'gal', gal: 'l', ml: 'floz', floz: 'ml', kmh: 'mph', mph: 'kmh', c: 'f', f: 'c' };
const unit = (s) => { const u = String(s || '').toLowerCase(); return NAMES[u] || u; };
const nice = (n) => (n !== 0 && (Math.abs(n) < 1e-4 || Math.abs(n) >= 1e15) ? n.toPrecision(6) : String(Number(n.toPrecision(7))));

const toC = { c: (v) => v, f: (v) => ((v - 32) * 5) / 9, k: (v) => v - 273.15 };
const fromC = { c: (v) => v, f: (v) => (v * 9) / 5 + 32, k: (v) => v + 273.15 };

quantum.omnibox.register({ keyword: 'cv', title: 'Convert units' }, (text) => {
  const m = /^\s*(-?[\d.,]+)\s*([^\s\d]+)(?:\s+(?:to|in|as|=)?\s*([^\s\d]+))?\s*$/i.exec(text);
  if (!m) return [{ title: 'Type a number and a unit', subtitle: 'cv 10 km to mi' }];
  const value = Number(m[1].replace(/,/g, ''));
  const from = unit(m[2]);
  const to = unit(m[3]);
  let results;
  if (from in toC) results = Object.keys(fromC).filter((u) => u !== from).map((u) => [u, fromC[u](toC[from](value))]);
  else {
    const group = GROUPS.find((g) => from in g);
    results = group ? Object.keys(group).filter((u) => u !== from).map((u) => [u, (value * group[from]) / group[u]]) : [];
  }
  const first = to || LIKELY[from];
  results.sort((a, b) => (b[0] === first) - (a[0] === first));
  if (!Number.isFinite(value) || !results.length || (to && results[0][0] !== to)) return [{ title: 'That conversion is not known', subtitle: 'cv 10 km to mi' }];
  return results.slice(0, to ? 1 : 6).map(([u, v]) => ({ title: `${nice(v)} ${u}`, subtitle: 'Press Enter to copy', copy: nice(v) }));
});
