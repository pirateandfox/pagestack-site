// The scroll story's engine. Each step names a scene; when the step reaches the middle of the
// screen, the replica (src/components/Replica.astro) acts that scene out.
//
// Scenes build on each other, so playing step N first restores the replica, applies scenes
// 0..N-1 instantly, then animates scene N. That way any step looks right however you got there:
// scrolling down, scrolling back up, or landing on #how from a link.
// With reduced motion, every scene is applied instantly: the replica shows the result, no movement.

type Ctx = { fast: boolean; signal: AbortSignal };
type Scene = (s: Stage, c: Ctx) => Promise<void>;

const reduced = matchMedia('(prefers-reduced-motion: reduce)');
class Aborted extends Error {}

function sleep(c: Ctx, ms: number) {
  if (c.signal.aborted) return Promise.reject(new Aborted());
  if (c.fast) return Promise.resolve();
  return new Promise<void>((res, rej) => {
    const t = setTimeout(res, ms);
    c.signal.addEventListener('abort', () => { clearTimeout(t); rej(new Aborted()); }, { once: true });
  });
}
const jitter = (ms: number) => ms * (0.7 + Math.random() * 0.6);
const nextFrame = () => new Promise((r) => requestAnimationFrame(() => r(null)));

class Stage {
  rep: HTMLElement;
  frame: HTMLElement;
  pin: HTMLElement;
  base: string;
  ctrl?: AbortController;
  constructor(pin: HTMLElement) {
    this.pin = pin;
    this.rep = pin.querySelector('[data-rep-scaler]')!.parentElement as HTMLElement;
    this.frame = pin.querySelector('[data-rep-frame]') as HTMLElement;
    this.base = this.frame.innerHTML;
    new ResizeObserver(() => this.fit()).observe(this.rep);
    this.fit();
  }
  fit() {
    const compact = this.rep.clientWidth < 560;
    this.rep.classList.toggle('rep--compact', compact);
    const scale = this.rep.clientWidth / (compact ? 620 : 1000);
    this.rep.style.setProperty('--rep-scale', String(scale));
    this.pin.style.setProperty('--pin-h', `${this.pin.offsetHeight}px`);
  }
  q<T extends HTMLElement = HTMLElement>(name: string) { return this.frame.querySelector<T>(`[data-rep="${name}"]`)!; }
  sec(name: string) { return this.frame.querySelector<HTMLElement>(`[data-sec="${name}"]`)!; }
  row(name: string) { return this.frame.querySelector<HTMLElement>(`[data-row="${name}"]`)!; }
  tpl(name: string) {
    const t = this.pin.querySelector<HTMLTemplateElement>(`template[data-rep-${name}]`)!;
    return t.content.firstElementChild!.cloneNode(true) as HTMLElement;
  }
  /** Where an element is, in the replica's own (unscaled) coordinates. */
  box(el: Element) {
    const f = this.frame.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    const k = f.width / this.frame.offsetWidth || 1;
    return { x: (r.left - f.left) / k, y: (r.top - f.top) / k, w: r.width / k, h: r.height / k };
  }
  reset() {
    this.frame.innerHTML = this.base;
  }
}

