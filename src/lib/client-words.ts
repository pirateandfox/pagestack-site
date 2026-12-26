// Words for the scripts, in the page's language. The layout puts them in the page as JSON
// (#client-words) when it isn't in English; without them, or for a missing one, the English shows.
// Messages from the server arrive in English and go through here too.
let words: Record<string, string> | null = null;
export function tr(english: string, vars: Record<string, string | number> = {}): string {
  words ??= JSON.parse(document.getElementById('client-words')?.textContent || '{}') as Record<string, string>;
  return (words[english] || english).replace(/\{(\w+)\}/g, (all, k) => String(vars[k] ?? all));
}
