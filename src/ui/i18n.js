'use strict';
// Übersetzt die Oberfläche zwischen Deutsch und Englisch. Alle Texte der App sind deutsch geschrieben; ist Englisch
// gewählt, ersetzt dieses Modul jeden Text (auch in Dialogen und Meldungen) anhand der Liste in shared/i18n-en.js.
const I18N = (() => {
  const DATA = window.I18N_EN || {};
  const ATTRS = ['placeholder', 'title', 'aria-label', 'alt'];
  const SKIP = new Set(['SCRIPT', 'STYLE', 'TEXTAREA', 'CANVAS']);
  let lang = 'de';
  let obs = null;
  let busy = false;

  const norm = (s) => s.replace(/\s+/g, ' ').trim();
  const lookup = (key) => (DATA.lookup ? DATA.lookup(key) : null);

  function t(s) {
    if (lang === 'de' || s == null) return s;
    const str = String(s);
    const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(str);
    const r = lookup(norm(m[2]));
    return r == null ? str : m[1] + r + m[3];
  }

  function textNode(n) {
    const p = n.parentNode;
    if (!p || SKIP.has(p.nodeName) || (p.closest && p.closest('[data-nt]'))) return;
    const cur = n.nodeValue;
    if (n.__en !== undefined && cur === n.__en) {
      if (lang === 'de') { n.nodeValue = n.__de; n.__en = undefined; }
      else { const out = t(n.__de); if (out !== cur) { n.__en = out; n.nodeValue = out; } }
      return;
    }
    n.__de = cur;                                    // das ist (neuer) deutscher Text
    const out = lang === 'de' ? cur : t(cur);
    if (out !== cur) { n.__en = out; n.nodeValue = out; } else n.__en = undefined;
  }

  function attrs(el) {
    if (!el.hasAttribute) return;
    for (const a of ATTRS) {
      if (!el.hasAttribute(a)) continue;
      const cur = el.getAttribute(a);
      const st = el.__a || (el.__a = {});
      let rec = st[a];
      if (rec && cur === rec.en && rec.en !== rec.de) {
        const out = lang === 'de' ? rec.de : t(rec.de);
        if (out !== cur) { rec.en = out; el.setAttribute(a, out); }
        continue;
      }
      rec = st[a] = { de: cur, en: cur };
      const out = lang === 'de' ? cur : t(cur);
      if (out !== cur) { rec.en = out; el.setAttribute(a, out); }
    }
  }

  function walk(root) {
    if (!root) return;
    if (root.nodeType === 3) { textNode(root); return; }
    if (root.nodeType !== 1 || SKIP.has(root.nodeName)) return;
    attrs(root);
    const w = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
    let n = w.nextNode();
    while (n) {
      if (n.nodeType === 3) textNode(n);
      else if (!SKIP.has(n.nodeName)) attrs(n);
      n = w.nextNode();
    }
  }

  function start() {
    if (obs || typeof MutationObserver === 'undefined') return;
    obs = new MutationObserver((recs) => {
      if (busy) return;
      busy = true;
      try {
        for (const r of recs) {
          if (r.type === 'characterData') textNode(r.target);
          else if (r.type === 'attributes') attrs(r.target);
          else r.addedNodes.forEach(walk);
        }
      } finally { busy = false; obs.takeRecords(); }
    });
    obs.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
  }

  function setLang(l) {
    const next = l === 'en' ? 'en' : 'de';
    if (next === lang && obs) return;
    lang = next;
    document.documentElement.lang = lang;
    busy = true;
    try { walk(document.body); } finally { busy = false; if (obs) obs.takeRecords(); }
    start();
  }

  return { setLang, t, lang: () => lang, locale: () => (lang === 'en' ? 'en-US' : 'de-DE'), walk, lookup };
})();