/* ---------- Gestures ---------- */
async function moveTo(s: Stage, c: Ctx, el: Element, fx = 0.5, fy = 0.5, ms = 700) {
  const b = s.box(el);
  const cur = s.q('cursor');
  cur.style.setProperty('--cmove', `${ms}ms`);
  cur.style.setProperty('--cx', `${b.x + b.w * fx}px`);
  cur.style.setProperty('--cy', `${b.y + b.h * fy}px`);
  await sleep(c, ms + 60);
}
async function click(s: Stage, c: Ctx) {
  const cur = s.q('cursor');
  cur.classList.remove('is-click');
  void cur.offsetWidth;
  cur.classList.add('is-click');
  await sleep(c, 180);
}
async function typeInto(c: Ctx, text: string, put: (v: string) => void, from = '') {
  let v = from;
  for (const ch of text) {
    v += ch;
    put(v);
    await sleep(c, jitter(ch === ' ' ? 90 : 62));
  }
}
function dirty(s: Stage) {
  const st = s.q('status');
  st.textContent = 'Unsaved changes';
  st.classList.add('is-dirty');
  s.q('save').classList.add('is-ready');
}
function select(s: Stage, sec: string | null, row: string | null) {
  s.frame.querySelectorAll('.is-selected').forEach((e) => e.classList.remove('is-selected'));
  if (sec) s.sec(sec)?.classList.add('is-selected');
  if (row) s.row(row)?.classList.add('is-selected');
}
async function sidePanel(s: Stage, c: Ctx, html: string) {
  const side = s.q('side');
  side.classList.add('is-swapping');
  await sleep(c, 160);
  side.innerHTML = html;
  side.classList.remove('is-swapping');
}
const field = (label: string, value: string, attr = '', cls = '') =>
  `<div class="rep__field"><label>${label}</label><div class="rep__input ${cls}" ${attr}>${value}</div></div>`;
const PAGE_PANEL = `<p class="rep__crumbs">Page</p><p class="rep__blockname">Home</p>` + field('Title', 'Home') + field('Background', 'Default', '', 'rep__select');

/* ---------- Scenes ---------- */
const NEW_TITLE = 'Bread worth getting up for';

const editText: Scene = async (s, c) => {
  const h1 = s.q('h1');
  const txt = s.q('h1-text');
  const hero = s.sec('hero');
  await sleep(c, 250);
  hero.classList.add('is-hover');
  await moveTo(s, c, h1, 0.45, 0.6, 900);
  await click(s, c);
  hero.classList.remove('is-hover');
  select(s, 'hero', 'hero');
  s.q('tools').classList.add('on');
  h1.classList.add('is-editing');
  await sidePanel(s, c,
    `<p class="rep__crumbs">Page › Hero</p><p class="rep__blockname">Hero</p>` +
    field('Title', txt.textContent ?? '', 'data-rep="side-title"') +
    field('Eyebrow', 'From the oven') +
    field('Text', 'Six things we bake every single day…', '', 'rep__input--tall') +
    field('Layout', 'Split: text and image', '', 'rep__select'));
  await sleep(c, 300);
  txt.classList.add('is-selected-text');
  await sleep(c, 650);
  txt.classList.remove('is-selected-text');
  const sideTitle = s.q('side-title');
  const label = s.q('hero-label');
  const put = (v: string) => { txt.textContent = v; sideTitle.textContent = v; label.textContent = v; };
  put('');
  s.q('caret').classList.add('on');
  dirty(s);
  await sleep(c, 200);
  await typeInto(c, NEW_TITLE, put);
  await sleep(c, 700);
  s.q('caret').classList.remove('on');
};

/** Lift a List View row and carry it up to `target`'s place; the drop happens after. */
async function dragRow(s: Stage, c: Ctx, row: HTMLElement, target: HTMLElement) {
  await moveTo(s, c, row.querySelector('.grip')!, 0.5, 0.5, 650);
  row.classList.add('is-lifted');
  await sleep(c, 200);
  const dy = s.box(target).y - s.box(row).y;
  row.style.transform = `translateY(${dy}px)`;
  target.style.transform = `translateY(${s.box(target).h + 2}px)`;
  const cur = s.q('cursor');
  const cy = parseFloat(cur.style.getPropertyValue('--cy'));
  cur.style.setProperty('--cmove', '420ms');
  cur.style.setProperty('--cy', `${cy + dy}px`);
  await sleep(c, 520);
}

