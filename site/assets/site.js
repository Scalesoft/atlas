const assets = new URL('.', document.currentScript.src);
// sticky nav gets its glass once you scroll
const nav = document.querySelector('.nav');
addEventListener('scroll', () => nav.classList.toggle('solid', scrollY > 10), { passive: true });

// the film: a poster until clicked, then the privacy-friendly YouTube player
const film = document.getElementById('film'), id = film?.dataset.youtube.trim();
if (!film) { /* not on this page */ }
else if (!id) {
  film.querySelector('.play').remove();
  film.querySelector('button').insertAdjacentHTML('beforeend', '<span class="soon">Film coming soon</span>');
  film.querySelector('button').disabled = true;
} else {
  film.querySelector('button').addEventListener('click', () => {
    film.innerHTML = `<iframe src="https://www.youtube-nocookie.com/embed/${encodeURIComponent(id)}?autoplay=1&rel=0" title="Atlas film" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen></iframe>`;
  });
}

const still = matchMedia('(prefers-reduced-motion: reduce)').matches;

// release demos: a video plays only while its panel is on screen, never under reduced motion (its poster is the finished picture)
const onScreen = new IntersectionObserver(es => es.forEach(e => {
  const v = e.target;
  if (e.isIntersecting && !still) { v.preload = 'auto'; v.play().catch(() => {}); } else v.pause();
}), { threshold: .3 });
document.querySelectorAll('.hcard video').forEach(v => onScreen.observe(v));

// tabs, each list on its own, with arrow keys, Home and End
document.querySelectorAll('[role=tablist]').forEach(list => {
  const tabs = [...list.querySelectorAll('[role=tab]')];
  const show = t => tabs.forEach(b => {
    const on = b === t, panel = document.getElementById(b.getAttribute('aria-controls')), video = panel.querySelector('video');
    b.setAttribute('aria-selected', on); b.tabIndex = on ? 0 : -1; panel.hidden = !on;
    if (video && on) video.currentTime = 0;       // a picked highlight tells its story from the start
  });
  tabs.forEach((t, i) => {
    t.addEventListener('click', () => show(t));
    t.addEventListener('keydown', e => {
      const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
      const n = e.key === 'Home' ? tabs[0] : e.key === 'End' ? tabs.at(-1) : d ? tabs[(i + d + tabs.length) % tabs.length] : null;
      if (n) { e.preventDefault(); show(n); n.focus(); }
    });
  });
});

// folds open and close by height and opacity; one reversed midway turns back from where it is
document.querySelectorAll('details.fold').forEach(d => {
  const body = d.querySelector(':scope > .fold-body');
  let anim = null;
  d.querySelector(':scope > summary').addEventListener('click', e => {
    e.preventDefault();
    const open = anim ? d.dataset.dir === 'close' : !d.open;
    const height = d.open ? body.getBoundingClientRect().height : 0, opacity = anim ? +getComputedStyle(body).opacity : open ? 0 : 1;
    anim?.cancel();
    d.dataset.dir = open ? 'open' : 'close';
    d.open = true;
    const frames = still ? [{ opacity }, { opacity: open ? 1 : 0 }]
      : [{ height: `${height}px`, opacity }, { height: `${open ? body.scrollHeight : 0}px`, opacity: open ? 1 : 0 }];
    anim = body.animate(frames, { duration: still ? 150 : 420, easing: 'cubic-bezier(.22, 1, .36, 1)' });
    anim.onfinish = () => { anim = null; d.open = open; delete d.dataset.dir; };
  });
});

// copy buttons on every code block
document.querySelectorAll('pre').forEach(pre => {
  const b = document.createElement('button');
  b.className = 'copy'; b.type = 'button'; b.textContent = 'Copy';
  b.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(pre.querySelector('code').innerText); b.textContent = 'Copied'; }
    catch { b.textContent = 'Select & copy'; }
    setTimeout(() => (b.textContent = 'Copy'), 1600);
  });
  pre.appendChild(b);
});

// reveal on scroll
const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }), { rootMargin: '0px 0px -8% 0px' });
document.querySelectorAll('.rv').forEach(el => io.observe(el));

// release fruits: drawn inline once in view, so the mark's own intro plays when you see it (an <img> would have finished it)
let markCount = 0;
const marks = new IntersectionObserver(es => es.forEach(async e => {
  if (!e.isIntersecting) return;
  marks.unobserve(e.target);
  if (still) e.target.dataset.still = '';
  try {
    const r = await fetch(new URL(`marks/${e.target.dataset.mark}.svg`, assets));
    // ids per instance: the same fruit can stand on a page twice (the hero and its shortcut)
    if (r.ok) e.target.innerHTML = (await r.text()).replace(/\bid="([^"]+)"/g, `id="$1-${++markCount}"`).replace(/url\(#([^)]+)\)/g, `url(#$1-${markCount})`).replace(/href="#([^"]+)"/g, `href="#$1-${markCount}"`);
  } catch { /* decoration only */ }
}), { rootMargin: '0px 0px -15% 0px' });
document.querySelectorAll('[data-mark]').forEach(el => marks.observe(el));

// a link to a patch release (releases/<line>/#v5.3.2) opens its fold
const openTarget = () => { const t = location.hash.length > 1 ? document.getElementById(decodeURIComponent(location.hash.slice(1))) : null; if (t?.matches('details.fold')) t.open = true; };
openTarget();
addEventListener('hashchange', openTarget);

// the live editor: as tall as its page, so the visitor scrolls one page, not a box in it (same origin, site/editor)
document.querySelectorAll('.editor-window iframe').forEach(frame => frame.addEventListener('load', () => {
  try {
    // the editor itself, not the frame's body: the body follows the frame's height, which would only ever grow
    const doc = frame.contentDocument, fit = () => { const page = doc.querySelector('.md-editor'); if (page) frame.style.height = `${Math.ceil(page.getBoundingClientRect().bottom) + 12}px`; };
    new ResizeObserver(fit).observe(doc.querySelector('#app'));
    new MutationObserver(fit).observe(doc.querySelector('#app'), { childList: true, subtree: true });
  } catch { /* another origin: the fixed height stays */ }
}));
