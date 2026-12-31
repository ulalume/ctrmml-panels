import { beforeAll, expect, it } from 'vitest';
import { loadLangCore } from '../wasm/built-module.test-util';
import { helpKey, platformHelpEntries } from './help-entries';

beforeAll(loadLangCore);

it('lists each register family once, in place of its four commands', () => {
  const keys = platformHelpEntries().map(({ key }) => key);
  expect(new Set(keys).size).toBe(keys.length);
  for (const family of ['tl*', 'dtml*', 'ksar*', 'amdr*', 'sr*', 'slrr*', 'ssg*']) {
    expect(keys).toContain(family);
  }
  expect(keys.filter((key) => /^(tl|dtml|ksar|amdr|sr|slrr|ssg)[1-4]$/.test(key))).toEqual([]);
});

it.each([
  ['tl3', 'tl*'],
  ['sr1', 'sr*'],
  ['tl', 'tl'],
  ['lfo', 'lfo'],
  [']', '['],
  ['}', '{'],
  ['c', 'c'],
])('looks %s up as %s', (key, expected) => expect(helpKey(key)).toBe(expected));
