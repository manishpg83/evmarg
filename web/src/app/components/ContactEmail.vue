<script setup lang="ts">
import { computed, onBeforeUpdate, onUpdated, useTemplateRef } from 'vue';
import { useI18n } from 'vue-i18n';
import { useSite } from '../api/site.ts';

/** The contact address, as a link that opens a new email (AC-117, AC-118). */
const { subject = undefined } = defineProps<{ subject?: string }>();
const { t } = useI18n();
const { data: site, error, reload } = useSite();

const address = computed(() => site.value?.contactEmail);
const href = computed(() => {
  const query = subject ? `?subject=${encodeURIComponent(subject)}` : '';
  return `mailto:${address.value}${query}`;
});

// "Try again" goes away when it works, and the browser then forgets the position of the keyboard.
// It moves to what came in its place, as in LoadFailure.vue.
const again = useTemplateRef('again');
const answer = useTemplateRef('answer');
let hadFocus = false;
onBeforeUpdate(() => {
  hadFocus = again.value !== null && again.value === document.activeElement;
});
onUpdated(() => {
  if (!hadFocus || !answer.value || document.activeElement !== document.body) return;
  // The placeholder is plain text, which cannot have the focus by itself.
  if (!address.value) answer.value.tabIndex = -1;
  answer.value.focus({ preventScroll: true });
});
</script>

<template>
  <a v-if="address" ref="answer" :href="href">{{ address }}</a>
  <b v-else-if="site" ref="answer">{{ t('app.contact.notSupplied') }}</b>
  <span v-else-if="error" role="alert">
    {{ t('app.contact.failed') }}
    <button ref="again" type="button" class="again" @click="reload">
      {{ t('app.tryAgain') }}
    </button>
  </span>
  <span v-else>{{ t('app.contact.loading') }}</span>
</template>

<style scoped>
.again {
  min-height: 24px;
  padding: 0;
  border: 0;
  background: none;
  color: var(--c-link);
  font: inherit;
  text-decoration: underline;
  cursor: pointer;
}
</style>
