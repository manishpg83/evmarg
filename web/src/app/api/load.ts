import { onScopeDispose, ref, shallowRef, watch, type Ref, type WatchSource } from 'vue';
import { ApiError } from './client.ts';

export interface Loaded<T> {
  /** Stays on screen while it is loaded again, and when that fails (FC-5). */
  data: Readonly<Ref<T | undefined>>;
  error: Readonly<Ref<ApiError | undefined>>;
  loading: Readonly<Ref<boolean>>;
  reload: () => Promise<void>;
}

/**
 * Loads data for a component, now and again when "source" changes. A newer request stops an older
 * one, and so does leaving the page.
 *
 *   const { data, error, loading, reload } = useLoad(
 *     (signal) => api.getState(props.state, signal),
 *     () => props.state,
 *   );
 */
export function useLoad<T>(
  load: (signal: AbortSignal) => Promise<T>,
  source?: WatchSource<unknown>,
): Loaded<T> {
  const data = shallowRef<T>();
  const error = shallowRef<ApiError>();
  const loading = ref(false);
  let current: AbortController | undefined;

  const reload = async (): Promise<void> => {
    current?.abort();
    const mine = new AbortController();
    current = mine;
    loading.value = true;
    try {
      const answer = await load(mine.signal);
      if (current !== mine) return;
      data.value = answer;
      error.value = undefined;
    } catch (problem) {
      if (current !== mine) return;
      // Anything else is a mistake in our code. The driver sees the general message.
      if (!(problem instanceof ApiError)) console.error(problem);
      error.value = problem instanceof ApiError ? problem : new ApiError('internal_error');
    }
    loading.value = false;
  };

  if (source) {
    watch(source, () => {
      data.value = undefined;
      error.value = undefined;
      void reload();
    });
  }
  onScopeDispose(() => {
    current?.abort();
    current = undefined;
  });
  void reload();
  return { data, error, loading, reload };
}
