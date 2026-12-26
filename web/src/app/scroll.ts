import type { RouterScrollBehavior } from 'vue-router';

// All in milliseconds, and measured by timers: on a busy phone the looks come later than planned.
const lookEvery = 50;
/** No wait lasts longer. An answer from the API takes 15 seconds at most (api/client.ts). */
const longestWait = 15_500;
/** This long after the loading blocks are gone, the wait is over. */
const longestWithoutLoading = 3000;
/** This long without a change of height, and the page is as long as it gets. */
const settledAfter = 500;
/** Nobody reacts to a new page faster than this. */
const reactionTime = 200;
let stopWaiting: (() => void) | undefined;

/** LoadingBlocks.vue carries this mark. Blocks that are not displayed, as with v-show, do not count. */
const loading = (): boolean =>
  [...document.querySelectorAll('main [data-loading]')].some((blocks) => blocks.checkVisibility());

const pageHeight = (): number => document.documentElement.scrollHeight;

/** Tells whether something has been true at every look for "time". */
function lasting(time: number) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let reached = false;
  const reset = (): void => {
    clearTimeout(timer);
    timer = undefined;
    reached = false;
  };
  const look = (isTrue: boolean): boolean => {
    if (isTrue) timer ??= setTimeout(() => (reached = true), time);
    else reset();
    return reached;
  };
  return { look, reset };
}

/**
 * Waits until "ready", because pages grow while they load, but not longer than 3 seconds after the
 * loading blocks are gone, and never longer than 15.5 seconds. "settled" is true when the page has
 * loaded and stopped growing. False when the driver scrolls or opens another page first: then the
 * position is no longer ours to set.
 */
function waitUntil(ready: (settled: boolean) => boolean): Promise<boolean> {
  stopWaiting?.();
  if (ready(false)) return Promise.resolve(true);
  return new Promise((resolve) => {
    const gestures = ['wheel', 'touchstart', 'keydown', 'pointerdown'];
    const finish = (result: boolean): void => {
      stopWaiting = undefined;
      clearInterval(poll);
      clearTimeout(reaction);
      clearTimeout(limit);
      loaded.reset();
      still.reset();
      for (const name of gestures) removeEventListener(name, gesture);
      resolve(result);
    };
    const stop = (): void => finish(false);
    let early = true;
    const reaction = setTimeout(() => (early = false), reactionTime);
    const limit = setTimeout(() => finish(true), longestWait);
    const gesture = (event: Event): void => {
      if (event.type === 'wheel') {
        // Not meant for this page: Safari's engine can deliver the last wheel events of the page
        // before after it has changed, and a sideways swipe on a touchpad is a way to go back.
        const { deltaX, deltaY } = event as WheelEvent;
        if (early || Math.abs(deltaX) > Math.abs(deltaY)) return;
      }
      stop();
    };
    const loaded = lasting(longestWithoutLoading);
    const still = lasting(settledAfter);
    let before = pageHeight();
    loaded.look(!loading());
    const poll = setInterval(() => {
      const done = !loading();
      const height = pageHeight();
      const settled = still.look(done && height === before);
      before = height;
      if (loaded.look(done) || ready(settled)) finish(true);
    }, lookEvery);
    for (const name of gestures) addEventListener(name, gesture, { passive: true });
    stopWaiting = stop;
  });
}

/** True when the page is long enough for "top", or has stopped growing short of it. */
function longEnoughFor(top: number): (settled: boolean) => boolean {
  return (settled) => {
    const height = pageHeight();
    // One pixel, because scrollHeight is rounded and positions are not.
    if (height + 1 >= top + innerHeight) return true;
    // The window can be taller than before, as when a phone hides its address bar. A page that only
    // fills the window (base.css) has no position to go back to yet, so there is no hurry. A list can
    // also be much shorter than before: then go to its end now, not when the driver is reading.
    return settled && height > innerHeight;
  };
}

/** Back returns to the same position, "#part" goes to that part, and a new page starts at the top. */
export const scrollBehavior: RouterScrollBehavior = async (to, from, saved) => {
  // On a page that is now shorter, the browser goes to the end: as near as possible.
  if (saved) return (await waitUntil(longEnoughFor(saved.top))) && saved;
  if (to.hash) {
    // The router has decoded it already.
    const part = (): HTMLElement | null => document.getElementById(to.hash.slice(1));
    const el = (await waitUntil(() => part() !== null)) ? part() : null;
    return el ? { el } : false;
  }
  stopWaiting?.();
  return to.path === from.path ? false : { top: 0 };
};
