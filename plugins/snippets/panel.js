const list = document.querySelector('#list');
const input = document.querySelector('input');
const read = async () => (await quantum.storage.get('items')) || [];

async function show() {
  const items = await read();
  if (!items.length) { const p = document.createElement('p'); p.textContent = 'Select text on a page, right-click it and choose Save to snippets.'; list.replaceChildren(p); return; }
  list.replaceChildren(...items.map((item) => {
    const row = document.createElement('div');
    row.className = 'item';
    const copy = document.createElement('button');
    const text = document.createElement('span');
    text.textContent = item.text;
    copy.append(text);
    if (item.from) { const from = document.createElement('small'); from.textContent = item.from; copy.append(from); }
    copy.title = 'Copy';
    copy.onclick = async () => { await quantum.clipboard.write(item.text); quantum.ui.toast('Copied'); };
    const del = document.createElement('button');
    del.textContent = '✕';
    del.ariaLabel = 'Delete snippet';
    del.onclick = async () => { await quantum.storage.set('items', (await read()).filter((x) => x.id !== item.id)); show(); };
    row.append(copy, del);
    return row;
  }));
}
document.querySelector('form').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!input.value.trim()) return;
  await quantum.storage.set('items', [{ id: crypto.randomUUID(), text: input.value, from: '', time: Date.now() }, ...await read()]);
  input.value = '';
  show();
});
quantum.runtime.onMessage(show);
show();
