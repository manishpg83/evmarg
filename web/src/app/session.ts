import { ref, watch, type Ref } from 'vue';

/**
 * A value that lasts until the tab is closed, also when the page is loaded again. It never leaves
 * the device. Call it once, at the top of a module, and import the result where it is needed.
 */
export function sessionRef<T>(name: string, first: () => T): Ref<T> {
  const key = `evmarg-${name}`;
  const read = (): T => {
    try {
      const kept = sessionStorage.getItem(key);
      return kept === null ? first() : (JSON.parse(kept) as T);
    } catch {
      return first();
    }
  };
  const value = ref(read()) as Ref<T>;
  watch(
    value,
    (now) => {
      try {
        sessionStorage.setItem(key, JSON.stringify(now));
      } catch {
        // Storage is full or switched off. The value still lasts until the page is loaded again.
      }
    },
    { deep: true, flush: 'sync' },
  );
  return value;
}
