/** Settings kept in the local storage of the page. */

const PREFIX = "ctrmml:";

export interface Pref<T> {
  get(): T;
  set(value: T): void;
}

/** A setting; `parse` returns undefined for a stored value it does not take. */
export function pref<T>(
  name: string,
  fallback: T,
  parse: (stored: string) => T | undefined,
  format: (value: T) => string = String,
): Pref<T> {
  const key = PREFIX + name;
  return {
    get() {
      const stored = localStorage.getItem(key);
      return stored === null ? fallback : (parse(stored) ?? fallback);
    },
    set(value) {
      if (value === fallback) localStorage.removeItem(key);
      else localStorage.setItem(key, format(value));
    },
  };
}

/** A setting with one of `values`, the first by default. */
export const choice = <T extends string>(name: string, values: readonly T[]) =>
  pref(name, values[0], (stored) => values.find((value) => value === stored));

/** Parses a number from 1. */
export const positive = (stored: string) => {
  const number = parseInt(stored, 10);
  return number > 0 ? number : undefined;
};

/** The names of the settings that are stored. */
export const storedPrefs = (): string[] =>
  Object.keys(localStorage)
    .filter((key) => key.startsWith(PREFIX))
    .map((key) => key.slice(PREFIX.length));
