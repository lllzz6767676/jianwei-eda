/** Move the reader's own EDA dialog using the host's position API. Docked panels keep their native behavior. */
export function enableReaderDrag(frameId: string): void {
  if (typeof eda.sys_IFrame?.modifyIFrame !== 'function') return;
  const frame = window.frameElement;
  const box = frame?.closest<HTMLElement>('[id$="_dialog_box"]');
  const header = box?.querySelector<HTMLElement>('[data-dialog-tagitem="lc_modal_dialog__header"]');
  const host = box?.ownerDocument.defaultView;
  if (!box || !header || !host ||
      frame?.parentElement?.id !== 'iframeContainer' + box.id.slice(0, -'_dialog_box'.length)) return;

  const listeners = new AbortController();
  const options = { capture: true, signal: listeners.signal };
  let drag: { pointer: number; x: number; y: number; left: number; top: number; width: number; height: number } | undefined;
  let last: { x: number; y: number } | undefined;
  function position(event: PointerEvent) {
    if (!drag || event.pointerId !== drag.pointer) return;
    const clamp = (n: number, limit: number) => Math.max(0, Math.min(Math.round(n), limit));
    const x = clamp(drag.left + event.clientX - drag.x, host!.innerWidth - drag.width);
    const y = clamp(drag.top + event.clientY - drag.y, host!.innerHeight - drag.height);
    if (x === (last?.x ?? drag.left) && y === (last?.y ?? drag.top)) return;
    // Paint the dialog on the input event. A round trip through EDA's API per frame stutters on desktop.
    last = { x, y };
    box!.style.position = 'fixed';
    box!.style.left = x + 'px';
    box!.style.top = y + 'px';
  }
  function release() {
    if (!drag) return;
    const { pointer } = drag;
    drag = undefined;
    if (header!.hasPointerCapture(pointer)) header!.releasePointerCapture(pointer);
    if (last && !listeners.signal.aborted) void eda.sys_IFrame.modifyIFrame(frameId, last).catch(() => {});
    last = undefined;
  }
  header.addEventListener('pointerdown', event => {
    const target = event.target as Element | null;
    if (drag || !event.isPrimary || event.button !== 0 ||
        target?.closest('button, a, input, i, svg, [role="button"], [data-tab-key]')) return;
    const rect = box.getBoundingClientRect();
    header.setPointerCapture(event.pointerId);
    drag = { pointer: event.pointerId, x: event.clientX, y: event.clientY,
      left: rect.left, top: rect.top, width: rect.width, height: rect.height };
    if (event.pointerType !== 'mouse') event.preventDefault();
  }, options);
  header.addEventListener('mousedown', event => {
    if (!drag) return;
    // EDA has already raised the window in its ancestor capture listener.
    event.stopPropagation();
    event.preventDefault();
  }, options);
  header.addEventListener('pointermove', position, options);
  header.addEventListener('pointerup', event => {
    if (drag?.pointer !== event.pointerId) return;
    position(event);
    release();
  }, options);
  for (const name of ['pointercancel', 'lostpointercapture'] as const)
    header.addEventListener(name, event => { if (drag?.pointer === event.pointerId) release(); }, options);
  host.addEventListener('blur', release, options);
  listeners.signal.addEventListener('abort', release, { once: true });
  window.addEventListener('pagehide', () => listeners.abort(), { once: true });
}
