<script lang="ts">
/**
 *   waiting      not on the screen. Either nothing has been loaded yet, or the map stays as it was
 *   loading      the map is being loaded, or the settings are not known yet
 *   ready        it works
 *   failed       it could not be loaded, also while it is not on the screen. The box offers "Try
 *                again", and tries by itself when it comes back on the screen
 *   off          it is switched off (settings are null)
 */
export type MapState = 'waiting' | 'loading' | 'ready' | 'failed' | 'off';
/** Where the search was made from. Leave out "label" when that is the driver's own position. */
export interface SearchPoint {
  lat: number;
  lon: number;
  label?: string;
}
</script>

<script setup lang="ts">
/**
 * The map of the results page: markers, groups, pop-up and credit.
 *
 *   <StationMap
 *     class="map"
 *     :settings="siteError ? null : site?.map"
 *     :stations="result?.stations ?? []"
 *     :point="point"
 *     @state="mapState = $event"
 *   />
 *
 * - settings: "map" of useSite(). undefined while it is loading, null when there is no map. The map
 *   is opened again when a value in it changes. An equal copy changes nothing.
 * - stations: all of the result, not only those the list shows (AC-9). A result with other stations
 *   moves the map to show as many of them as it can. It cannot leave the region or zoom out past
 *   settings.minZoom (architecture.md, section 3). So near the end of the region, or on a wide or low
 *   map, markers can be cut off, under the buttons or out of view. The list has all of them.
 * - point: where distance is measured from, or null.
 * - @state: told at once and at each change. For "failed" and "off" the page shows
 *   map.unavailable.notice above the list (FC-6). The box says so too.
 *
 * The page needs the texts of "map" (router.ts loads them). The map code and the map file are only
 * loaded once the box has a size on the screen, so a map that CSS hides costs nothing. When it is
 * hidden again it stays as it was. Taking the component away stops everything.
 *
 * The box is 65vh and at least 420px high in every state. A class of the page can change that. The
 * credit is in its lower right corner, and with large text in a strip below the map (AC-45).
 * Everything the map tells is in the list as well, which is the way for keyboard and screen reader
 * (AC-43). Markers are buttons all the same.
 */
import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  ref,
  shallowRef,
  useTemplateRef,
  watch,
} from 'vue';
import { useI18n } from 'vue-i18n';
import type { MapSettings, StationSummary } from '../app/api/client.ts';
import BaseButton from '../app/components/BaseButton.vue';
import { useStationText } from '../app/station-text.ts';
import { languageTag } from '../i18n/index.ts';
import type { Engine } from './engine.ts';
import {
  cameraFor,
  closerThanFile,
  distanceInto,
  groupMarkers,
  isInView,
  onScreen,
  positionOf,
  zoomToSeparate,
  type Camera,
  type Group,
  type Limits,
  type Position,
  type Region,
  type Size,
} from './grouping.ts';
import MapControls from './MapControls.vue';
import MapPopup from './MapPopup.vue';

const {
  settings = undefined,
  stations,
  point = null,
} = defineProps<{
  settings?: MapSettings | null;
  stations: StationSummary[];
  point?: SearchPoint | null;
}>();
const emit = defineEmits<{ state: [state: MapState] }>();
const { t, locale } = useI18n();
const { network, highestPower } = useStationText();

/**
 * For the code, the index of the file and the first view together. The API's limit covers none. Only
 * counts while the driver can see the page.
 */
const longestWait = 30_000;
/** Closest zoom when the map chooses it, so that the streets around a lone station can be seen. */
const closestView = 14;
/** Room for the point below a marker, and for the ring around a chosen one. */
const markerGap = { across: 12, down: 20 };
/**
 * What lies over the edges of the map: buttons at the top and the credit at the bottom. See also
 * bottomEdge().
 */
