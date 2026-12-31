<script setup lang="ts">
import { computed, nextTick, ref, useTemplateRef, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { onBeforeRouteLeave, RouterLink, useRouter } from 'vue-router';
import type { Place } from '../../app/api/client.ts';
import BaseButton from '../../app/components/BaseButton.vue';
import BaseIcon from '../../app/components/BaseIcon.vue';
import BaseMessage from '../../app/components/BaseMessage.vue';
import { searchOrigin, type SearchOrigin } from '../../app/search-origin.ts';
import CoveredAreas from './CoveredAreas.vue';
import { useLocation } from './location.ts';
import PlaceMessage from './PlaceMessage.vue';
import { usePlaces } from './places.ts';

const { t } = useI18n();
const router = useRouter();
const field = useTemplateRef('field');
const suggestions = useTemplateRef('suggestions');

const text = ref('');
const { places, error, current, longEnough, search } = usePlaces(text);
const {
  state: location,
  find,
  cancel,
} = useLocation((lat, lon) => open({ kind: 'device', lat, lon }));
/** "Use my location" was pressed without a connection. */
const offline = ref(false);
/** Goes up with each press that starts a search, so that a running Search sees a later one. */
let pressed = 0;
/** Set while the results page loads. "before" is the origin to go back to if that is stopped. */
let opening: { before: SearchOrigin | null } | undefined;
/** "Search" was pressed with fewer than 3 letters. */
const tooShort = ref(false);

const searchHref = router.resolve({ name: 'search' }).href;
/** Names that more than one suggestion has. They need the district as well. */
const repeated = computed(() => {
  const names = (places.value ?? []).map(({ name }) => name);
  return new Set(names.filter((name, i) => names.indexOf(name) !== i));
});

function open(origin: SearchOrigin): void {
  cancel();
  pressed++;
  const mine = (opening = { before: opening ? opening.before : searchOrigin.value });
  searchOrigin.value = origin;
  router
    .push({ name: 'search' })
    // App.vue says so when the page cannot be opened. Its "Try again" needs the origin.
    .catch(() => undefined)
    .finally(() => {
      if (opening === mine) opening = undefined;
    });
}
// Another link was pressed while the results page loads. That page is not ours to stop.
onBeforeRouteLeave((to) => {
  if (to.name !== 'search') opening = undefined;
});

/** The driver chose something else: stops the search for the location and the opening of results. */
function overrule(): void {
  cancel();
  if (!opening) return;
  searchOrigin.value = opening.before;
  opening = undefined;
  // The router drops the page it is loading when it is sent somewhere else, also to where it is.
  void router.push(router.currentRoute.value.fullPath);
}
const choose = ({ id, name }: Place): void => open({ kind: 'place', placeId: id, name });

function locate(): void {
  pressed++;
  if (location.value === 'finding') return;
  // The results for the position are already loading, so there is nothing to find again.
  if (opening && searchOrigin.value?.kind === 'device') return;
  overrule();
  offline.value = !navigator.onLine;
  if (!offline.value) find();
}

/** The "Try again" that was pressed goes away when it works. The keyboard then goes on from "to". */
async function keepFocus(to: () => HTMLElement | null): Promise<void> {
  await nextTick();
  if (document.activeElement === document.body) to()?.focus({ preventScroll: true });
}
async function locateAgain(): Promise<void> {
  locate();
  await keepFocus(() => document.querySelector<HTMLElement>(useButton));
}
async function searchAgain(): Promise<void> {
  overrule();
  if (await search()) await keepFocus(() => field.value);
}

// The browser's v-model waits for the end of a word on many phone keyboards, so read each change.
function type(event: Event): void {
  text.value = (event.target as HTMLInputElement).value;
  tooShort.value = false;
  offline.value = false;
  // The driver chose the other way to search. A position must not take them away from it.
  overrule();
}

async function submit(): Promise<void> {
  // The later press wins, also when the driver still has to choose or type more.
  overrule();
  tooShort.value = !longEnough.value;
  if (tooShort.value) return;
  const mine = ++pressed;
  // Also after a failure: the service or the connection may be back (FC-5, FC-7).
  if ((!current.value || error.value) && !(await search())) return;
  // The driver chose "Use my location" while this was running. The suggestions are shown all the same.
  if (mine !== pressed) return;
  const found = places.value ?? [];
  // The results name the place the driver chose, so an incomplete name goes to the suggestions.
  const typed = text.value.trim().toLocaleLowerCase();
  const exact = found.filter(({ name }) => name.toLocaleLowerCase() === typed);
  if (exact.length === 1) return choose(exact[0]!);
  await nextTick();
  suggestions.value?.querySelector('a')?.focus({ preventScroll: true });
}

// FC-1: the cursor goes to the place field, unless the driver is already somewhere else. A press on
// plain text is not: it focuses the part around it that has tabindex -1, such as the covered areas.
const useButton = '[data-use-location]';
watch(location, async (now) => {
  if (now !== 'refused' && now !== 'not-found') return;
  await nextTick();
  const active = document.activeElement;
  if (!active || active === document.body || active.matches(`[tabindex="-1"], ${useButton}`)) {
    field.value?.focus({ preventScroll: true });
  }
});
</script>

<template>
  <div>
    <section class="hero">
      <div class="hero-layout">
        <div class="hero-copy">
          <h1>{{ t('app.titles.home') }}</h1>
          <p>{{ t('home.intro') }}</p>
          <div class="route-art" aria-hidden="true">
            <svg viewBox="0 0 360 112" fill="none">
              <path
                d="M4 78h92l40-46h80l42 46h98"
                stroke="currentColor"
                stroke-width="2"
                stroke-dasharray="6 8"
              />
              <circle
                cx="96"
                cy="78"
                r="8"
                fill="var(--c-ink)"
                stroke="var(--c-surface)"
                stroke-width="3"
              />
              <circle
                cx="258"
                cy="78"
                r="8"
                fill="var(--c-ink)"
                stroke="var(--c-surface)"
                stroke-width="3"
              />
              <rect x="163" y="12" width="34" height="70" rx="4" fill="var(--c-surface)" />
              <path d="M175 25h10v15h-10zM180 48l-5 10h6l-2 8 7-11h-5l2-7z" fill="var(--c-ink)" />
              <path
                d="M197 27h7a8 8 0 0 1 8 8v22a8 8 0 0 0 8 8h4"
                stroke="var(--c-surface)"
                stroke-width="2"
              />
              <path
                d="M22 98h44M294 98h34"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
              />
            </svg>
          </div>
        </div>
        <div class="search-panel">
          <div role="status">
            <BaseMessage v-if="offline" kind="warning">
              <p>{{ t('home.offline') }}</p>
              <BaseButton @click="locateAgain">{{ t('app.tryAgain') }}</BaseButton>
            </BaseMessage>
            <BaseMessage
              v-else-if="location === 'refused' || location === 'not-found'"
              kind="warning"
            >
              <i18n-t
                :keypath="
                  location === 'refused' ? 'home.location.refused' : 'home.location.notFound'
                "
                tag="p"
                scope="global"
              >
                <template #browse>
                  <RouterLink :to="{ name: 'states' }">{{ t('home.browse') }}</RouterLink>
                </template>
              </i18n-t>
            </BaseMessage>
          </div>
          <BaseButton
            main
            class="big"
            data-use-location
            :aria-disabled="location === 'finding' || undefined"
            @click="locate"
          >
            <BaseIcon name="location" />
            {{ location === 'finding' ? t('home.location.finding') : t('home.location.use') }}
          </BaseButton>
          <div role="status">
            <p v-if="location === 'finding'">{{ t('home.location.wait') }}</p>
          </div>

          <form @submit.prevent="submit">
            <label for="place">{{ t('home.place.label') }}</label>
            <div class="row">
              <input
                id="place"
                ref="field"
                type="search"
                autocomplete="off"
                enterkeyhint="search"
                maxlength="80"
                aria-describedby="place-message"
                :value="text"
                @input="type"
              />
              <button class="search">{{ t('home.place.search') }}</button>
            </div>
            <PlaceMessage
              id="place-message"
              :too-short="tooShort"
              :found="places?.length"
              :error="error"
              @retry="searchAgain"
            />
            <template v-if="places?.length">
              <ul ref="suggestions" class="suggestions" :aria-label="t('home.place.list')">
                <li v-for="place in places" :key="place.id">
                  <a :href="searchHref" @click.prevent="choose(place)">
                    <span>{{ place.name }}</span>
                    <span v-if="repeated.has(place.name)" class="more">{{ place.context }}</span>
                    <span v-if="!place.covered" class="more">{{ t('home.place.notCovered') }}</span>
                  </a>
                </li>
              </ul>
              <i18n-t keypath="home.place.credit" tag="p" scope="global" class="credit">
                <template #source>
                  <a href="https://www.openstreetmap.org/copyright">{{
                    t('home.place.creditSource')
                  }}</a>
                </template>
              </i18n-t>
            </template>
          </form>
        </div>
      </div>
      <div class="lane" aria-hidden="true"></div>
    </section>
    <CoveredAreas />
  </div>
</template>

<style scoped>
.hero {
  padding: var(--s-6) var(--s-4) var(--s-5);
  background: var(--c-ink);
  color: var(--c-surface);
}

/* Light boxes on the dark panel */
.message,
.suggestions {
  --c-focus: var(--c-link);
}

.hero-layout {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: var(--s-6);
  align-items: center;
  max-width: 1120px;
  margin: 0 auto;
}

.hero-copy {
  max-width: 520px;
}

.hero-copy h1 {
  max-width: 13ch;
  margin-bottom: var(--s-4);
  font-size: clamp(var(--t-2xl), 5vw, 3.5rem);
  line-height: 1.12;
  text-wrap: balance;
}

.hero-copy > p {
  max-width: 40ch;
  color: var(--c-surface);
  font-size: 1.125rem;
}

.route-art {
  max-width: 360px;
  margin-top: var(--s-6);
  color: var(--c-line);
}

.route-art svg {
  display: block;
  width: 100%;
  height: auto;
}

.search-panel {
  padding: var(--s-5);
  border: 1px solid var(--c-line);
  border-radius: var(--r-m);
  background: var(--c-surface);
  box-shadow: var(--sh-1);
  color: var(--c-ink);
}

.big {
  width: 100%;
  min-height: 60px;
  margin: var(--s-2) 0 var(--s-4);
  font-size: var(--t-l);
}

label {
  display: block;
  margin-bottom: var(--s-1);
  font-weight: 700;
}

.row {
  display: flex;
  gap: var(--s-2);
}

input {
  flex: 1;
  min-width: 0;
  min-height: var(--tap);
  padding: 0 var(--s-3);
  border: 2px solid var(--c-control);
  border-radius: var(--r-m);
  background: var(--c-surface);
  color: var(--c-ink);
  font: 400 var(--t-m) / 1.4 var(--font);
}

.search {
  min-height: var(--tap);
  padding: var(--s-2) var(--s-4);
  border: 2px solid var(--c-ink);
  border-radius: var(--r-m);
  background: var(--c-surface);
  color: var(--c-ink);
  font: 700 var(--t-m) / 1.4 var(--font);
  cursor: pointer;
}

.search:hover {
  background: var(--c-link-soft);
}

.suggestions {
  margin: var(--s-2) 0 0;
  padding: 0;
  overflow: hidden;
  border-radius: var(--r-m);
  background: var(--c-surface);
  list-style: none;
}

.suggestions a {
  display: flex;
  flex-wrap: wrap;
  gap: 0 var(--s-3);
  align-items: center;
  justify-content: space-between;
  min-height: var(--tap);
  padding: var(--s-3);
  border-bottom: 1px solid var(--c-line);
  color: var(--c-ink);
}

.suggestions a:hover {
  background: var(--c-link-soft);
}

.suggestions a:focus-visible {
  outline-offset: -3px;
}

.more {
  color: var(--c-muted);
  font-size: var(--t-s);
}

.credit {
  margin: var(--s-2) 0 0;
  font-size: var(--t-s);
}

.credit a {
  color: var(--c-link);
}

.lane {
  max-width: 1120px;
  height: 4px;
  margin: var(--s-6) auto 0;
  background: repeating-linear-gradient(90deg, var(--c-brand) 0 40px, transparent 40px 72px);
}

@media (min-width: 960px) {
  .hero {
    padding: var(--s-7) var(--s-5) var(--s-6);
  }

  .hero-layout {
    grid-template-columns: minmax(0, 1fr) minmax(360px, 0.9fr);
    gap: clamp(var(--s-6), 8vw, 112px);
  }

  .search-panel {
    padding: var(--s-6);
  }

  .lane {
    margin-top: var(--s-7);
  }
}

@media (max-width: 420px) {
  .search-panel {
    padding: var(--s-4);
  }

  .row {
    flex-direction: column;
  }
}
</style>
