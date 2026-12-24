'use strict';
// Runs inside the page (isolated world). Finds the main article, copies only plain
// content elements out of it, and swaps the page for a clean reading view.
/* global document, window, location */
function reader({ colors, dark }) {
  const KEEP = new Set(['P', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'UL', 'OL', 'LI', 'BLOCKQUOTE', 'PRE', 'CODE', 'EM', 'STRONG', 'B', 'I', 'A', 'IMG',
    'FIGURE', 'FIGCAPTION', 'TABLE', 'THEAD', 'TBODY', 'TR', 'TD', 'TH', 'BR', 'HR', 'SUP', 'SUB', 'DL', 'DT', 'DD']);
  const DROP = new Set(['SCRIPT', 'STYLE', 'NAV', 'ASIDE', 'FOOTER', 'FORM', 'BUTTON', 'IFRAME', 'NOSCRIPT', 'SVG', 'INPUT', 'SELECT', 'TEMPLATE', 'VIDEO', 'AUDIO']);
  const JUNK = /\b(comment|share|social|related|promo|advert|newsletter|sidebar|cookie|breadcrumb|toolbar|navbox|mw-editsection)\b/i;

  const score = (el) => [...el.querySelectorAll('p')].reduce((n, p) => {
    const len = p.textContent.trim().length;
    return len > 60 ? n + len / (1 + (p.closest('nav,aside,footer') ? 9 : 0)) : n;
  }, 0);
  const candidates = [...document.querySelectorAll('article, main, [role=main], [itemprop=articleBody], .post, .content, #content, section, div')].slice(0, 3000);
  let best = null;
  let bestScore = 400;
  for (const el of candidates) {
    const links = [...el.querySelectorAll('a')].reduce((n, a) => n + a.textContent.length, 0);
    const text = el.textContent.length || 1;
    const depth = el.querySelectorAll('*').length;
    const s = score(el) * (1 - Math.min(links / text, 0.9)) - depth * 0.6;
    if (s > bestScore) { best = el; bestScore = s; }
  }
  if (!best) return false;

  const copy = (from, to) => {
    for (const node of from.childNodes) {
      if (node.nodeType === 3) { to.append(node.data); continue; }
      if (node.nodeType !== 1) continue;
      const tag = node.tagName.toUpperCase();
      if (DROP.has(tag) || JUNK.test(`${typeof node.className === 'string' ? node.className : ''} ${node.id}`) || node.hidden || node.getAttribute('aria-hidden') === 'true') continue;
      if (!KEEP.has(tag)) { copy(node, to); continue; }
      const el = document.createElement(tag);
      if (tag === 'A' && /^https?:/.test(node.href)) el.href = node.href;
      if (tag === 'IMG') {
        const src = node.currentSrc || node.src;
        if (!/^(https?|data):/.test(src) || (node.naturalWidth && node.naturalWidth < 80)) continue;
        el.src = src;
        el.alt = node.alt;
      }
      copy(node, el);
      to.append(el);
    }
  };
  const article = document.createElement('article');
  const title = document.querySelector('h1')?.textContent.trim() || document.title;
  const heading = document.createElement('h1');
  heading.textContent = title;
  const body = document.createElement('div');
  copy(best, body);
  for (const h of body.querySelectorAll('h1')) if (h.textContent.trim() === title) h.remove();
  const meta = document.createElement('p');
  meta.className = 'meta';
  meta.textContent = `${location.hostname.replace(/^www\./, '')} · ${Math.max(1, Math.round(body.textContent.split(/\s+/).length / 230))} min read`;
  article.append(heading, meta, body);

  const pageTitle = document.title;
  const head = document.createElement('head');
  const style = document.createElement('style');
  style.textContent = `html{background:${colors.surface};color:${colors.text};color-scheme:${dark ? 'dark' : 'light'}}
    body{margin:0;padding:56px 24px 120px;font:19px/1.7 Georgia,"Times New Roman",serif}article{max-width:68ch;margin:auto;overflow-wrap:break-word}
    h1,h2,h3,h4{line-height:1.25;text-wrap:balance}h1{font-size:2.1em;margin:0 0 .3em}.meta{color:${colors.muted};font:14px/1.5 "Segoe UI",system-ui,sans-serif;margin:0 0 2.5em}
    a{color:${colors.accent}}img{max-width:100%;height:auto;border-radius:6px}figure{margin:2em 0}figcaption{color:${colors.muted};font-size:.8em}
    pre{overflow:auto;padding:16px;background:${colors.bg};border-radius:6px;font-size:.8em}blockquote{margin:1.5em 0;padding:0 0 0 1.2em;border-left:3px solid ${colors.border}}
    table{border-collapse:collapse;display:block;overflow:auto}td,th{border:1px solid ${colors.border};padding:6px 10px}`;
  head.append(style);
  const newBody = document.createElement('body');
  newBody.append(article);
  document.documentElement.replaceChildren(head, newBody);
  document.title = pageTitle;
  window.scrollTo(0, 0);
  return true;
}

module.exports = { READER: reader.toString() };
