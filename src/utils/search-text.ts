/** Fold case and Unicode form; macOS filenames are often decomposed. */
export function foldForSearch(text: string): string {
  return text.normalize('NFC').toLowerCase();
}