const edge = { top: 64, bottom: 48, side: 12 };
/** Between the notice and a marker below it, with room for the ring of the focus */
const noticeGap = 8;
/** Between a marker and the edge of the window, with room for the ring of the focus */
const windowGap = 8;

type Placed = Position & { station: StationSummary };

const box = useTemplateRef<HTMLElement>('box');
const canvas = useTemplateRef<HTMLElement>('canvas');
const sample = useTemplateRef<HTMLElement>('sample');
const popup = useTemplateRef<InstanceType<typeof MapPopup>>('popup');
const credit = useTemplateRef<HTMLElement>('credit');
const noticeBox = useTemplateRef<HTMLElement>('noticeBox');

const size = shallowRef<Size>({ width: 0, height: 0 });
const visible = ref(false);
const loadState = ref<'loading' | 'ready' | 'failed'>('loading');
const engine = shallowRef<Engine>();
const camera = shallowRef<Camera>();
const markerSize = shallowRef<Size>({ width: 156, height: 44 });
/** The parts of the map that could not be loaded and did not arrive later. */
const missing = ref(new Set<string>());
/** Only what is missing in the present view. The rest is told when the driver comes back to it. */
const incomplete = computed(() => {
  const view = camera.value;
  const lastZoom = engine.value?.lastZoom;
  if (!view || lastZoom === undefined) return false;
  return [...missing.value].some((part) => isInView(part, view, lastZoom));
});
const chosen = shallowRef<string[]>([]);
let current: AbortController | undefined;
let timer: ReturnType<typeof setTimeout> | undefined;
/** Ends the wait for the present map. */
let giveUp: () => void = () => undefined;
let observer: ResizeObserver | undefined;
/** The view does not show the present result yet. */
let outOfView = true;

const state = computed<MapState>(() => {
  if (settings === null) return 'off';
  // The page tells a failure above the list (FC-6), and on a phone the list hides the map.
  if (settings && loadState.value === 'failed') return 'failed';
  if (!visible.value) return 'waiting';
  return settings ? loadState.value : 'loading';
});
watch(state, (now) => emit('state', now), { immediate: true });
const notice = computed(() => {
  if (state.value === 'loading') return t('map.loading');
  return state.value === 'ready' && incomplete.value ? t('map.incomplete') : '';
});
/** The notice is out of sight while it would cover the marker with the focus. */
const noticeAside = ref(false);
watch(camera, () => (noticeAside.value = false));

const placed = computed<Placed[]>(() =>
  stations.map((station) => ({ ...positionOf(station), station })),
);
const markerBox = computed<Size>(() => ({
  width: markerSize.value.width + markerGap.across,
  height: markerSize.value.height + markerGap.down,
}));
const zoom = computed(() => camera.value?.zoom ?? 0);
const groups = computed(() => groupMarkers(placed.value, zoom.value, markerBox.value));

/** The groups that can be seen, at their place on the screen. The others would be stops for Tab. */
const markers = computed(() => {
  const view = camera.value;
  if (!view) return [];
  return groups.value.flatMap((group) => {
    const { x, y } = onScreen(group, view);
    const { width, height } = markerBox.value;
    if (x < -width / 2 || x > view.width + width / 2 || y < 0 || y > view.height + height)
      return [];
    const ids = group.members.map(({ station }) => station.id);
    const { station } = group.members[0]!;
    return {
      group,
      station,
      key: station.id,
      count: ids.length,
      open: chosen.value.some((id) => ids.includes(id)),
      place: { transform: `translate(${x}px, ${y}px)` },
    };
  });
});
const pointPlace = computed(() => {
  if (!point || !camera.value) return null;
  const { x, y } = onScreen(positionOf(point), camera.value);
  return { transform: `translate(${x}px, ${y}px)` };
});
const pointLabel = computed(() => point?.label ?? t('map.yourLocation'));
const chosenStations = computed(() => stations.filter(({ id }) => chosen.value.includes(id)));

