import { onBeforeUnmount, onMounted, onUpdated } from 'vue';
import type { Visit } from './visit.ts';

/** No longer than this for the router to set the position (scroll.ts), once the list is there. */
const longestWait = 1000;
/** In pixels. Nobody sees a smaller move, and any real change above the list is larger. */
const smallestMove = 1;

/**
 * Keeps the list in its place on the screen when something above it comes, goes or changes, such as a
 * message.
 *
 * After Back or a reload the router goes to a distance from the top of the page, and what is above
 * the list may be different by then. So "visit" remembers where the list started. On return the list
 * starts there again, until the router has set the position. Then it moves to its real place, and the
 * page scrolls with it.
 */
export function useListPosition(
  elements: { pane: () => HTMLElement | null; list: () => HTMLElement | undefined },
  visit: Visit,
  updating: () => boolean,
): void {
  /** Where the list has to start until the position is set. */
  let held = visit.listStart;
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** At the last look */
  let last: { start: number; scrolled: number } | undefined;
  let observer: ResizeObserver | undefined;

  const paneTop = (): number => elements.pane()?.getBoundingClientRect().top ?? 0;

  /** While the list is held, the browser must not scroll to keep what is above it in its place. */
  function browserKeeps(on: boolean): void {
    elements.pane()?.parentElement?.style.setProperty('overflow-anchor', on ? '' : 'none');
  }

  /** Undefined without a list on the screen, as in map view on a phone. */
  function startOf(list = elements.list()): number | undefined {
    if (!list?.getClientRects().length) return undefined;
    return list.getBoundingClientRect().top - paneTop();
  }

  /**
   * Undefined at the top of the page, where there is nothing to restore. Each change of "visit" is
   * written to the browser's history, and browsers limit how often a page may do that. Beyond the
   * limit a link to a station gets no entry, and Back does not return here. Firefox measures the same
   * place a tiny fraction of a pixel differently at each scroll, so that must not count as a change.
   */
  function remember(start: number | undefined): void {
    const known = visit.listStart;
    const same =
      start !== undefined && known !== undefined && Math.abs(start - known) < smallestMove;
    if (!same) visit.listStart = start;
  }

  function look(): void {
    if (held !== undefined) return;
    const start = startOf();
    const moved = start === undefined || !last ? 0 : start - last.start;
    // Most browsers have scrolled the page already, but Safari does not always. Not near
    // the top of the page, where a new message should be seen.
    if (moved && last!.scrolled === scrollY && paneTop() < 0) scrollBy(0, moved);
    last = start === undefined ? undefined : { start, scrolled: scrollY };
    remember(scrollY > 0 ? start : undefined);
  }

  function hold(): void {
    if (held === undefined) return;
    const list = elements.list();
    if (!list) {
      // Without a list there will be no position to restore.
      if (!updating()) held = undefined;
      return;
    }
    browserKeeps(false);
    list.style.paddingTop = '';
    list.style.marginTop = '';
    const start = startOf(list);
    if (start === undefined) return release();
    const missing = held - start;
    // A positive margin would become one with the margin above it.
    if (missing > 0) list.style.paddingTop = `${missing}px`;
    else if (missing < 0) list.style.marginTop = `${missing}px`;
    timer ??= setTimeout(release, longestWait);
  }

  function release(): void {
    const from = held;
    held = undefined;
    clearTimeout(timer);
    const list = elements.list();
    if (list && from !== undefined) {
      const before = from + paneTop();
      list.style.paddingTop = '';
      list.style.marginTop = '';
      const start = startOf(list);
      // Measured on the screen, in case the browser has scrolled the page already.
      if (start !== undefined && scrollY > 0) scrollBy(0, start + paneTop() - before);
    }
    browserKeeps(true);
    look();
  }

  function scrolled(): void {
    // Before the list is there, it is only the browser that shortens the page.
    if (held === undefined) look();
    else if (timer !== undefined) release();
  }

  onMounted(() => {
    hold();
    observer = new ResizeObserver(look);
    observer.observe(elements.pane()!);
    addEventListener('scroll', scrolled, { passive: true });
  });
  onUpdated(hold);
  onBeforeUnmount(() => {
    clearTimeout(timer);
    observer?.disconnect();
    removeEventListener('scroll', scrolled);
  });
}
