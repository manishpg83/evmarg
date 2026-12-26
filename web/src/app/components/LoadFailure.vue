<script setup lang="ts">
import { computed, onBeforeUnmount, onUnmounted, useTemplateRef } from 'vue';
import { useI18n } from 'vue-i18n';
import type { ApiError } from '../api/client.ts';
import BaseButton from './BaseButton.vue';
import BaseMessage from './BaseMessage.vue';

// Says why something could not be loaded and offers "Try again". The page can replace the text for
// a failure on our side ("failed-text"), and add buttons in the slot. A 404 has its own wording on
// each page, so handle error.kind "not-found" before this.
const { error, failedText = undefined } = defineProps<{ error: ApiError; failedText?: string }>();
defineEmits<{ retry: [] }>();
const { t } = useI18n();

const message = computed(() => {
  if (error.kind === 'offline') return t('app.failure.offline');
  if (error.kind === 'limit') return t('app.failure.limit');
  // For a page that did not handle it. The fault is not ours, so do not say so.
  if (error.kind === 'not-found') return t('app.notFound.title');
  return failedText ?? t('app.failure.failed');
});

// "Try again" goes away with this message, and the browser then forgets the position of the
// keyboard. It moves to the heading above, or to the section when that has no heading above.
const root = useTemplateRef('root');
let next: HTMLElement | null = null;
onBeforeUnmount(() => {
  const message = root.value;
  if (!message?.contains(document.activeElement)) return;
  const section = message.closest<HTMLElement>('section, dialog, main');
  const above = [...(section?.querySelectorAll<HTMLElement>('h1, h2, h3') ?? [])].filter(
    (heading) => heading.compareDocumentPosition(message) & Node.DOCUMENT_POSITION_FOLLOWING,
  );
  next = above.at(-1) ?? section;
});
onUnmounted(() => {
  // A page that takes its heading away too, or has moved the focus itself, decides for itself.
  if (!next?.isConnected || document.activeElement !== document.body) return;
  if (!next.hasAttribute('tabindex')) next.tabIndex = -1;
  next.focus({ preventScroll: true });
});
</script>

<template>
  <div ref="root">
    <BaseMessage :kind="error.kind === 'failed' ? 'error' : 'warning'" role="alert">
      <p>{{ message }}</p>
    </BaseMessage>
    <div class="actions">
      <BaseButton @click="$emit('retry')">{{ t('app.tryAgain') }}</BaseButton>
      <slot />
    </div>
  </div>
</template>
