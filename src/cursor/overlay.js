'use strict';
const canvas = document.getElementById('c');
let opts = null;
const fx = CursorFx.create(canvas, () => opts);

function size() { fx.resize(window.innerWidth, window.innerHeight); }
window.addEventListener('resize', size);
size();

window.cur.onState((s) => {
  opts = s;
  if (!s.enabled) fx.clear(); else fx.redraw();
});
window.cur.onPos((p) => { if (opts && opts.enabled) fx.move(p.x, p.y); });
window.cur.onClick((p) => { if (opts && opts.enabled && opts.ripple) fx.click(p.x, p.y); });
window.cur.ready();
