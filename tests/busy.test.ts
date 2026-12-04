import { describe, expect, it } from 'vitest';
import { whileBusy } from '../src/store/busy';

describe('whileBusy', () => {
  it('shows the wait cursor while the job runs, then clears it', async () => {
    let during = false;
    const done = whileBusy(() => { during = document.body.classList.contains('busy'); });
    expect(document.body.classList.contains('busy')).toBe(true); // set before the job, so the page can paint it
    await done;
    expect(during).toBe(true);
    expect(document.body.classList.contains('busy')).toBe(false);
  });

  it('clears the wait cursor even when the job fails', async () => {
    await expect(whileBusy(() => { throw new Error('boom'); })).rejects.toThrow('boom');
    expect(document.body.classList.contains('busy')).toBe(false);
  });
});
