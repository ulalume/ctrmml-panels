/** The license and credits of a song, as its meta lines state them. */

import {
  metaValues,
  setMetaValues,
  type CoreTextEdit,
} from "../wasm/lang-core";

export interface LicenseInfo {
  workType: "original" | "earCopy";
  /** Original: composer. EarCopy: programmer. */
  creator: string;
  /** EarCopy only. */
  composer: string;
  title: string;
  /** A Creative Commons name, `ALL_RIGHTS_RESERVED` or free-form text. */
  license: string;
}

export const ALL_RIGHTS_RESERVED = "All Rights Reserved";

const CC_LICENSES = [
  "CC0",
  "CC BY",
  "CC BY-SA",
  "CC BY-NC",
  "CC BY-NC-SA",
  "CC BY-ND",
  "CC BY-NC-ND",
];

interface CcTerms {
  attribution: boolean;
  commercial: boolean;
  derivatives: boolean;
  shareAlike: boolean;
}

export function ccLicense(terms: CcTerms): string {
  if (!terms.attribution) return "CC0";
  let name = "CC BY";
  if (!terms.commercial) name += "-NC";
  if (!terms.derivatives) name += "-ND";
  else if (terms.shareAlike) name += "-SA";
  return name;
}

/** The terms of a Creative Commons license; null for any other. */
export function ccTerms(license: string): CcTerms | null {
  if (!CC_LICENSES.includes(license)) return null;
  return {
    attribution: license !== "CC0",
    commercial: !license.includes("NC"),
    derivatives: !license.includes("ND"),
    shareAlike: license.includes("SA"),
  };
}

export function ccUrl(license: string): string | null {
  if (!CC_LICENSES.includes(license)) return null;
  const path =
    license === "CC0"
      ? "publicdomain/zero/1.0"
      : `licenses/${license.slice(3).toLowerCase()}/4.0`;
  return `https://creativecommons.org/${path}/`;
}

const PROGRAM_ONLY = /\(program only\)/i;

/** The value of the `#license` line. */
export function licenseValue({
  workType,
  license,
}: Pick<LicenseInfo, "workType" | "license">): string {
  return workType === "earCopy" && license !== ALL_RIGHTS_RESERVED
    ? `${license} (program only)`
    : license;
}

/** Read the value of a `#license` line. */
function parseLicenseString(raw: string): {
  license: string;
  programOnly: boolean;
} {
  const name = raw.replace(PROGRAM_ONLY, "").trim() || ALL_RIGHTS_RESERVED;
  const known = [...CC_LICENSES, ALL_RIGHTS_RESERVED].find(
    (license) => license.toLowerCase() === name.toLowerCase(),
  );
  return { license: known ?? name, programOnly: PROGRAM_ONLY.test(raw) };
}

const KEYS = ["title", "composer", "programmer", "license"] as const;
type LicenseKey = (typeof KEYS)[number];

export const isLicenseLine = (line: string): boolean =>
  metaValues(line).some(({ key }) => KEYS.includes(key as LicenseKey));

/** What the meta lines of `text` state. */
export function readLicense(text: string): Partial<LicenseInfo> {
  const values = metaValues(text).map(({ key, value }) => [key, value]);
  const { title, composer, programmer, license }: Partial<
    Record<LicenseKey, string>
  > = Object.fromEntries(values);
  const parsed = license === undefined ? null : parseLicenseString(license);
  const isEarCopy =
    parsed?.programOnly ||
    (composer !== undefined && programmer !== undefined);
  return {
    workType: isEarCopy ? "earCopy" : "original",
    title,
    creator: isEarCopy ? programmer : (composer ?? programmer),
    composer,
    license: parsed?.license,
  };
}

/** The edits that write `info` into the meta lines of `text`. */
export function licenseEdits(text: string, info: LicenseInfo): CoreTextEdit[] {
  const earCopy = info.workType === "earCopy";
  return setMetaValues(text, [
    { key: "title", value: info.title },
    { key: "composer", value: earCopy ? info.composer : info.creator },
    { key: "programmer", value: earCopy ? info.creator : "" },
    { key: "license", value: licenseValue(info) },
  ]);
}
