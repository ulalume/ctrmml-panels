// @vitest-environment happy-dom
import { beforeEach, expect, it } from 'vitest';
import { APP_THEME_CHANGE_EVENT, setTheme, themeVar, trackColor } from './theme';

const root = document.documentElement;

beforeEach(() => {
  root.removeAttribute('style');
  setTheme('dark');
});

it('has the new values when the change event arrives', () => {
  root.style.setProperty('--accent', '#abc');
  expect(themeVar('--accent')).toBe('#aabbcc');

  let seen = '';
  document.addEventListener(APP_THEME_CHANGE_EVENT, () => (seen = themeVar('--accent')), { once: true });
  root.style.setProperty('--accent', '#1234');
  setTheme('light');
  expect(root.dataset.theme).toBe('light');
  expect(seen).toBe('#11223344');
});

it('starts over after track P', () => {
  root.style.setProperty('--track-fm1', '#010101');
  root.style.setProperty('--track-fm3d', '#0f0f0f');
  expect([0, 15, 16].map(trackColor)).toEqual(['#010101', '#0f0f0f', '#010101']);
});
