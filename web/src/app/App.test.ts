import { mount } from '@vue/test-utils';
import { expect, test } from 'vitest';
import { i18n } from '../i18n/index.ts';
import App from './App.vue';

test('the page takes its text from the translation file', () => {
  const page = mount(App, { global: { plugins: [i18n] } });
  expect(page.get('h1').text()).toBe('EVMarg');
  expect(page.get('p').text()).toBe('This site is being built.');
});
