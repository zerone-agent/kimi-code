// @vitest-environment jsdom
import { createApp, type App, type Component } from 'vue';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import BrandLogo from '../../src/renderer/components/onboarding/BrandLogo.vue';
import KimiMascotPeek from '../../../../packages/app-components/src/KimiMascotPeek.vue';

let app: App | undefined;
let host: HTMLDivElement;

beforeEach(() => {
  vi.useFakeTimers();
  host = document.createElement('div');
  document.body.append(host);
});

afterEach(() => {
  app?.unmount();
  app = undefined;
  host.remove();
  vi.useRealTimers();
});

function mountBrand(component: Component): SVGSVGElement {
  app = createApp(component);
  app.mount(host);
  return host.querySelector('svg')!;
}

describe.each([
  { name: 'BrandLogo', component: BrandLogo },
  { name: 'KimiMascotPeek', component: KimiMascotPeek },
])('$name', ({ component }) => {
  it('blinks for 300ms after a click and restarts the duration on another click', () => {
    const svg = mountBrand(component);
    expect(svg.classList.contains('blink-now')).toBe(false);

    svg.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(svg.classList.contains('blink-now')).toBe(true);
    vi.advanceTimersByTime(299);
    expect(svg.classList.contains('blink-now')).toBe(true);
    vi.advanceTimersByTime(1);
    expect(svg.classList.contains('blink-now')).toBe(false);

    svg.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    vi.advanceTimersByTime(200);
    svg.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(vi.getTimerCount()).toBe(1);
    vi.advanceTimersByTime(100);
    expect(svg.classList.contains('blink-now')).toBe(true);
    vi.advanceTimersByTime(199);
    expect(svg.classList.contains('blink-now')).toBe(true);
    vi.advanceTimersByTime(1);
    expect(svg.classList.contains('blink-now')).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('cancels a pending blink when the component unmounts', () => {
    const svg = mountBrand(component);
    svg.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(vi.getTimerCount()).toBe(1);

    app!.unmount();
    app = undefined;
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('KimiMascotPeek entrance', () => {
  it('keeps entrance and blink durations independent when replaying the public entrance action', () => {
    app = createApp(KimiMascotPeek);
    const mascot = app.mount(host) as InstanceType<typeof KimiMascotPeek>;
    const svg = host.querySelector('svg')!;

    mascot.playEntrance();
    expect(svg.classList.contains('peek-enter')).toBe(true);
    vi.advanceTimersByTime(400);
    mascot.playEntrance();
    svg.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(vi.getTimerCount()).toBe(2);

    vi.advanceTimersByTime(299);
    expect(svg.classList.contains('blink-now')).toBe(true);
    expect(svg.classList.contains('peek-enter')).toBe(true);
    vi.advanceTimersByTime(1);
    expect(svg.classList.contains('blink-now')).toBe(false);
    expect(svg.classList.contains('peek-enter')).toBe(true);
    expect(vi.getTimerCount()).toBe(1);

    vi.advanceTimersByTime(399);
    expect(svg.classList.contains('peek-enter')).toBe(true);
    vi.advanceTimersByTime(1);
    expect(svg.classList.contains('peek-enter')).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('cancels both animations when unmounted during entrance and blink', () => {
    app = createApp(KimiMascotPeek);
    const mascot = app.mount(host) as InstanceType<typeof KimiMascotPeek>;
    mascot.playEntrance();
    host.querySelector('svg')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(vi.getTimerCount()).toBe(2);

    app.unmount();
    app = undefined;
    expect(vi.getTimerCount()).toBe(0);
  });
});
