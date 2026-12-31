import { describe, expect, it } from "vitest";
import { byChannel, byGroup, byPeriod, byPrice, compareAccounts } from "./breakdownLogic";
import { buckets } from "./dateRange";
import { goalHistory, goalsAt, progress, readTarget, trackedGoals } from "./goalLogic";
import {
  costOnTop,
  listingsCoverIt,
  lotStatus,
  paybackPercent,
  profitWithTheRest,
  sortLots,
  stillToRecover,
} from "./lotLogic";
import { periodOf } from "./periods";
import type { ExpenseRow, Lot, Sale } from "./performanceApi";

const sale = (sold_date: string, price_cents: number, channel = "ebay"): Sale => ({
  card_id: 1,
  serial: "CL-000001",
  description: "TEST card",
  sport: "",
  lot: "",
  channel,
  sold_date,
  price_cents,
  net_cents: price_cents - 100,
  fees_known: true,
  cost_cents: 300,
  profit_cents: price_cents - 400,
  days_to_sell: null,
});
const expense = (account_id: number, code: string, amount_cents: number): ExpenseRow => ({
  month: "2026-12",
  account_id,
  code,
  name: `TEST ${account_id}`,
  amount_cents,
});

describe("breakdowns", () => {
  const sales = [sale("2026-10-05", 499), sale("2026-12-01", 500, "whatnot"), sale("2026-12-02", 9000, "whatnot")];

  it("always lists the three selling channels, without trades", () => {
    const sales = [sale("2026-12-01", 1000), sale("2026-12-02", 700, "trade")];
    expect(byChannel(sales).map((row) => [row.label, row.cards, row.salesCents, row.margin])).toEqual([
      ["eBay", 1, 1000, expect.any(Number)],
      ["Whatnot", 0, 0, null],
      ["In person", 0, 0, null],
    ]);
  });

  it("counts a direct sale as sold in person", () => {
    const sales = [sale("2026-12-01", 1000, "in_person"), sale("2026-12-02", 500, "direct")];
    expect(byGroup(sales, "channel").map((row) => [row.label, row.cards, row.salesCents])).toEqual([
      ["In person", 2, 1500],
    ]);
  });

  it("puts each sale in its period, price and channel", () => {
    const { bars } = buckets({ from: "2026-07-01", to: "2026-12-21" });
    expect(byPeriod(sales, bars).map((row) => [row.label, row.cards, row.profitCents])).toEqual([
      ["Dec", 2, 8700],
      ["Oct", 1, 99],
    ]);
    expect(byPrice(sales).map((row) => [row.label, row.cards])).toEqual([
      ["Under $5", 1],
      ["$5 to $20", 1],
      ["$70 and up", 1],
    ]);
    expect(byGroup(sales, "channel").map((row) => [row.label, row.salesCents, row.costCents, row.feesCents])).toEqual([
      ["Whatnot", 9500, 600, 200],
      ["eBay", 499, 300, 100],
    ]);
  });

  it("compares accounts that are in either period", () => {
    const rows = compareAccounts([expense(1, "", 500)], [expense(1, "", 200), expense(2, "", 900)]);
    expect(rows.map((row) => [row.name, row.cents, row.beforeCents])).toEqual([
      ["TEST 1", 500, 200],
      ["TEST 2", 0, 900],
    ]);
  });
});

