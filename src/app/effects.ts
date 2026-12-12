/**
 * Pointer spotlight for glass panels: while a fine pointer (mouse/trackpad) moves over a `.panel`,
 * its local coordinates are written to --mx/--my, which the panel's background gradient follows.
 * One passive listener for the whole app, throttled to one write per animation frame.
 * Skipped on touch devices and when reduced motion is requested.
 */
export function installPointerSpotlight(): () => void {
  if (typeof window === 'undefined' || !window.matchMedia('(hover: hover) and (pointer: fine)').matches) return () => {};
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
  let frame = 0;
  let last: HTMLElement | null = null;
  let x = 0;
  let y = 0;
  let target: EventTarget | null = null;

  const clear = (el: HTMLElement | null) => {
    if (!el) return;
    el.style.removeProperty('--mx');
    el.style.removeProperty('--my');
  };

  const apply = () => {
    frame = 0;
    const el = target instanceof Element ? (target.closest('.panel') as HTMLElement | null) : null;
    if (el !== last) {
      clear(last);
      last = el;
    }
    if (!el || reduce.matches || document.documentElement.dataset.motion === 'reduce') return;
    const r = el.getBoundingClientRect();
    el.style.setProperty('--mx', `${Math.round(x - r.left)}px`);
    el.style.setProperty('--my', `${Math.round(y - r.top)}px`);
  };

  const onMove = (e: PointerEvent) => {
    if (e.pointerType !== 'mouse' && e.pointerType !== 'pen') return;
    x = e.clientX;
    y = e.clientY;
    target = e.target;
    if (!frame) frame = requestAnimationFrame(apply);
  };
  const onLeave = () => {
    clear(last);
    last = null;
  };

  window.addEventListener('pointermove', onMove, { passive: true });
  document.addEventListener('pointerleave', onLeave);
  return () => {
    window.removeEventListener('pointermove', onMove);
    document.removeEventListener('pointerleave', onLeave);
    if (frame) cancelAnimationFrame(frame);
    clear(last);
  };
}