/** The view of the stations of the result and the point, or else of the whole region. */
function wantedView(now: MapSettings): Position & { zoom: number } {
  const wanted: Position[] = [...placed.value, ...(point ? [positionOf(point)] : [])];
  const { from, to } = regionOf(now);
  return viewOf(wanted.length ? wanted : [from, to], {
    maxZoom: closestView,
    minZoom: now.minZoom,
    region: { from, to },
  });
}

function regionOf({ bounds }: MapSettings): Region {
  const [west, south, east, north] = bounds as [number, number, number, number];
  return {
    from: positionOf({ lat: north, lon: west }),
    to: positionOf({ lat: south, lon: east }),
  };
}

function bottomEdge(): number {
  // With large text the credit is below the map and not on it.
  if (canvas.value!.clientHeight < box.value!.clientHeight) return edge.side;
  return Math.max(edge.bottom, credit.value?.offsetHeight ?? 0);
}

function viewOf(items: Position[], limits: Limits): Position & { zoom: number } {
  const edges = {
    top: edge.top + markerBox.value.height,
    bottom: bottomEdge(),
    side: edge.side + markerBox.value.width / 2,
  };
  return cameraFor(items, size.value, edges, limits);
}

function showAll(): void {
  // Without settings the map is about to stop, and start() shows the result when it is back.
  outOfView = !settings || !engine.value || !visible.value;
  if (!outOfView) engine.value!.moveTo(wantedView(settings!));
}

/**
 * A page in the background gets no drawing frames, and without them MapLibre asks for nothing. So the
 * wait starts when the driver can see the page, and starts again after each time it was hidden.
 */
function wait(): void {
  clearTimeout(timer);
  if (current && loadState.value === 'loading' && !document.hidden) {
    timer = setTimeout(giveUp, longestWait);
  }
}

function stop(): void {
  clearTimeout(timer);
  current?.abort();
  current = undefined;
  engine.value?.remove();
  engine.value = undefined;
  camera.value = undefined;
  missing.value.clear();
}

function fail(): void {
  stop();
  chosen.value = [];
  loadState.value = 'failed';
}

/** "view" is where the map was, when it is opened again in the same place. */
async function start(view?: Position & { zoom: number }): Promise<void> {
  stop();
  loadState.value = 'loading';
  const mine = new AbortController();
  current = mine;
  let arrived = false;
  const finish = (works: boolean): void => {
    if (current !== mine || loadState.value !== 'loading') return;
    clearTimeout(timer);
    if (works) loadState.value = 'ready';
    else fail();
  };
  // A slow map of which a part is there is better than none.
  giveUp = () => finish(arrived);
  wait();
  try {
    const { openMap } = await import('./engine.ts');
    if (mine.signal.aborted) return;
    const opened = await openMap({
      container: canvas.value!,
      settings: settings!,
      start: view ?? wantedView(settings!),
      language: languageTag(locale.value),
      texts: {
        label: t('map.canvas'),
        zoomWithCtrl: t('map.zoomWithCtrl'),
        zoomWithCommand: t('map.zoomWithCommand'),
        moveWithTwoFingers: t('map.moveWithTwoFingers'),
      },
      signal: mine.signal,
      onCamera: (now) => {
        if (!mine.signal.aborted) camera.value = now;
      },
      onFirstView: finish,
      onPart: (ok, part) => {
        if (mine.signal.aborted) return;
        if (ok) arrived = true;
        // Another part that arrives does not close the gap that this one leaves.
        if (ok) missing.value.delete(part);
        else missing.value.add(part);
      },
    });
    if (mine.signal.aborted) {
      opened.remove();
      return;
    }
    engine.value = opened;
    // The result or the size may have changed in the meantime.
    opened.resize();
    if (!view || outOfView) showAll();
  } catch (error) {
    if (mine.signal.aborted) return;
    console.error(error);
    finish(false);
  }
}

