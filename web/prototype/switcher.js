// PROTOTYPE — throwaway. Floating variant + state switcher shared by every screen prototype.
// Usage in a page: <script src="./switcher.js"></script> then
//   Prototype.init({ variants: { A: 'Name', B: 'Name', C: 'Name' }, states: ['full','empty','loading','error'], render })
// render(variant, state) must redraw #root. Variant and state live in the URL (?variant=B&state=empty).
(function () {
  function params() { return new URLSearchParams(location.search); }
  function set(key, value) {
    const p = params(); p.set(key, value);
    history.replaceState(null, '', location.pathname + '?' + p.toString());
  }
  function init(opts) {
    const keys = Object.keys(opts.variants);
    const states = opts.states || ['full'];
    let variant = keys.includes(params().get('variant')) ? params().get('variant') : keys[0];
    let state = states.includes(params().get('state')) ? params().get('state') : states[0];

    const bar = document.createElement('div');
    bar.setAttribute('data-prototype-bar', '');
    bar.style.cssText = 'position:fixed;left:50%;bottom:calc(16px + env(safe-area-inset-bottom,0px));translate:-50% 0;z-index:9999;display:flex;gap:6px;align-items:center;background:#111;color:#fff;padding:6px;border-radius:999px;font:600 13px/1 system-ui,sans-serif;box-shadow:0 8px 24px rgba(0,0,0,.35);max-width:calc(100vw - 32px);flex-wrap:wrap;justify-content:center';
    const btn = (label, title, fn) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = label; b.title = title; b.style.cssText = 'all:unset;cursor:pointer;padding:8px 10px;border-radius:999px;background:#2a2a2a'; b.onclick = fn; return b; };
    const label = document.createElement('span'); label.style.cssText = 'padding:0 6px;white-space:nowrap';
    const stateSel = document.createElement('select');
    stateSel.style.cssText = 'all:unset;cursor:pointer;padding:8px 10px;border-radius:999px;background:#2a2a2a';
    stateSel.setAttribute('aria-label', 'Screen state');
    states.forEach(s => { const o = document.createElement('option'); o.value = s; o.textContent = 'state: ' + s; o.style.color = '#000'; stateSel.appendChild(o); });
    stateSel.onchange = () => { state = stateSel.value; draw(); };

    function draw() {
      set('variant', variant); set('state', state);
      label.textContent = variant + ' (' + opts.variants[variant] + ')';
      stateSel.value = state;
      opts.render(variant, state);
    }
    function step(d) { variant = keys[(keys.indexOf(variant) + d + keys.length) % keys.length]; draw(); }

    if (keys.length > 1) bar.append(btn('←', 'Previous variant', () => step(-1)), label, btn('→', 'Next variant', () => step(1)));
    if (states.length > 1) bar.append(stateSel);
    const home = document.createElement('a'); home.href = '../index.html'; home.textContent = 'All screens'; home.style.cssText = 'color:#fff;padding:8px 10px';
    bar.append(home);
    document.body.appendChild(bar);

    document.addEventListener('keydown', e => {
      const t = e.target;
      if (t.closest && t.closest('input, textarea, select, [contenteditable]')) return;
      if (e.key === 'ArrowLeft') step(-1);
      if (e.key === 'ArrowRight') step(1);
    });
    draw();
  }
  window.Prototype = { init };
})();