describe("lots", () => {
  const lot = (changes: Partial<Lot>): Lot => ({
    lot: "TEST lot",
    bought_on: "2026-03-17",
    cards_sold: 1,
    cards_lost: 0,
    cards_in_stock: 2,
    cost_cents: 1000,
    received_cents: 640,
    in_stock_cost_cents: 500,
    listed_value_cents: 400,
    paid_back_on: null,
    sales_missing: 0,
    logged_paid_cents: 0,
    grading_cents: 0,
    low_value_worth_cents: 0,
    part_of: null,
    part_of_bought_cents: null,
    low_value_cost_cents: 0,
    low_value_cards: null,
    ...changes,
  });

  it("says how far a lot is from paid back, and whether its listings would cover it", () => {
    expect([paybackPercent(lot({})), stillToRecover(lot({})), listingsCoverIt(lot({}))]).toEqual([64, 360, true]);
    expect(listingsCoverIt(lot({ listed_value_cents: 100 }))).toBe(false);
    const done = lot({ received_cents: 1200, paid_back_on: "2026-04-16" });
    expect([lotStatus(done), stillToRecover(done), listingsCoverIt(done)]).toEqual(["Paid back in 30 days", 0, null]);
    expect(lotStatus(lot({ cards_in_stock: 0, low_value_cost_cents: 100 }))).toBe("Not paid back yet");
    expect(lotStatus(lot({ sales_missing: 3 }))).toBe("3 sold without a price");
    expect(lotStatus(lot({ cards_in_stock: 0 }))).toBe("All gone, not paid back");
    expect(paybackPercent(lot({ cost_cents: 0 }))).toBeNull();
  });

  it("keeps grading apart from what the lot was bought for, and counts what is left at its worth", () => {
    const graded = lot({
      cost_cents: 106_000,
      logged_paid_cents: 41_000,
      grading_cents: 6_000,
      low_value_cost_cents: 59_000,
      low_value_worth_cents: 80_000,
      received_cents: 20_000,
      in_stock_cost_cents: 40_000,
    });
    const dollars = (cents: number) => `$${cents / 100}`;
    expect(costOnTop(graded, dollars)).toBe("Bought for $1000 + grading $60 = $1060 in it");
    expect(costOnTop({ ...graded, cost_cents: 100_000, grading_cents: 0 }, dollars)).toBe("");
    expect(profitWithTheRest(graded)).toBe(34_000);
  });

  it("sorts by what is left to recover, payback or age", () => {
    const lots = [lot({ lot: "A", received_cents: 900 }), lot({ lot: "B", bought_on: "2026-08-08" })];
    const names = (order: Parameters<typeof sortLots>[1]) => sortLots(lots, order).map((one) => one.lot);
    expect([names("to_recover"), names("payback"), names("newest")]).toEqual([
      ["B", "A"],
      ["A", "B"],
      ["B", "A"],
    ]);
  });
});