function retry(): void {
  // The button goes away, and the focus must not go with it.
  box.value?.focus({ preventScroll: true });
  void start(camera.value);
}

function measure(): void {
  const { clientWidth: width = 0, clientHeight: height = 0 } = canvas.value ?? {};
  visible.value = width > 0 && height > 0;
  // Hidden for now. The map keeps its size and position.
  if (!visible.value) return;
  size.value = { width, height };
  const { offsetWidth = 0, offsetHeight = 0 } = sample.value ?? {};
  if (offsetWidth && offsetHeight) {
    // It is rounded, and a part of a pixel too little would cut the text off.
    markerSize.value = { width: offsetWidth + 1, height: offsetHeight };
  }
  engine.value?.resize();
  if (outOfView) showAll();
}

onMounted(() => {
  observer = new ResizeObserver(measure);
  observer.observe(canvas.value!);
  observer.observe(sample.value!);
  document.addEventListener('visibilitychange', wait);
  measure();
});
onBeforeUnmount(() => {
  observer?.disconnect();
  document.removeEventListener('visibilitychange', wait);
  stop();
});

watch(
  // As text, so that an equal copy does not open the map again and lose the driver's position.
  [() => settings && JSON.stringify(settings), visible] as const,
  ([now, seen], [before]) => {
    if (now !== before) {
      stop();
      loadState.value = 'loading';
    }
    if (now && seen && !current) void start();
    if (!now) chosen.value = [];
  },
  { flush: 'post' },
);
watch(
  [
    () =>
      stations
        .map(({ id }) => id)
        .sort()
        .join(),
    () => point?.lat,
    () => point?.lon,
  ],
  () => {
    if (chosenStations.value.length === 0) chosen.value = [];
    showAll();
  },
);

const markerOf = (id: string): HTMLElement | undefined => {
  const group = groups.value.find(({ members }) => members.some((m) => m.station.id === id));
  const key = group?.members[0]?.station.id;
  return [...(engine.value?.layer.querySelectorAll<HTMLElement>('[data-marker]') ?? [])].find(
    ({ dataset }) => dataset.marker === key,
  );
};

/**
 * Moves the map when buttons, the notice, the pop-up, the credit or the edge cover a marker. A second
 * call changes nothing, also when there is no room for the marker. Otherwise the notice, which can
 * come and go with each move, could have the map moved back and forth without end.
 */
function uncover(marker: HTMLElement): void {
  if (!canvas.value) return;
  // The browser scrolls the box to a marker that gets the focus beyond its edge, and MapLibre undoes
  // that a moment later. Measured in between, the marker would seem to be in sight.
  canvas.value.scrollTo(0, 0);
  const all = canvas.value.getBoundingClientRect();
  const it = marker.getBoundingClientRect();
  const over = popup.value?.$el as HTMLElement | undefined;
  const card = over?.getBoundingClientRect();
  const across = distanceInto(it.left, it.right, all.left + edge.side, all.right - edge.side);
  const beside = card !== undefined && it.left - across > card.right;
  const bottom = (card && !beside ? card.top : all.bottom - bottomEdge()) - markerGap.down;
  let top = all.top + edge.top;
  const note = notice.value ? noticeBox.value?.getBoundingClientRect() : undefined;
  if (note && it.left - across < note.right) {
    const below = note.bottom + noticeGap;
    // Without room below it, showFocused() puts the notice aside.
    if (below + it.height <= bottom) top = Math.max(top, below);
  }
  const down = distanceInto(it.top, it.bottom, top, bottom);
  if (across || down) engine.value?.panBy(across, down);
}

function covers(over: HTMLElement | null | undefined, marker: HTMLElement): boolean {
  if (!over) return false;
  const a = over.getBoundingClientRect();
  const b = marker.getBoundingClientRect();
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
}

/** Counts the calls of showFocused(). */
let lastCall = 0;
/** Its last call. Done once the map no longer moves for the marker. */
let showing: Promise<void> = Promise.resolve();

