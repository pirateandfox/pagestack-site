import test from 'node:test';
import assert from 'node:assert/strict';
import { handleSubscribe, subscribeOptions, SUBSCRIBE_TAGS } from '../src/lib/subscribe.ts';

const post = (body: unknown) => new Request('https://pagestack.dev/api/subscribe', { method: 'POST', headers: { 'content-type': 'application/json', origin: 'https://some-site.example' }, body: JSON.stringify(body) });

test('adds the address to Stack with the news tags, and allows any site to post', async (t) => {
  const calls: { url: string; body: any }[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    calls.push({ url, body: JSON.parse(String(init.body)) });
    return new Response(JSON.stringify(url.endsWith('/upsert') ? { contact: { id: 'c1' } } : {}), { status: 200, headers: { 'content-type': 'application/json' } });
  });
  const res = await handleSubscribe(post({ email: ' Ann@Example.com ', source: 'editor-setup', site: 'ignored' }), { STACK_API_KEY: 'k' });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('access-control-allow-origin'), '*');
  assert.equal(calls[0].body.email, 'ann@example.com');
  assert.equal(JSON.stringify(calls[0].body).includes('ignored'), false);
  assert.deepEqual(calls[1].body.tags, SUBSCRIBE_TAGS);
});

test('refuses a bad address without calling Stack', async (t) => {
  const f = t.mock.method(globalThis, 'fetch', async () => new Response('{}'));
  const res = await handleSubscribe(post({ email: 'nope' }), { STACK_API_KEY: 'k' });
  assert.equal(res.status, 400);
  assert.equal(f.mock.callCount(), 0);
});

test('answers the browser preflight', () => {
  const res = subscribeOptions();
  assert.equal(res.status, 204);
  assert.match(res.headers.get('access-control-allow-headers') ?? '', /content-type/);
});
