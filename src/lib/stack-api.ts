// Calls to Stack (HighLevel, the PageStack sub-account) with its Private Integration token,
// STACK_API_KEY. Used by the site check (site-check-server.ts) and the course sign-up (course.ts).
export async function stack(token: string, method: string, path: string, body?: unknown) {
  const res = await fetch(`https://services.leadconnectorhq.com${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, Version: '2021-07-28', 'Content-Type': 'application/json', Accept: 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(10_000),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${path} → ${res.status} ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : {};
}