const addSection: Scene = async (s, c) => {
  // Leave the heading.
  s.q('h1').classList.remove('is-editing');
  s.q('tools').classList.remove('on');
  s.q('caret').classList.remove('on');
  select(s, null, null);
  await sidePanel(s, c, PAGE_PANEL);

  // Hover between two sections, press +.
  const ins = s.q('inserter');
  await moveTo(s, c, s.sec('products'), 0.5, 0.92, 900);
  ins.classList.add('on');
  await moveTo(s, c, ins.firstElementChild!, 0.5, 0.5, 380);
  await click(s, c);
  ins.classList.add('is-pressed');

  // The inserter opens under it; search, pick Testimonials.
  const pop = s.q('pop');
  const at = s.box(ins);
  pop.style.top = `${at.y + 20}px`;
  pop.style.left = `${at.x + at.w / 2}px`;
  pop.classList.add('on');
  await sleep(c, 350);
  const search = s.q('search');
  const items = [...s.q('pop-list').children] as HTMLElement[];
  await typeInto(c, 'testi', (v) => {
    search.textContent = v;
    items.forEach((li) => li.classList.toggle('is-hidden', !li.textContent!.toLowerCase().includes(v)));
  });
  const pick = items.find((li) => li.dataset.pick === 'testimonials')!;
  pick.classList.add('is-focus');
  await sleep(c, 250);
  await moveTo(s, c, pick, 0.35, 0.5, 450);
  await click(s, c);
  pop.classList.remove('on');
  ins.classList.remove('on', 'is-pressed');

  // The new section arrives, filled in, and shows in List View.
  const quote = s.tpl('quote');
  s.sec('visit').before(quote);
  if (!c.fast) quote.classList.add('is-entering');
  const row = s.tpl('quote-row');
  s.row('visit').before(row);
  if (!c.fast) row.classList.add('is-new');
  select(s, 'quote', 'quote');
  dirty(s);
  await sidePanel(s, c,
    `<p class="rep__crumbs">Page › Testimonials</p><p class="rep__blockname">Testimonials</p>` +
    field('Quote', '“Best croissant on the coast…', '', 'rep__input--tall') +
    field('Name', 'Sam, a regular since 2019') +
    field('Layout', 'One large quote', '', 'rep__select'));
  await sleep(c, 900);

  // Drag it in List View to sit under the hero. On narrow screens List View is hidden, so the
  // page just reorders.
  const products = s.row('products');
  if (row.offsetParent) await dragRow(s, c, row, products);


  // Drop: the order changes in the list and the page, which slides into place.
  const secs = ['hero', 'quote', 'products', 'visit'].map((n) => s.sec(n));
  const before = new Map(secs.map((e) => [e, e.getBoundingClientRect().top]));
  [row, products].forEach((e) => { e.style.transition = 'none'; e.style.transform = ''; });
  products.before(row);
  void row.offsetWidth;
  [row, products].forEach((e) => (e.style.transition = ''));
  row.classList.remove('is-lifted', 'is-new');
  s.sec('products').before(s.sec('quote'));
  if (!c.fast) {
    const k = s.box(s.frame).w / s.frame.getBoundingClientRect().width || 1;
    for (const e of secs) {
      const d = (before.get(e)! - e.getBoundingClientRect().top) * k;
      if (!d) continue;
      e.style.transition = 'none';
      e.style.transform = `translateY(${d}px)`;
    }
    await nextFrame();
    for (const e of secs) {
      e.style.transition = 'transform 0.6s cubic-bezier(.2,.8,.2,1)';
      e.style.transform = '';
    }
  }
  await sleep(c, 900);
  for (const e of secs) e.style.transition = '';
};

function clearSelection(s: Stage) {
  s.q('h1').classList.remove('is-editing');
  s.q('tools').classList.remove('on');
  s.frame.querySelectorAll('.rep__caret').forEach((e) => e.classList.remove('on'));
  select(s, null, null);
  s.q('side').innerHTML = PAGE_PANEL;
}
async function toast(s: Stage, c: Ctx, text: string, ms = 2600) {
  const t = s.q('toast');
  t.textContent = text;
  t.classList.add('on');
  await sleep(c, ms);
  t.classList.remove('on');
}
function flash(c: Ctx, el: HTMLElement) {
  if (c.fast) return;
  el.classList.remove('is-flash');
  void el.offsetWidth;
  el.classList.add('is-flash');
  setTimeout(() => el.classList.remove('is-flash'), 700);
}

