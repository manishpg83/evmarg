<script setup lang="ts">
import { ref } from 'vue';
import { useI18n } from 'vue-i18n';
import BaseButton from '../../app/components/BaseButton.vue';

/** Something a driver may want elsewhere, with a Copy button (AC-28, AC-113). */
const { value, copyLabel } = defineProps<{
  value: string;
  /** What the button copies, such as "Copy address" */
  copyLabel: string;
}>();
const { t } = useI18n();
const result = ref<'copied' | 'failed'>();
let timer: ReturnType<typeof setTimeout> | undefined;

async function copy(): Promise<void> {
  clearTimeout(timer);
  // So that a second press is read out again.
  result.value = undefined;
  try {
    await navigator.clipboard.writeText(value);
    result.value = 'copied';
    timer = setTimeout(() => (result.value = undefined), 5000);
  } catch {
    // Refused by the browser, or not there at all.
    result.value = 'failed';
  }
}
</script>

<template>
  <div class="copy">
    <div class="line">
      <div class="value"><slot /></div>
      <BaseButton :aria-label="copyLabel" @click="copy">{{ t('station.copy.button') }}</BaseButton>
    </div>
    <p role="status" class="small result">{{ result ? t(`station.copy.${result}`) : '' }}</p>
  </div>
</template>

<style scoped>
.copy + .copy {
  margin-top: var(--s-2);
}

.line {
  display: flex;
  gap: var(--s-2);
  align-items: center;
  justify-content: space-between;
}

.value {
  flex: 1;
  min-width: 0;
  overflow-wrap: anywhere;
  user-select: text;
}

.line > .button {
  flex: none;
  max-width: 50%;
}

.result {
  margin: 0;
}
</style>