/**
 * The marker with the focus must be in sight (WCAG 2.4.11). At the end of the region the map cannot
 * move far enough, and then what covers the marker makes way.
 *
 * Its first move can bring the notice, which calls it again while it waits. Only the last call goes
 * on. Two would both measure before the markers are drawn again, and the map would move twice as far.
 */
async function showFocused(marker: HTMLElement): Promise<void> {
  const call = ++lastCall;
  const isOver = () => call !== lastCall || document.activeElement !== marker;
  uncover(marker);
  await nextTick();
  if (isOver()) return;
  if (covers(popup.value?.$el as HTMLElement | undefined, marker)) {
    chosen.value = [];
    await nextTick();
    if (isOver()) return;
    uncover(marker);
    await nextTick();
    if (isOver()) return;
  }
  noticeAside.value = notice.value !== '' && covers(noticeBox.value, marker);
}

/**
 * Scrolls the page when a part of the marker is outside the window. Not with scrollIntoView(), which
 * would also scroll the box of the map, away from its buttons.
 */
function scrollToMarker(marker: HTMLElement): void {
  if (!canvas.value) return;
  const all = canvas.value.getBoundingClientRect();
  const it = marker.getBoundingClientRect();
  // What the edge of the map cuts off cannot be scrolled into sight.
  const top = Math.max(it.top, all.top);
  const bottom = Math.min(it.bottom, all.bottom);
  if (bottom <= top || (top >= 0 && bottom <= innerHeight)) return;
  scrollBy(0, distanceInto(top, bottom, windowGap, innerHeight - windowGap));
}

async function press({ members }: Group<Placed>): Promise<void> {
  const ids = members.map(({ station }) => station.id);
  if (members.length > 1 && settings) {
    const maxZoom = settings.maxZoom + closerThanFile;
    const apart = zoomToSeparate(members, zoom.value, maxZoom, markerBox.value);
    if (apart !== null) {
      chosen.value = [];
      // On a narrow screen a group can be wider than the view, so go at least one level closer.
      const closer = Math.min(zoom.value + 1, maxZoom);
      const minZoom = Math.max(apart, closer);
      engine.value?.moveTo(
        viewOf(members, { maxZoom, minZoom, region: regionOf(settings), keepFirst: true }),
      );
      await nextTick();
      // The marker that was pressed may be gone, and the focus with it.
      markerOf(ids[0]!)?.focus({ preventScroll: true });
      return;
    }
  }
  chosen.value = ids;
  await nextTick();
  popup.value?.focus();
  const marker = markerOf(ids[0]!);
  if (marker) uncover(marker);
}

async function close(): Promise<void> {
  if (chosen.value.length === 0) return;
  const [id] = chosen.value;
  chosen.value = [];
  await nextTick();
  const marker = id === undefined ? undefined : markerOf(id);
  (marker ?? box.value)?.focus({ preventScroll: true });
  if (!marker) return;
  // The focus can move the map, and that can bring the notice, which moves it once more.
  let last;
  do {
    last = showing;
    await last;
  } while (last !== showing);
  // Not when the focus has gone somewhere else in the meantime.
  if (document.activeElement === marker) scrollToMarker(marker);
}

function onMarkerFocus(event: FocusEvent): void {
  const marker = event.currentTarget as HTMLElement;
  // Reached with Tab. A press with the finger or mouse must not move the map away from under it.
  if (marker.matches(':focus-visible')) showing = showFocused(marker);
}

// The notice can also come while a marker has the focus. When it goes, nothing has to move.
watch(
  notice,
  (now) => {
    if (!now) return;
    const marker = engine.value?.layer.querySelector<HTMLElement>('[data-marker]:focus-visible');
    if (marker && covers(noticeBox.value, marker)) showing = showFocused(marker);
  },
  { flush: 'post' },
);
</script>

