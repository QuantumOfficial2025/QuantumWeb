const { commands, pages, ui, omnibox } = quantum;

const onPage = (code, on, off) => async () => {
  try { ui.toast(await pages.run(code) ? on : off); } catch (err) { ui.toast(err.message); }
};

commands.register({ id: 'outline', title: 'Outline all elements' }, onPage(`(() => {
  const old = document.getElementById('qw-outline');
  if (old) { old.remove(); return false; }
  const s = document.createElement('style');
  s.id = 'qw-outline';
  s.textContent = '*{outline:1px solid color-mix(in srgb, tomato 60%, transparent)!important}* *{outline-color:color-mix(in srgb, dodgerblue 50%, transparent)!important}';
  document.documentElement.append(s);
  return true;
})()`, 'Outlines on', 'Outlines off'));

commands.register({ id: 'edit', title: 'Edit page text' }, onPage(`(() => {
  document.designMode = document.designMode === 'on' ? 'off' : 'on';
  return document.designMode === 'on';
})()`, 'Click any text to edit it. Your changes are only visible to you.', 'Editing off'));

const attempt = (fn) => { try { return fn(); } catch { return null; } };
const toBase64 = (s) => btoa(String.fromCharCode(...new TextEncoder().encode(s)));
const fromBase64 = (s) => new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(atob(s), (c) => c.charCodeAt(0)));

omnibox.register({ keyword: 'dev', title: 'Dev Toolkit' }, async (text) => {
  const input = text.trim();
  const uuid = crypto.randomUUID();
  const now = Math.floor(Date.now() / 1000);
  if (!input) return [{ title: uuid, subtitle: 'New UUID', copy: uuid }, { title: String(now), subtitle: 'Unix time now', copy: now }];
  const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input)))].map((b) => b.toString(16).padStart(2, '0')).join('');
  const out = [
    { subtitle: 'To Base64', copy: toBase64(input) },
    { subtitle: 'From Base64', copy: /^[A-Za-z0-9+/]+=*$/.test(input) ? attempt(() => fromBase64(input)) : null },
    { subtitle: 'URL encoded', copy: encodeURIComponent(input) },
    { subtitle: 'URL decoded', copy: input.includes('%') ? attempt(() => decodeURIComponent(input)) : null },
    { subtitle: 'SHA-256', copy: hash },
    { subtitle: 'Unix time as a date', copy: /^\d{9,13}$/.test(input) ? new Date(Number(input) * (input.length > 11 ? 1 : 1000)).toISOString() : null },
    { subtitle: 'Compact JSON', copy: /^[[{]/.test(input) ? attempt(() => JSON.stringify(JSON.parse(input))) : null },
  ];
  return out.filter((x) => x.copy).map((x) => ({ title: x.copy, ...x }));
});
