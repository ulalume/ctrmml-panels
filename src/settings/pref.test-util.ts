/** Tests of settings; they need the local storage of a page. */

import { beforeEach, describe, expect, it } from "vitest";
import type { Pref } from "./pref";

export interface PrefCase {
  pref: Pref<unknown>;
  fallback: unknown;
  /** What stored texts are read as. */
  reads: Record<string, unknown>;
  /** What is stored for values other than the default. */
  stores: [value: unknown, stored: string][];
}

/** Defines the tests of settings, by the name they are stored under. */
export function testPrefs(cases: Record<string, PrefCase>): void {
  beforeEach(() => localStorage.clear());

  describe.each(Object.entries(cases))(
    "%s",
    (name, { pref, fallback, reads, stores }) => {
      const key = `ctrmml:${name}`;

      it("has a default, which is not stored", () => {
        expect(pref.get()).toEqual(fallback);
        localStorage.setItem(key, "x");
        pref.set(fallback);
        expect(Object.keys(localStorage)).toEqual([]);
      });

      it.each(Object.entries(reads))("reads %j", (stored, value) => {
        localStorage.setItem(key, stored);
        expect(pref.get()).toEqual(value);
      });

      it.each(stores)("stores %j", (value, stored) => {
        pref.set(value);
        expect(localStorage.getItem(key)).toBe(stored);
        expect(pref.get()).toEqual(value);
      });
    },
  );
}
