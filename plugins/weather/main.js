// WMO weather codes, grouped.
const SKY = [[0, '☀️', 'Clear'], [2, '🌤️', 'Partly cloudy'], [3, '☁️', 'Cloudy'], [48, '🌫️', 'Fog'], [57, '🌦️', 'Drizzle'], [67, '🌧️', 'Rain'], [77, '🌨️', 'Snow'], [82, '🌧️', 'Showers'], [86, '🌨️', 'Snow showers'], [99, '⛈️', 'Thunderstorm']];
const sky = (code) => SKY.find(([up]) => code <= up) || SKY[2];
const get = async (url) => { const r = await fetch(url); if (!r.ok) throw new Error(`The weather service answered ${r.status}`); return r.json(); };

let place = null; // looked up once per city
let round = 0;

async function update() {
  const mine = ++round;
  const { city, units } = await quantum.settings.get();
  const show = (w) => { if (mine === round) quantum.widgets.set({ id: 'now', title: 'Weather', ...w }); };
  if (!city.trim()) return show({ note: 'Type your city in Studio > Plugins > Weather.' });
  try {
    if (place?.asked !== city) {
      const found = (await get(`https://geocoding-api.open-meteo.com/v1/search?count=1&name=${encodeURIComponent(city.trim())}`)).results?.[0];
      if (!found) return show({ note: `"${city}" was not found. Check the spelling in Studio.` });
      place = { ...found, asked: city };
    }
    const w = await get(`https://api.open-meteo.com/v1/forecast?latitude=${place.latitude}&longitude=${place.longitude}&current=temperature_2m,weather_code&daily=weather_code,temperature_2m_max,temperature_2m_min&timezone=auto&forecast_days=4&temperature_unit=${units}`);
    const [, icon, words] = sky(w.current.weather_code);
    show({
      icon, title: place.name, value: `${Math.round(w.current.temperature_2m)}°`, note: words,
      rows: w.daily.time.slice(1).map((day, i) => ({ icon: sky(w.daily.weather_code[i + 1])[1], text: new Date(`${day}T12:00`).toLocaleDateString([], { weekday: 'long' }), sub: `${Math.round(w.daily.temperature_2m_max[i + 1])}° / ${Math.round(w.daily.temperature_2m_min[i + 1])}°` })),
    });
  } catch { show({ note: 'The weather could not be loaded. It will try again soon.' }); if (mine === round) setTimeout(() => { if (mine === round) update(); }, 60_000); }
}

quantum.commands.register({ id: 'refresh', title: 'Refresh the weather' }, update);
quantum.settings.onChanged(update);
setInterval(update, 30 * 60_000);
update();