const files: Scene = async (s, c) => {
  clearSelection(s);
  const code = s.q('code');
  await sleep(c, 200);
  code.classList.add('on');
  await sleep(c, 900);
  flash(c, s.q('json-title'));
  await sleep(c, 900);
  // Change the eyebrow on the page; the file changes with it.
  const eyebrow = s.q('eyebrow');
  await moveTo(s, c, eyebrow, 0.3, 0.6, 800);
  await click(s, c);
  select(s, 'hero', null);
  const txt = s.q('eyebrow-text');
  const json = s.q('json-eyebrow');
  txt.classList.add('is-selected-text');
  await sleep(c, 450);
  txt.classList.remove('is-selected-text');
  s.q('caret2').classList.add('on');
  const put = (v: string) => { txt.textContent = v; json.textContent = `"${v}"`; };
  put('');
  dirty(s);
  await typeInto(c, 'Fresh this morning', (v) => { put(v); flash(c, json); });
  await sleep(c, 900);
  s.q('caret2').classList.remove('on');
};

const saveCommit: Scene = async (s, c) => {
  clearSelection(s);
  s.q('code').classList.remove('on');
  dirty(s);
  const save = s.q('save');
  await moveTo(s, c, save, 0.5, 0.55, 900);
  await click(s, c);
  save.classList.add('is-busy');
  save.textContent = 'Saving…';
  await sleep(c, 800);
  save.classList.remove('is-busy', 'is-ready');
  save.textContent = 'Save';
  const st = s.q('status');
  st.textContent = 'Saved';
  st.classList.remove('is-dirty');
  s.q('publish').classList.add('on');
  const git = s.q('git');
  git.classList.add('on');
  await sleep(c, 450);
  const li = document.createElement('li');
  li.innerHTML = '<b>e4b19a2</b> Edit home page via site editor <small>Edited by Sam · just now</small>';
  if (!c.fast) li.classList.add('is-new');
  s.q('git-log').prepend(li);
  await toast(s, c, 'Saved. Use Publish changes to put it on the site.', 2800);
};

const publish: Scene = async (s, c) => {
  clearSelection(s);
  s.q('git').classList.remove('on');
  s.q('publish').classList.add('on');
  const btn = s.q('publish');
  await moveTo(s, c, btn, 0.5, 0.55, 900);
  await click(s, c);
  const dlg = s.q('dialog');
  dlg.classList.add('on');
  await sleep(c, 1700);
  await moveTo(s, c, s.q('dialog-go'), 0.5, 0.55, 650);
  await click(s, c);
  dlg.classList.remove('on');
  btn.classList.remove('on');
  const deploy = s.q('deploy');
  deploy.classList.add('on');
  const steps = [...deploy.querySelectorAll<HTMLElement>('.rep__pipe span')];
  const bars = [...deploy.querySelectorAll<HTMLElement>('.rep__pipe b')];
  const log = s.q('deploy-log');
  const lines = [
    'develop → main: <b>3 changes</b> merged',
    '$ astro build',
    '<b>✓</b> 14 pages built, 0 KB of editor code',
    '<b>✓</b> Live at crumbandco.com',
  ];
  for (let i = 0; i < steps.length; i++) {
    steps[i].classList.add('done');
    const li = document.createElement('li');
    li.innerHTML = lines[i];
    log.append(li);
    await sleep(c, 650);
    if (bars[i]) { bars[i].classList.add('done'); await sleep(c, 450); }
  }
  await toast(s, c, 'Published. 3 changes are on the way to the site; it updates in a few minutes.', 3000);
};

