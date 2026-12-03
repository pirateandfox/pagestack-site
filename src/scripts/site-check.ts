// The site check block (src/sections/SiteCheck.astro): sends the form to /api/site-check and draws
// the result. Text from the server is only ever set as textContent; the editable messages are the
// site's own HTML, cleaned when saved.
interface Result {
  url: string; verdict: 'fit' | 'not-a-fit' | 'quote' | 'not-wordpress' | 'unreachable';
  pages: number | null; posts: number | null; blockers: string[]; price: number | null; tier: string | null; notes: string[];
}
import { checkoutFor } from '../lib/site-check.ts';

interface Texts { fit: string; notFit: string; quote: string; notWp: string; start: string; startHref: string; monthly: string }

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
};
const rich = (html: string) => { const d = el('div', 'rich'); d.innerHTML = html; return d; };
const n = (v: number | null) => (v === null ? '?' : v.toLocaleString());

function draw(box: HTMLElement, r: Result, t: Texts, email: string) {
  box.replaceChildren();
  const host = (() => { try { return new URL(r.url).host; } catch { return r.url; } })();
  const card = el('div', `check__card check__card--${r.verdict}`);
  if (r.verdict === 'unreachable') {
    card.append(el('h3', '', 'We couldn\'t check that site'), el('p', '', r.notes[0] ?? 'Please check the address and try again.'));
    box.append(card);
    return;
  }
  if (r.verdict === 'not-wordpress') {
    card.append(el('h3', '', `${host} isn't on WordPress`), rich(t.notWp));
    box.append(card);
    return;
  }
  const stats = el('dl', 'check__stats');
  for (const [k, v] of [['Pages', n(r.pages)], ['Blog posts', n(r.posts)]] as const) {
    const d = el('div'); d.append(el('dt', '', k), el('dd', '', v)); stats.append(d);
  }
  if (r.verdict === 'fit') {
    card.append(el('p', 'eyebrow', 'Good news'), el('h3', '', `We can move ${host} for $${r.price}.`), stats, rich(t.fit), rich(t.monthly));
    const foot = el('div', 'check__foot');
    // The tier's payment page; the block's own link only for a tier without one.
    let href = checkoutFor(r.tier, email);
    if (!href && t.startHref) {
      const u = new URL(t.startHref, location.href);
      u.searchParams.set('site', host);
      href = u.href;
    }
    if (href) {
      const a = el('a', 'btn', t.start) as HTMLAnchorElement;
      a.href = href;
      foot.append(a);
    }
    foot.append(el('p', 'muted', 'We\'ve emailed you these results too.'));
    card.append(foot);
  } else if (r.verdict === 'not-a-fit') {
    card.append(el('h3', '', `${host} needs more than a website move.`), stats);
    const ul = el('ul', 'check__why');
    for (const b of r.blockers) ul.append(el('li', '', `It has ${b}.`));
    card.append(ul, rich(t.notFit));
  } else {
    card.append(el('h3', '', `We'll quote ${host} by hand.`), stats, rich(t.quote));
  }
  for (const note of r.notes) card.append(el('p', 'check__note muted', note));
  box.append(card);
}

for (const form of document.querySelectorAll<HTMLFormElement>('form[data-site-check]')) {
  const sec = form.closest('section') ?? form.parentElement!;
  const box = sec.querySelector<HTMLElement>('.check__result')!;
  const texts: Texts = JSON.parse(sec.querySelector('[data-check-texts]')?.textContent || '{}');
  const status = form.querySelector<HTMLElement>('.form__status')!;
  const button = form.querySelector<HTMLButtonElement>('button[type="submit"]')!;
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!form.reportValidity()) return;
    const data = Object.fromEntries(new FormData(form).entries()) as Record<string, string>;
    button.disabled = true;
    status.textContent = 'Checking your site… this takes a few seconds.';
    try {
      const res = await fetch('/api/site-check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ url: data.url, name: data.name, email: data.email, website_url: data.website_url, token: data['cf-turnstile-response'] ?? '', page: location.href }),
      });
      const out = await res.json().catch(() => ({ ok: false, error: 'Something went wrong. Please try again.' }));
      if (!out.ok) throw new Error(out.error);
      status.textContent = '';
      if (out.result) { draw(box, out.result, texts, data.email); box.hidden = false; box.focus(); }
    } catch (err) {
      status.textContent = (err as Error).message || 'Something went wrong. Please try again.';
      (window as any).turnstile?.reset?.();
    } finally {
      button.disabled = false;
    }
  });
}