<template>
  <section ref="box" class="station-map" tabindex="-1" :aria-label="t('map.label')">
    <div ref="canvas" class="canvas"></div>
    <!-- Makes room for our own longest texts, in any language and font. Every marker gets this width,
         and none is higher, which tells which ones would overlap. -->
    <span ref="sample" class="marker sample" aria-hidden="true">
      <span class="whole">{{ network(null) }}</span>
      <span class="whole">{{ highestPower(null) }}</span>
    </span>

    <template v-if="engine">
      <Teleport :to="engine.layer">
        <span
          v-if="pointPlace"
          class="point"
          role="img"
          :style="pointPlace"
          :title="pointLabel"
          :aria-label="pointLabel"
        ></span>
        <button
          v-for="{ key, group, station, count, open, place } in markers"
          :key="key"
          type="button"
          class="marker"
          :class="{ several: count > 1, open }"
          :style="[place, { width: `${markerSize.width}px` }]"
          :data-marker="key"
          :aria-expanded="open"
          @click="press(group)"
          @focus="onMarkerFocus"
          @blur="noticeAside = false"
          @keydown.esc="close"
        >
          <span v-if="count > 1" class="whole">{{ t('map.stations', { count }, count) }}</span>
          <template v-else>
            <span :class="{ whole: !station.network }">{{ network(station.network) }}</span>
            <span class="whole">{{ highestPower(station.maxPowerKw) }}</span>
            <span class="visually-hidden">{{ station.name }}</span>
          </template>
        </button>
      </Teleport>
      <MapControls
        class="controls"
        @zoom="engine.zoomBy($event)"
        @pan="(right, down) => engine?.panBy((right * size.width) / 3, (down * size.height) / 3)"
      />
    </template>

    <div v-if="state === 'off' || state === 'failed'" class="unavailable">
      <h2>{{ t('map.unavailable.title') }}</h2>
      <p>{{ t('map.unavailable.text') }}</p>
      <BaseButton v-if="state === 'failed'" @click="retry">{{ t('app.tryAgain') }}</BaseButton>
    </div>
    <div ref="noticeBox" class="top" :class="{ aside: noticeAside }">
      <p role="status" :class="{ note: notice }">{{ notice }}</p>
      <BaseButton v-if="state === 'ready' && incomplete" @click="retry">
        {{ t('app.tryAgain') }}
      </BaseButton>
    </div>

    <div class="bottom">
      <MapPopup
        v-if="engine && chosenStations.length"
        ref="popup"
        :stations="chosenStations"
        @close="close"
      />
    </div>
    <p v-if="settings && state !== 'failed'" ref="credit" class="credit">
      <a
        v-for="{ text, url } in settings.credits"
        :key="url"
        :href="url"
        target="_blank"
        rel="noopener noreferrer"
        >{{ text }}</a
      >
    </p>
  </section>
</template>

<style scoped>
/* ":where" makes these weaker than a class of the page. */
:where(.station-map) {
  position: relative;
  height: 65vh;
  min-height: 420px;
}

.station-map {
  /* The second row is as high as the credit. */
  display: grid;
  grid-template: minmax(0, 1fr) auto / minmax(0, 1fr);
  container-type: inline-size;
  overflow: hidden;
  /* The markers have a z-index, which must not count outside the map. */
  isolation: isolate;
  background: #e2e7e5;
}

.station-map:focus {
  outline: none;
}

.canvas {
  position: absolute;
  /* In a grid, this says what "inset" counts from: the map goes on behind the credit. */
  grid-row: 1 / 3;
  inset: 0;
  /* Keeps the z-index of the markers in here. The buttons and the pop-up are always on top. */
  z-index: 0;
}

/* The canvas fills the box, so a ring outside it would be cut off. */
.canvas :deep(canvas:focus-visible) {
  outline-offset: -3px;
}