const NET = [
  ['200', 'crumbandco.com', 'document', '9.8 kB'],
  ['200', 'Base.css', 'stylesheet', '5.6 kB'],
  ['200', 'site.js', 'script', '1.9 kB'],
  ['200', 'sourdough.svg', 'image', '3.4 kB'],
  ['200', 'croissant.svg', 'image', '2.9 kB'],
];
const staticSite: Scene = async (s, c) => {
  clearSelection(s);
  ['git', 'deploy', 'dialog', 'code'].forEach((n) => s.q(n).classList.remove('on'));
  const site = s.q('site');
  const body = s.q('site-page');
  const page = s.q('page').cloneNode(true) as HTMLElement;
  page.removeAttribute('data-rep');
  page.querySelectorAll('.is-selected, .is-hover').forEach((e) => e.classList.remove('is-selected', 'is-hover'));
  body.replaceChildren(page);
  site.classList.add('on');
  const cur = s.q('cursor');
  cur.style.setProperty('--cmove', '500ms');
  cur.style.setProperty('--cx', '1040px');
  cur.style.setProperty('--cy', '660px');
  await sleep(c, 700);
  const net = s.q('net');
  for (const row of NET) {
    const li = document.createElement('li');
    li.innerHTML = row.map((v) => `<span>${v}</span>`).join('');
    net.append(li);
    await sleep(c, 260);
  }
  await sleep(c, 300);
  s.q('net-foot').innerHTML = '<span><b>5</b> requests</span><span><b>23.6 kB</b> transferred</span><span class="zero">Editor code: 0 bytes</span>';
  await sleep(c, 1200);
};

const passkey: Scene = async (s, c) => {
  s.q('site').classList.remove('on');
  const login = s.q('login');
  login.classList.add('on');
  await sleep(c, 900);
  const go = s.q('login-go');
  await moveTo(s, c, go, 0.5, 0.55, 900);
  await click(s, c);
  go.classList.add('is-pressed');
  await sleep(c, 150);
  go.classList.remove('is-pressed');
  const sheet = s.q('sheet');
  const touch = s.q('touch');
  sheet.classList.add('on');
  await sleep(c, 500);
  touch.classList.add('is-reading');
  await sleep(c, 1500);
  touch.classList.remove('is-reading');
  touch.classList.add('is-ok');
  s.q('sheet-text').innerHTML = 'Signed in<br /><b>Welcome back, Sam</b>';
  await sleep(c, 1000);
  sheet.classList.remove('on');
  await sleep(c, 250);
  login.classList.remove('on');
  await sleep(c, 600);
};

const scenes: Record<string, Scene> = {
  'edit-text': editText, 'add-section': addSection, files, 'save-commit': saveCommit,
  publish, static: staticSite, passkey,
};

/* ---------- Wiring ---------- */
function setup(grid: HTMLElement) {
  const pin = grid.querySelector<HTMLElement>('.story__pin')!;
  const stage = new Stage(pin);
  const steps = [...grid.querySelectorAll<HTMLElement>('.story__step')];
  const dots = [...pin.querySelectorAll<HTMLElement>('[data-dot]')];
  const replay = pin.querySelector<HTMLButtonElement>('[data-replay]')!;
  let current = -1;

  async function play(i: number) {
    stage.ctrl?.abort();
    const ctrl = (stage.ctrl = new AbortController());
    const fast: Ctx = { fast: true, signal: ctrl.signal };
    const slow: Ctx = { fast: reduced.matches, signal: ctrl.signal };
    replay.hidden = true;
    stage.reset();
    stage.frame.classList.add('rep--instant');
    try {
      for (let k = 0; k < i; k++) await scenes[steps[k].dataset.scene!]?.(stage, fast);
      void stage.frame.offsetWidth;
      if (!reduced.matches) stage.frame.classList.remove('rep--instant');
      await scenes[steps[i].dataset.scene!]?.(stage, slow);
      if (!reduced.matches) replay.hidden = false;
    } catch (e) {
      if (!(e instanceof Aborted)) throw e;
    }
  }

  function activate(i: number) {
    if (i === current) return;
    current = i;
    steps.forEach((el, k) => el.classList.toggle('is-active', k === i));
    dots.forEach((el, k) => el.classList.toggle('on', k === i));
    play(i);
  }

  // A step is active while it crosses the middle band of the screen.
  const io = new IntersectionObserver((entries) => {
    for (const e of entries) if (e.isIntersecting) activate(steps.indexOf(e.target as HTMLElement));
  }, { rootMargin: '-45% 0px -45% 0px' });
  steps.forEach((el) => io.observe(el));
  replay.addEventListener('click', () => { const i = current; current = -1; activate(i); });
}

document.querySelectorAll<HTMLElement>('[data-story]').forEach(setup);
