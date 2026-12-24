const TEXT = `(() => {
  const box = document.querySelector('article') || document.querySelector('main') || document.body;
  const parts = [...box.querySelectorAll('h1, h2, h3, p, li')].map((p) => p.innerText.trim()).filter((t) => t.length > 1);
  return (parts.length ? parts.join('\\n') : box.innerText).slice(0, 100000);
})()`;
let round = 0;

const mark = (on) => quantum.toolbar.update('read', { icon: on ? '⏹️' : '🗣️', title: on ? 'Stop reading' : 'Read this page aloud' });
const stop = () => { round++; speechSynthesis.cancel(); mark(false); };

async function read(text) {
  stop();
  const mine = round;
  const { rate, voice } = await quantum.settings.get();
  const wanted = voice && speechSynthesis.getVoices().find((v) => v.name.toLowerCase().includes(voice.toLowerCase()));
  // Long speeches get cut off, so each sentence is spoken on its own.
  const pieces = text.match(/[^.!?\n]+[.!?]*/g)?.map((s) => s.trim()).filter(Boolean) || [];
  if (!pieces.length) return quantum.ui.toast('Nothing to read here.');
  mark(true);
  for (const piece of pieces) {
    if (mine !== round) return;
    const ok = await new Promise((done) => {
      const u = new SpeechSynthesisUtterance(piece);
      u.rate = Number(rate) || 1;
      if (wanted) u.voice = wanted;
      u.onend = () => done(true);
      u.onerror = (e) => done(e.error === 'canceled' || e.error === 'interrupted');
      speechSynthesis.speak(u);
    });
    if (!ok) { quantum.ui.toast('Windows could not read this out loud.'); break; }
  }
  if (mine === round) mark(false);
}

async function page() {
  if (speechSynthesis.speaking) return stop();
  try { await read(await quantum.pages.run(TEXT)); } catch (err) { quantum.ui.toast(err.message); }
}

await quantum.toolbar.addButton({ id: 'read', icon: '🗣️', title: 'Read this page aloud' }, page);
quantum.commands.register({ id: 'page', title: 'Read this page aloud, or stop' }, page);
quantum.menus.add({ id: 'text', title: 'Read selection aloud', context: 'selection' }, ({ selection }) => read(selection));
