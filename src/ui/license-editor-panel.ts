/** License editor panel shown in the right panel. */

import "../styles/license-editor.css";
import {
  ALL_RIGHTS_RESERVED,
  ccLicense,
  ccTerms,
  ccUrl,
  licenseValue,
  type LicenseInfo,
} from "../mml/license-meta";
import { createCheckbox, createRadio, el, setVisible } from "./dom";

const DEFAULT_LICENSE = "CC BY";
/** What the checkboxes start from under a license that is not one of theirs. */
const DEFAULT_TERMS = ccTerms(DEFAULT_LICENSE)!;

export interface LicenseEditorPanelElements {
  container: HTMLElement;
  /** Populate the UI from current MML state. */
  load(info: Partial<LicenseInfo>): void;
  /** Called when the user clicks Overwrite. */
  onWrite: ((info: LicenseInfo) => void) | null;
}

function createOption(name: string, value: string, text: string) {
  return createRadio("row license-editor-radio", name, value, el("span", "", text));
}

function createCondition(text: string) {
  return createCheckbox("row license-editor-checkbox", el("span", "", text));
}

function createTextRow(id: string, text: string) {
  const label = el("label", "muted license-editor-text-label", text);
  label.htmlFor = id;
  const input = el("input", "field license-editor-text-input");
  input.type = "text";
  input.id = id;
  const row = el("div", "row license-editor-text-row", label, input);
  return { row, label, input };
}

function createFieldset(title: string, ...content: HTMLElement[]) {
  const legend = el("legend", "muted", title);
  return el("fieldset", "license-editor-fieldset", legend, ...content);
}

export function createLicenseEditorPanel(): LicenseEditorPanelElements {
  const original = createOption("work-type", "original", "Original work");
  const earCopy = createOption(
    "work-type",
    "earCopy",
    "Transcription / Arrangement",
  );

  const title = createTextRow("title-input", "Title");
  const composer = createTextRow("composer-input", "Composer");
  const creator = createTextRow("creator-input", "Composer");

  const cc = createOption("license-mode", "cc", "Creative Commons");
  const reserved = createOption("license-mode", "arr", ALL_RIGHTS_RESERVED);
  const other = createOption("license-mode", "other", "Other");
  const attribution = createCondition("Require attribution (BY)");
  const commercial = createCondition("Allow commercial use");
  const derivatives = createCondition("Allow derivatives");
  const shareAlike = createCondition("Require same license (SA)");
  const ccOptions = el(
    "div",
    "col license-editor-cc-options",
    attribution.label,
    commercial.label,
    derivatives.label,
    shareAlike.label,
  );
  const otherInput = el(
    "input",
    "field license-editor-text-input license-editor-other-input",
  );
  otherInput.type = "text";
  otherInput.placeholder = "e.g. MIT, Public Domain, ...";

  const previewText = el("span");
  const previewLink = el("a", "note-link");
  previewLink.target = "_blank";
  previewLink.rel = "noopener noreferrer";

  const writeButton = el("button", "action-btn", "Overwrite");
  const container = el(
    "div",
    "col license-editor-container",
    createFieldset("Work type", original.label, earCopy.label),
    createFieldset("Metadata", title.row, composer.row, creator.row),
    createFieldset(
      "License",
      cc.label,
      ccOptions,
      reserved.label,
      other.label,
      otherInput,
      el("div", "note-card code-text license-editor-preview", previewText, previewLink),
    ),
    writeButton,
  );

  function currentLicense(): string {
    if (other.input.checked) return otherInput.value.trim() || "Other";
    if (reserved.input.checked) return ALL_RIGHTS_RESERVED;
    return ccLicense({
      attribution: attribution.input.checked,
      commercial: commercial.input.checked,
      derivatives: derivatives.input.checked,
      shareAlike: shareAlike.input.checked,
    });
  }

  function currentInfo(): LicenseInfo {
    return {
      workType: earCopy.input.checked ? "earCopy" : "original",
      creator: creator.input.value.trim(),
      composer: composer.input.value.trim(),
      title: title.input.value.trim(),
      license: currentLicense(),
    };
  }

  function update(): void {
    setVisible(composer.row, earCopy.input.checked);
    creator.label.textContent = earCopy.input.checked
      ? "Programmer"
      : "Composer";

    setVisible(ccOptions, cc.input.checked);
    setVisible(otherInput, other.input.checked);
    const by = attribution.input.checked;
    if (!by) commercial.input.checked = derivatives.input.checked = true;
    const canShareAlike = by && derivatives.input.checked;
    if (!canShareAlike) shareAlike.input.checked = false;
    setVisible(commercial.label, by);
    setVisible(derivatives.label, by);
    setVisible(shareAlike.label, canShareAlike);

    const info = currentInfo();
    previewText.textContent = `#license ${licenseValue(info)}`;
    const url = ccUrl(info.license);
    if (url) previewLink.href = previewLink.textContent = url;
    setVisible(previewLink, url !== null);
  }

  container.addEventListener("change", update);
  otherInput.addEventListener("input", update);
  writeButton.addEventListener("click", () => panel.onWrite?.(currentInfo()));

  const panel: LicenseEditorPanelElements = {
    container,
    onWrite: null,
    load(info) {
      const workType = info.workType === "earCopy" ? earCopy : original;
      workType.input.checked = true;
      title.input.value = info.title ?? "";
      creator.input.value = info.creator ?? "";
      composer.input.value = info.composer ?? "";

      const license = info.license || DEFAULT_LICENSE;
      const terms = ccTerms(license);
      const shown = terms ?? DEFAULT_TERMS;
      attribution.input.checked = shown.attribution;
      commercial.input.checked = shown.commercial;
      derivatives.input.checked = shown.derivatives;
      shareAlike.input.checked = shown.shareAlike;
      otherInput.value = "";
      if (terms) {
        cc.input.checked = true;
      } else if (license === ALL_RIGHTS_RESERVED) {
        reserved.input.checked = true;
      } else {
        other.input.checked = true;
        otherInput.value = license;
      }
      update();
    },
  };
  panel.load({});
  return panel;
}
