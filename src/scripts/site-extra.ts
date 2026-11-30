// Copy buttons on terminal boxes. Listens on the document, so it keeps working when the editor
// re-renders the page.
document.addEventListener('click', async (e) => {
  const btn = (e.target as Element).closest<HTMLButtonElement>('[data-copy]');
  if (!btn) return;
  const code = btn.parentElement?.querySelector('code')?.textContent ?? '';
  try {
    await navigator.clipboard.writeText(code.trim());
    btn.textContent = 'Copied';
  } catch {
    btn.textContent = 'Select and copy';
  }
  setTimeout(() => (btn.textContent = 'Copy'), 1600);
});
