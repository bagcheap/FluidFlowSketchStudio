// Long jobs (auto-layout, routing, spreading out) run on the page's one thread, so the page can't repaint while they
// work and it looks frozen. whileBusy shows a wait cursor first, lets the browser paint it, then runs the job.
export async function whileBusy(job: () => void): Promise<void> {
  const body = typeof document !== 'undefined' ? document.body : null;
  body?.classList.add('busy');
  try {
    const frame = typeof requestAnimationFrame === 'function' ? requestAnimationFrame : (cb: () => void) => setTimeout(cb, 0);
    await new Promise<void>((resolve) => frame(() => setTimeout(resolve, 0)));
    job();
  } finally {
    body?.classList.remove('busy');
  }
}
