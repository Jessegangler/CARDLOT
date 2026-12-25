import { describe, expect, it } from "vitest";
import { filterSubjects, matchesSubject } from "./noteSubjectsApi";

describe("sticky note subjects", () => {
  const shipping = { id: 1, name: "TEST Shipping", archived: false };
  const old = { id: 2, name: "TEST Old", archived: true };

  it("filters notes by subject, with none of their own", () => {
    expect(matchesSubject(1, "all")).toBe(true);
    expect(matchesSubject(null, "none")).toBe(true);
    expect(matchesSubject(1, "none")).toBe(false);
    expect(matchesSubject(1, 1)).toBe(true);
    expect(matchesSubject(null, 1)).toBe(false);
  });

  it("keeps an archived subject to filter by only while a note has it", () => {
    expect(filterSubjects([shipping, old], [null])).toEqual([shipping]);
    expect(filterSubjects([shipping, old], [2])).toEqual([shipping, old]);
  });
});
