import { describe, expect, it } from 'vitest';
import { foldForSearch } from './search-text';

/** Precomposed Japanese text whose NFD form differs (dakuten split off). */
const NFC_NAME = 'ゲーム'; // ゲーム

describe('foldForSearch', () => {
  it('lowercases', () => {
    expect(foldForSearch('BassDrum')).toBe('bassdrum');
  });

  it('normalises decomposed characters to NFC', () => {
    // macOS filenames often arrive decomposed: "ゲ" as "ケ" + a combining
    // dakuten, a different code point sequence from the composed form.
    const decomposed = NFC_NAME.normalize('NFD');
    expect(decomposed).not.toBe(NFC_NAME);
    expect(foldForSearch(decomposed)).toBe(foldForSearch(NFC_NAME));
  });
});
