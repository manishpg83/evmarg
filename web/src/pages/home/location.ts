import { onScopeDispose, ref } from 'vue';

/** FC-1 */
const longestWait = 10_000;

/**
 * The device location, asked for only when find() is called (AC-1). "found" gets the position.
 *
 * The browser's own limit starts after the driver has answered its question, and some browsers never
 * say that the question was closed. So the page stops waiting by itself as well. A position that
 * comes later is still used, because the driver may have taken longer to press "Allow".
 */
export function useLocation(found: (lat: number, lon: number) => void) {
  const state = ref<'idle' | 'finding' | 'refused' | 'not-found'>('idle');
  let attempt = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  function cancel(): void {
    attempt++;
    clearTimeout(timer);
    if (state.value === 'finding') state.value = 'idle';
  }

  function find(): void {
    cancel();
    const mine = attempt;
    const fail = (reason: 'refused' | 'not-found'): void => {
      if (mine !== attempt) return;
      clearTimeout(timer);
      state.value = reason;
    };
    state.value = 'finding';
    timer = setTimeout(() => fail('not-found'), longestWait);
    // Not every browser has it.
    const { geolocation } = navigator as Partial<Navigator>;
    if (!geolocation) return fail('not-found');
    geolocation.getCurrentPosition(
      ({ coords }) => {
        if (mine !== attempt) return;
        cancel();
        found(coords.latitude, coords.longitude);
      },
      ({ code }) => fail(code === 1 ? 'refused' : 'not-found'),
      { timeout: longestWait },
    );
  }

  onScopeDispose(cancel);
  return { state, find, cancel };
}
