import { describe, expect, it } from "vitest";
import type { AvoidableCost, ExpenseNote } from "./avoidableCostsApi";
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
const written = (text: string, amount_cents: number | null = null): ExpenseNote => ({
  id: 1,
  kind: "cost",
  text,
  amount_cents,
  about_id: null,
});
const titleFor = (text: string) => learnFrom([], [written(text)]).lessons[0]?.title;

describe("lessons from avoidable costs", () => {
  it("adds up the costs behind each lesson, most expensive first", () => {
    const { lessons } = learnFrom(
      [cost("high_fees", "", 700), cost("lost_card", "lost in mail", 500), cost("lost_card", "", 1500)],
      [written("Another card never arrived", 300)],
    );
    expect(lessons.map(({ title, costs, cents }) => [title, costs, cents])).toEqual([
      ["Track every card, and insure the ones over $20", 3, 2300],
      ["Check the postage before listing a cheap card", 1, 700],
    ]);
  });

  it("goes by what went wrong, not only by what was lost", () => {
    expect(titleFor("lost in mail, crushed by the machine")).toMatch(/^Mail it thin/);
    expect(titleFor("Postage paid twice, wrong address")).toMatch(/^Print the address/);
    expect(titleFor("Lost but returned to address")).toMatch(/^Track every card/);
    expect(titleFor("Bubble mailers came back, too thick")).toMatch(/^Measure and weigh/);
    expect(titleFor("Leftover bubble mailers")).toMatch(/^Settle how we pack/);
    expect(titleFor("PSA fee on a card that got a 7")).toMatch(/^Grade a card only/);
  });

  it("asks for a lesson when none fits", () => {
    const { lessons, withoutLesson } = learnFrom([], [written("TEST something new", 100)]);
    expect(lessons).toEqual([]);
    expect(withoutLesson.map((note) => note.text)).toEqual(["TEST something new"]);
    expect(learnFrom([], [written("TEST something new", 100)], new Set([1])).withoutLesson).toEqual([]);
  });
});