describe("goals", () => {
  const sales = [sale("2026-11-30", 7000), sale("2026-12-01", 3000), sale("2026-12-10", 1000)];

  it("counts this month only and projects the pace", () => {
    const now = progress("sales", 10000, sales, "2026-12-10", "month");
    expect([now.value, now.percent, now.daysLeft, now.heading]).toEqual([4000, 40, 21, 12400]);
    expect(now.text).toBe("$60 to go with 21 days left. At this pace the month ends at $124.");
    expect(progress("cards", 2, sales, "2026-12-31", "month")).toMatchObject({ percent: 100, text: "Goal reached." });
    expect(progress("cards", 3, sales, "2026-12-31", "month").text).toBe("1 to go, last day.");
  });

  it("lists six months, newest first, with a mark only where there is a goal", () => {
    const past = [{ metric: "sales" as const, starts: "2026-01-01", target: 5000 }];
    const months = goalHistory(sales, past, "2026-12-21", "month");
    expect([months.length, months[0].label, months[5].label]).toEqual([6, "Dec 2026", "Jul 2026"]);
    expect(months.slice(0, 2).map((month) => month.values.sales.reached)).toEqual([null, true]);
    expect(months[5].values.sales.reached).toBe(false);
    expect(months[0].values.profit).toEqual({ value: 3200, hadGoal: false, reached: null });
  });

  it("judges each period by the goal it had, and guesses none", () => {
    const past = [
      { metric: "sales" as const, starts: "2026-11-01", target: 100000 },
      { metric: "sales" as const, starts: "2026-12-01", target: 150000 },
    ];
    const at = (day: string) => goalsAt(past, periodOf("month", day)).sales;
    expect([at("2026-10-05"), at("2026-11-05"), at("2026-12-05")]).toEqual([null, 100000, 150000]);
  });

  it("counts days to sell at or under the goal as a success, for a business that set one", () => {
    const sold = [{ ...sale("2026-11-10", 7000), days_to_sell: 25 }];
    const past = [{ metric: "days" as const, starts: "2026-11-01", target: 30 }];
    expect(progress("days", 30, sold, "2026-11-30", "month")).toMatchObject({
      percent: 100,
      text: "On target so far.",
    });
    expect(progress("days", 20, sold, "2026-11-30", "month").text).toBe("5 d over the goal so far.");
    // November is still running on the 20th, so it isn't judged yet; in December it is.
    expect(goalHistory(sold, past, "2026-11-20", "month")[0].values.days.reached).toBeNull();
    expect(goalHistory(sold, past, "2026-12-05", "month")[1].values.days.reached).toBe(true);
    const none = goalsAt([], periodOf("month", "2026-12-05"));
    expect(trackedGoals(none, []).map((goal) => goal.key)).toEqual(["sales", "profit", "cards"]);
    expect(trackedGoals(none, past).map((goal) => goal.key)).toContain("days");
  });

  it("judges margin, profit per sale and fee rate as Performance shows them, once the period is over", () => {
    // $70 sold: $1 of fees and $66 of profit.
    const sold = [sale("2026-11-10", 7000)];
    const past = [
      { metric: "margin" as const, starts: "2026-11-01", target: 95 },
      { metric: "average" as const, starts: "2026-11-01", target: 6600 },
      { metric: "fee_rate" as const, starts: "2026-11-01", target: 1 },
      { metric: "gross" as const, starts: "2026-11-01", target: 6700 },
    ];
    const reached = (today: string, row: number) => {
      const { margin, average, fee_rate, gross } = goalHistory(sold, past, today, "month")[row].values;
      return [margin, average, fee_rate, gross].map((cell) => cell.reached);
    };
    expect(reached("2026-12-05", 1)).toEqual([false, true, true, true]);
    expect(reached("2026-11-20", 0)).toEqual([null, null, null, true]);
    expect(progress("margin", 95, sold, "2026-11-20", "month").text).toBe("1 point under the goal so far.");
    expect(progress("average", 7000, sold, "2026-11-20", "month").text).toBe("$4.00 under the goal so far.");
    expect(progress("fee_rate", 1, sold, "2026-11-20", "month")).toMatchObject({ percent: 100, heading: null });
    expect(["52%", "100", "101", "5.5"].map((typed) => readTarget("margin", typed))).toEqual([
      52,
      100,
      undefined,
      undefined,
    ]);
  });

  it("counts the whole quarter or year so far", () => {
    const quarter = progress("sales", 20000, sales, "2026-12-10", "quarter");
    expect([quarter.value, quarter.daysLeft]).toEqual([11000, 21]);
    expect(quarter.text).toContain("At this pace the quarter ends at");
    expect(progress("sales", 11000, sales, "2026-12-10", "year").text).toBe("Goal reached.");
    const past = [{ metric: "sales" as const, starts: "2026-01-01", target: 5000 }];
    const labels = (length: "quarter" | "year") =>
      goalHistory(sales, past, "2026-12-10", length).map((row) => row.label);
    expect(labels("quarter")).toEqual(["Q4 2026", "Q3 2026", "Q2 2026", "Q1 2026"]);
    expect(labels("year")).toEqual(["2026", "2025"]);
  });

  it("reads what was typed as cents, or as whole cards", () => {
    expect(["$1,500", "12.5", "", "0", "abc", "1.234"].map((typed) => readTarget("sales", typed))).toEqual([
      150000,
      1250,
      null,
      undefined,
      undefined,
      undefined,
    ]);
    expect(["20", "2.5"].map((typed) => readTarget("cards", typed))).toEqual([20, undefined]);
  });
});
