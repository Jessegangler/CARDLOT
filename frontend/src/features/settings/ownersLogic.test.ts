import { describe, expect, it } from "vitest";
import { emptyRow, equalShares, readRows } from "./ownersLogic";

const WHOLE = 630_000;
const typed = (...percents: string[]) =>
  percents.map((percent, at) => ({ ...emptyRow(), name: `TEST ${at + 1}`, percent }));

describe("the owners' percentages", () => {
  it("takes only what adds up to exactly 100", () => {
    expect(readRows(typed("40", "30", "20", "10"), WHOLE)).toMatchObject({
      problem: "",
      shares: [{ share: 252_000 }, { share: 189_000 }, { share: 126_000 }, { share: 63_000 }],
    });
    expect(readRows(typed("33.33", "33.33", "33.33"), WHOLE).problem).toContain("Now: 99.99");
    expect(readRows(typed("33.33", "33.33", "33.34"), WHOLE).problem).toBe("");
    expect(readRows(typed("60", "four"), WHOLE).problem).toContain("percentage");
  });

  it("gives three owners exactly a third each, and one owner everything", () => {
    const { shares, problem } = readRows(equalShares(typed("", "", ""), WHOLE), WHOLE);
    expect(problem).toBe("");
    expect(shares.map((each) => each.share)).toEqual([210_000, 210_000, 210_000]);
    expect(readRows(typed(""), WHOLE).shares[0].share).toBe(WHOLE);
  });
});
