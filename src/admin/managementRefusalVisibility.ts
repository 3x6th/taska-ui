/** Keep a new refusal inside its own scroller while late fonts reflow it. */
export function keepManagementRefusalVisible(note: HTMLElement, field?: HTMLElement): () => void {
  const body = note.closest<HTMLElement>(".modal-body");
  if (!body) return () => {};
  let stopped = false;
  let frame = 0;
  const reveal = () => {
    if (stopped || !note.isConnected || body.clientHeight <= 0) return;
    const viewport = body.getBoundingClientRect();
    const scale = body.offsetHeight > 0 ? viewport.height / body.offsetHeight : 1;
    let top = viewport.top + (body.clientTop + 12) * scale;
    let bottom = viewport.top + (body.clientTop + body.clientHeight - 12) * scale;
    const bounds = note.getBoundingClientRect();
    let delta = (bounds.top + bounds.bottom - top - bottom) / 2;
    if (field && body.contains(field)) {
      const input = field.getBoundingClientRect();
      const unionTop = Math.min(input.top, bounds.top);
      const unionBottom = Math.max(input.bottom, bounds.bottom);
      const spare = body.clientHeight * scale - (unionBottom - unionTop);
      if (spare >= 0) {
        // Shrink the reserve before sacrificing a pair that fits the real viewport.
        const margin = Math.min(12 * scale, spare / 2);
        top = viewport.top + body.clientTop * scale + margin;
        bottom = viewport.top + (body.clientTop + body.clientHeight) * scale - margin;
      }
      // Show both when they fit. In a long form, keep the focused control visible.
      const first = spare >= 0 ? unionTop : input.top;
      const last = spare >= 0 ? unionBottom : input.bottom;
      delta = Math.max(last - bottom, Math.min(delta, first - top));
    }
    body.scrollTop += delta / scale;
  };
  const schedule = () => {
    if (stopped) return;
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(reveal);
  };
  const observer = new ResizeObserver(schedule);
  observer.observe(body);
  observer.observe(note);
  if (note.parentElement !== body && note.parentElement) observer.observe(note.parentElement);
  const stop = () => {
    stopped = true;
    cancelAnimationFrame(frame);
    observer.disconnect();
    for (const event of ["wheel", "touchstart", "pointerdown", "keydown"]) body.closest(".modal")?.removeEventListener(event, stop, true);
  };
  // Do not pull a person back after they start browsing or correcting the form.
  for (const event of ["wheel", "touchstart", "pointerdown", "keydown"]) body.closest(".modal")?.addEventListener(event, stop, true);
  reveal();
  schedule();
  void document.fonts?.ready.then(schedule);
  return stop;
}
