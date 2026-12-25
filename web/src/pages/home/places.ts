import { computed, onScopeDispose, ref, shallowRef, watch, type Ref } from 'vue';
import { api, ApiError, type Place } from '../../app/api/client.ts';

const shortest = 3;
const pause = 250;

/** Places that match the typed text (AC-105), asked for as the contract says. */
export function usePlaces(text: Readonly<Ref<string>>) {
  const typed = computed(() => text.value.trim());
  const longEnough = computed(() => [...typed.value].length >= shortest);
  /** Undefined until there is an answer. Stays on screen while more is typed. */
  const places = shallowRef<Place[]>();
  const error = shallowRef<ApiError>();
  /** True when "places" or "error" belongs to the text as it is now. */
  const current = ref(false);
  let request: AbortController | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;

  function stop(): void {
    clearTimeout(timer);
    request?.abort();
    request = undefined;
    current.value = false;
  }

  /** Asks at once. False when newer text took its place. */
  async function search(): Promise<boolean> {
    stop();
    const mine = new AbortController();
    request = mine;
    try {
      const answer = await api.searchPlaces(typed.value, mine.signal);
      if (request !== mine) return false;
      places.value = answer;
      error.value = undefined;
    } catch (problem) {
      if (request !== mine) return false;
      if (!(problem instanceof ApiError)) console.error(problem);
      places.value = undefined;
      error.value = problem instanceof ApiError ? problem : new ApiError('internal_error');
    }
    current.value = true;
    return true;
  }

  watch(typed, () => {
    stop();
    if (longEnough.value) {
      timer = setTimeout(() => void search(), pause);
    } else {
      places.value = undefined;
      error.value = undefined;
    }
  });
  onScopeDispose(stop);
  return { places, error, current, longEnough, search };
}
