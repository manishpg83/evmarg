import '../../docs/design/tokens.css';
import './app/styles/base.css';
import { createApp } from 'vue';
import { createWebHistory } from 'vue-router';
import App from './app/App.vue';
import { createAppRouter } from './app/router.ts';
import { chooseLocale, i18n, loadTexts, setLocale } from './i18n/index.ts';

// "npm run dev:mocks". Vite leaves this out of every other build.
if (import.meta.env.MODE === 'mocks') {
  const { startMocks } = await import('./app/mocks/browser.ts');
  startMocks();
}

setLocale(chooseLocale(location.search));
// Without it the page would be in English, which is better than no page.
await loadTexts([]).catch(console.error);
createApp(App).use(i18n).use(createAppRouter(createWebHistory())).mount('#app');
