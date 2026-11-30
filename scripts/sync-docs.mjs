// Copies the PageStack docs into src/content/docs/docs/, where Starlight serves them at /docs/.
//
// The docs live in the PageStack repo (docs/*.md) and ship in its npm package, so by default they
// come from the installed version: node_modules/@pirateandfox/pagestack/docs. To work on the docs,
// point PAGESTACK_DOCS at a checkout: PAGESTACK_DOCS=../pagestack/docs npm run dev
//
// The pages link to each other as relative .md files, so they read correctly on GitHub too. Those
// links become site URLs here: ../deploy/github.md#the-token -> /docs/deploy/github/#the-token.
// docs/README.md is the docs home page. docs/media/ (logo files and notes) isn't part of the site.
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const from = path.resolve(root, process.env.PAGESTACK_DOCS ?? 'node_modules/@pirateandfox/pagestack/docs');
const to = path.join(root, 'src/content/docs/docs');

if (!fs.existsSync(path.join(from, 'README.md'))) {
  console.error(`sync-docs: no docs at ${from}. Install @pirateandfox/pagestack, or set PAGESTACK_DOCS to a checkout's docs/ folder.`);
  process.exit(1);
}

/** Every .md file under `dir`, relative to it, except media/. */
function pages(dir, sub = '') {
  return fs.readdirSync(path.join(dir, sub), { withFileTypes: true }).flatMap((e) => {
    const rel = sub ? `${sub}/${e.name}` : e.name;
    if (e.isDirectory()) return rel === 'media' ? [] : pages(dir, rel);
    return e.name.endsWith('.md') ? [rel] : [];
  });
}

/** The site URL of a docs file: README.md -> /docs/, build/fields.md -> /docs/build/fields/. */
const url = (rel) => (rel === 'README.md' ? '/docs/' : `/docs/${rel.replace(/\.md$/, '')}/`);

/** Rewrite relative .md links (outside code blocks) to site URLs. */
function rewrite(md, rel) {
  return md.split(/(```[\s\S]*?```)/).map((part, i) => (i % 2 ? part : part.replace(/\]\(([^)\s#]+\.md)(#[^)\s]*)?\)/g, (all, file, hash = '') => {
    if (/^[a-z]+:/i.test(file)) return all;
    const dest = path.posix.normalize(path.posix.join(path.posix.dirname(rel), file));
    return `](${url(dest)}${hash})`;
  }))).join('');
}

fs.rmSync(to, { recursive: true, force: true });
const list = pages(from);
for (const rel of list) {
  const out = path.join(to, rel === 'README.md' ? 'index.md' : rel);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, rewrite(fs.readFileSync(path.join(from, rel), 'utf8'), rel));
}
console.log(`sync-docs: ${list.length} pages from ${path.relative(root, from) || from}`);
