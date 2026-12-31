import { expect, it } from "vitest";
import { isTypingContext } from "./typing-context";

/** The slice of an element isTypingContext() reads; the tests run without a DOM. */
function fakeElement(props: object): Element {
  return { tagName: "DIV", isContentEditable: false, closest: () => null, ...props } as never;
}

const input = (type?: string) => ({ tagName: "INPUT", type });

it.each([
  ...["text", "email", "password", "search", "number", "tel", "url", "date", undefined].map(input),
  { tagName: "TEXTAREA" },
  { isContentEditable: true },
  { tagName: "SPAN", closest: (selector: string) => (selector === ".monaco-editor" ? {} : null) },
])("is true for %o", (props) => expect(isTypingContext(fakeElement(props))).toBe(true));

it.each([
  ...["checkbox", "radio", "range", "button", "submit", "reset", "color", "file"].map(input),
  { tagName: "SELECT" },
  { tagName: "DIV" },
])("is false for %o", (props) => expect(isTypingContext(fakeElement(props))).toBe(false));

it("is false for null", () => expect(isTypingContext(null)).toBe(false));