.marker {
  position: absolute;
  left: 0;
  top: 0;
  min-height: 2.5rem;
  padding: 2px 10px;
  border: 2px solid var(--c-ink);
  border-radius: var(--r-m);
  background: var(--c-surface);
  color: var(--c-ink);
  box-shadow: var(--sh-1);
  font: 700 var(--t-s) / 1.2 var(--font);
  text-align: center;
  /* The tip of the point below it is at the station. */
  translate: -50% calc(-100% - 8px);
  cursor: pointer;
  /* As on the map itself: one finger scrolls the page. */
  touch-action: pan-x pan-y;
}

.marker:lang(hi) {
  line-height: 1.5;
}

.marker span {
  display: block;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* Our own words are never cut off (AC-52, AC-70). A long name of a network is, and is whole in the
   pop-up. */
.marker .whole {
  overflow-wrap: anywhere;
  white-space: normal;
}

.marker::after {
  content: '';
  position: absolute;
  left: 50%;
  bottom: -7px;
  width: 10px;
  height: 10px;
  border: solid var(--c-ink);
  border-width: 0 2px 2px 0;
  background: inherit;
  transform: translateX(-50%) rotate(45deg);
}

.several {
  background: var(--c-ink);
  color: var(--c-surface);
}

.marker:hover,
.marker:focus-visible {
  z-index: 1;
}

.open {
  z-index: 2;
  background: var(--c-link);
  color: var(--c-surface);
  box-shadow:
    0 0 0 3px var(--c-surface),
    0 0 0 5px var(--c-ink);
}

.sample {
  width: max-content;
  min-width: 9.75rem;
  /* With very large text the words go on in the next line. */
  max-width: calc(100% - 24px);
  visibility: hidden;
}

.point {
  position: absolute;
  left: -10px;
  top: -10px;
  width: 20px;
  height: 20px;
  border: 4px solid var(--c-surface);
  border-radius: 50%;
  background: var(--c-link);
  box-shadow: 0 0 0 2px var(--c-link);
}

.controls {
  position: absolute;
  inset: var(--s-2) var(--s-2) auto;
}

.unavailable {
  position: absolute;
  inset: 0;
  overflow: auto;
  padding: var(--s-4);
}

.top {
  position: absolute;
  /* No wider than what is in it, which tells whether it covers a marker. */
  inset: 64px auto auto var(--s-2);
  max-width: calc(100% - 2 * var(--s-2));
  display: flex;
  flex-direction: column;
  gap: var(--s-2);
  align-items: flex-start;
  pointer-events: none;
}

.top > * {
  pointer-events: auto;
}

/* Not "visibility", so that a screen reader does not hear the notice again when it is back. */
.aside {
  opacity: 0;
}

.aside > * {
  pointer-events: none;
}

.note {
  margin: 0;
  padding: var(--s-1) var(--s-3);
  border: 1px solid var(--c-ink);
  border-radius: var(--r-s);
  background: var(--c-surface);
}

.bottom {
  position: absolute;
  grid-row: 1 / 2;
  inset: 72px 0 var(--s-2);
  display: flex;
  flex-direction: column;
  justify-content: flex-end;
  pointer-events: none;
}

.bottom > * {
  pointer-events: auto;
}

.credit {
  /* On top of the map, which has a z-index. */
  position: relative;
  grid-row: 2;
  display: flex;
  flex-wrap: wrap;
  gap: 0 var(--s-3);
  justify-self: end;
  margin: 0;
  padding: 2px var(--s-2);
  background: var(--c-surface);
  font-size: var(--t-s);
}

/* With large text on a narrow map the credit needs more than one line. On the map it would then hide
   the markers at the end of the region, where the map cannot move them away from it. */
@container (max-width: 19rem) {
  .canvas {
    grid-row: 1 / 2;
  }

  .credit {
    justify-self: stretch;
  }

  /* As high as with the credit on the map, so that a marker above it can still be seen in part. */
  .bottom > .popup {
    max-height: 85%;
  }
}
</style>
