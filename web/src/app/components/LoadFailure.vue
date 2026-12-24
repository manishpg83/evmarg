<script setup lang="ts">
import { computed } from 'vue';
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
</script>

<template>
  <div>
    <BaseMessage :kind="error.kind === 'failed' ? 'error' : 'warning'" role="alert">
      <p>{{ message }}</p>
    </BaseMessage>
    <div class="actions">
      <BaseButton @click="$emit('retry')">{{ t('app.tryAgain') }}</BaseButton>
      <slot />
    </div>
  </div>
</template>
