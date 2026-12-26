import { afterEach, expect, it, vi } from "vitest";
import { noteVersion, openRightVersion } from "./version";

const answerFrom = (version: string) => new Response("{}", { headers: { "X-Cardlot-Version": version } });

afterEach(() => {
  document.head.innerHTML = "";
  sessionStorage.clear();
});

it("opens the page again, once, when the business has another version", () => {
  const reload = vi.fn();
  noteVersion(answerFrom("TEST-new"));
  expect(openRightVersion(reload)).toBe(false); // on a PC the page names no version
  document.head.innerHTML = '<meta name="cardlot-version" content="TEST-old">';
  expect([openRightVersion(reload), openRightVersion(reload)]).toEqual([true, false]);
  noteVersion(new Response("{}")); // an answer of the front desk itself
  noteVersion(answerFrom("TEST-old"));
  expect(openRightVersion(reload)).toBe(false);
  expect(reload).toHaveBeenCalledTimes(1);
});
