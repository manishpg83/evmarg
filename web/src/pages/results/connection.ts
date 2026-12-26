import { onScopeDispose, ref, type Ref } from 'vue';

/** True while the browser has no connection. "onReturn" is called when it is back (FC-5). */
export function useOffline(onReturn: () => void): Ref<boolean> {
  const offline = ref(!navigator.onLine);
  const changed = (): void => {
    offline.value = !navigator.onLine;
    if (!offline.value) onReturn();
  };
  addEventListener('online', changed);
  addEventListener('offline', changed);
  onScopeDispose(() => {
    removeEventListener('online', changed);
    removeEventListener('offline', changed);
  });
  return offline;
}
