export function measureSidebarSessionTitle(box: HTMLElement | null, inner: HTMLElement | null): void {
  if (box === null || inner === null) return;
  const over = inner.scrollWidth - box.clientWidth;
  if (over <= 2) {
    box.classList.remove('scrollable');
    return;
  }
  const fade = parseFloat(getComputedStyle(box).getPropertyValue('--sb-fade'));
  const distance = over + (Number.isFinite(fade) ? fade : 0) + 8;
  box.style.setProperty('--sb-scroll-d', `${-distance}px`);
  box.style.setProperty('--sb-scroll-dur', `${Math.round(distance * 25)}ms`);
  box.classList.add('scrollable');
}
