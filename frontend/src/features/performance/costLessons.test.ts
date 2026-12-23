import { describe, expect, it } from "vitest";
import type { AvoidableCost } from "./avoidableCostsApi";
import { learnFrom } from "./costLessons";

const cost = (kind: AvoidableCost["kind"], note: string, amount_cents: number): AvoidableCost => ({
  kind,
  card_id: amount_cents,
  description: "TEST card",
  on: null,
  amount_cents,
  price_cents: kind === "high_fees" ? 1000 : null,
  note,
});
const titleFor = (note: string) => learnFrom([cost("lost_card", note, 100)])[0]?.title;

describe("lessons from avoidable costs", () => {
  it("adds up the costs behind each lesson, most expensive first", () => {
    const lessons = learnFrom([
      cost("high_fees", "", 700),
      cost("lost_card", "lost in mail", 500),
      cost("lost_card", "", 1500),
    ]);
    expect(lessons.map(({ title, costs, cents }) => [title, costs, cents])).toEqual([
      ["Track every card, and insure the ones over $20", 2, 2000],
      ["Check the postage before listing a cheap card", 1, 700],
    ]);
  });

  it("goes by what went wrong, not only by what was lost", () => {
    expect(titleFor("lost in mail, crushed by the machine")).toMatch(/^Mail it thin/);
    expect(titleFor("Lost, wrong address")).toMatch(/^Print the address/);
    expect(titleFor("Lost but returned to address")).toMatch(/^Track every card/);
  });
});
