const $ = (id) => document.getElementById(id);
// 64 consonant-vowel syllables: each one adds exactly 6 bits, without shipping a word list.
const SYLLABLES = [...'bdfgklmnprstvzhj'].flatMap((c) => [...'aeou'].map((v) => c + v));

/** A whole number below n with every value equally likely. */
function pick(n) {
  const limit = Math.floor(2 ** 32 / n) * n;
  const buf = new Uint32Array(1);
  do crypto.getRandomValues(buf); while (buf[0] >= limit);
  return buf[0] % n;
}
const one = (list) => list[pick(list.length)];
const kind = () => document.querySelector('[name=kind]:checked').value;

function random(length) {
  const drop = $('clear').checked ? /[l1IO0o]/g : /$^/g;
  const sets = ['abcdefghijklmnopqrstuvwxyz', $('upper').checked && 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', $('digits').checked && '0123456789', $('symbols').checked && '!@#$%&*+-=?_.'].filter(Boolean).map((s) => s.replace(drop, ''));
  const all = sets.join('');
  // Redraw until every kind is present; fixing up single places would make the result less random.
  for (;;) {
    const text = Array.from({ length }, () => one(all)).join('');
    if (sets.every((s) => [...text].some((c) => s.includes(c)))) return [text, length * Math.log2(all.length)];
  }
}

function words(count) {
  const text = Array.from({ length: count }, () => one(SYLLABLES) + one(SYLLABLES) + one(SYLLABLES)).join('-');
  return [text, count * 18];
}

function make() {
  const isWords = kind() === 'words';
  $('sets').hidden = isWords;
  const size = Number($('size').value);
  const count = isWords ? Math.max(3, Math.round(size / 5)) : size;
  $('count').textContent = count;
  const [text, bits] = isWords ? words(count) : random(size);
  $('out').textContent = text;
  $('note').textContent = bits < 50 ? 'Weak. Make it longer.' : bits < 75 ? 'Good for most sites.' : 'Very strong.';
}

$('again').onclick = make;
$('copy').onclick = async () => { await quantum.clipboard.write($('out').textContent); quantum.ui.toast('Password copied'); };
for (const el of document.querySelectorAll('input')) el.addEventListener('input', make);
make();
