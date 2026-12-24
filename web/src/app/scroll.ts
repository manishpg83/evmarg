import type { RouterScrollBehavior } from 'vue-router';

const pollEvery = 50;
/** This many looks at a page that is not loading, and the wait is over (3 seconds). */
const longestWait = 60;
/** This many looks at one without a change of height, and it is as long as it gets (half a second). */
const settledAfter = 10;
/** Nobody reacts to a new page faster than this. */
const reactionTime = 200;
let stopWaiting: (() => void) | undefined;

/** LoadingBlocks.vue carries this mark, so a page has nothing to do for it. */
const loading = (): boolean => document.querySelector('main [data-loading]') !== null;

/**
 * Waits until "ready", because pages grow while they load, but not longer than 3 seconds after the
 * loading blocks are gone. False when the driver scrolls or opens another page first: then the
 * position is no longer ours to set.
 */
function waitUntil(ready: () => boolean): Promise<boolean> {
  stopWaiting?.();
  if (ready()) return Promise.resolve(true);
  return new Promise((resolve) => {
    const gestures = ['wheel', 'touchstart', 'keydown', 'pointerdown'];
    const finish = (result: boolean): void => {
      stopWaiting = undefined;
      clearInterval(poll);
      clearTimeout(reaction);
      for (const name of gestures) removeEventListener(name, gesture);
      resolve(result);
    };
    const stop = (): void => finish(false);
    let early = true;
    const reaction = setTimeout(() => (early = false), reactionTime);
    const gesture = (event: Event): void => {
      if (event.type === 'wheel') {
        // Not meant for this page: Safari's engine can deliver the last wheel events of the page
        // before after it has changed, and a sideways swipe on a touchpad is a way to go back.
        const { deltaX, deltaY } = event as WheelEvent;
        if (early || Math.abs(deltaX) > Math.abs(deltaY)) return;
      }
      stop();
    };
    let looks = 0;
    const poll = setInterval(() => {
      looks = loading() ? 0 : looks + 1;
      if (ready() || looks >= longestWait) finish(true);
    }, pollEvery);
    for (const name of gestures) addEventListener(name, gesture, { passive: true });
    stopWaiting = stop;
  });
}

/** True when the page is long enough for "top", or has stopped growing just short of it. */
function longEnoughFor(top: number): () => boolean {
  let before = 0;
  let looks = 0;
  return () => {
    const height = document.documentElement.scrollHeight;
    // One pixel, because scrollHeight is rounded and positions are not.
    if (height + 1 >= top + innerHeight) return true;
    looks = height === before && !loading() ? looks + 1 : 0;
    before = height;
    // The window can be taller than before, as when a phone hides its address bar. A page that only
    // fills the window (base.css) has no position to go back to yet, so there is no hurry.
    return height > Math.max(top, innerHeight) && looks >= settledAfter;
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
