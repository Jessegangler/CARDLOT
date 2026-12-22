import { describe, expect, it } from "vitest";
import type { Journal } from "../../api";
import {
  blankLine,
  canEdit,
  DEFAULT_JOURNAL_SORT,
  formProblem,
  formTotals,
  journalCounts,
  nextJournalSort,
  toJournalInput,
  visibleJournals,
  type FormLine,
  type JournalFilter,
} from "./journalView";

const EVERYTHING: JournalFilter = { tab: "all", search: "", dateFrom: "", dateTo: "" };

function journal(fields: Partial<Journal>): Journal {
  const line = { id: 1, account_id: 1, description: "", tax_rate: "", card_id: null, contact_id: null };
  return {
    id: 1,
    xero_journal_id: null,
    narration: "TEST journal",
    entry_date: "2026-11-01",
    status: "posted",
    source: "manual",
    total_cents: 123456,
    files: 0,
    lines: [
      { ...line, account_code: "5000", account_name: "Cost of Goods Sold", debit_cents: 123456, credit_cents: 0 },
      { ...line, id: 2, account_code: "1290", account_name: "Card Inventory", debit_cents: 0, credit_cents: 123456 },
    ],
    ...fields,
  };
}

function line(fields: Partial<FormLine>): FormLine {
  return { ...blankLine(), ...fields };
}

const BALANCED = [line({ accountId: 1, debit: "12.50" }), line({ accountId: 2, credit: "12.50" })];

describe("the journal list", () => {
  const list = [
    journal({ id: 1, entry_date: "2026-10-01", narration: "October" }),
    journal({ id: 2, entry_date: "2026-11-15", narration: "November", status: "voided" }),
    journal({ id: 3, entry_date: "2026-12-01", narration: "December", status: "draft", total_cents: 500 }),
  ];
  const ids = (filter: Partial<JournalFilter>) =>
    visibleJournals(list, { ...EVERYTHING, ...filter }, DEFAULT_JOURNAL_SORT).map((item) => item.id);

  it("starts with the newest and keeps each status on its tab", () => {
    expect(ids({})).toEqual([3, 2, 1]);
    expect(ids({ tab: "voided" })).toEqual([2]);
    expect(journalCounts(list)).toEqual({ all: 3, draft: 1, posted: 1, voided: 1 });
  });

  it("finds by title, account and amount, typed with or without the comma", () => {
    expect(ids({ search: "october" })).toEqual([1]);
    expect(ids({ search: "card inventory" })).toEqual([3, 2, 1]);
    expect(ids({ search: "1234.56" })).toEqual([2, 1]);
    expect(ids({ search: "nothing like it" })).toEqual([]);
  });

  it("counts both end dates in", () => {
    expect(ids({ dateFrom: "2026-10-01", dateTo: "2026-11-15" })).toEqual([2, 1]);
  });

  it("sorts amounts as numbers and turns around on a second click", () => {
    const byAmount = nextJournalSort(DEFAULT_JOURNAL_SORT, "total_cents");
    expect(visibleJournals(list, EVERYTHING, byAmount).at(-1)?.id).toBe(3);
    expect(nextJournalSort(byAmount, "total_cents").ascending).toBe(true);
  });

  it("lets only journals written by hand be changed", () => {
    expect(canEdit(journal({}))).toBe(true);
    expect(canEdit(journal({ source: "cogs" }))).toBe(false);
    expect(canEdit(journal({ source: "xero_history" }))).toBe(false);
    expect(canEdit(journal({ status: "voided" }))).toBe(false);
  });
});

describe("the journal form", () => {
  it("adds up each side", () => {
    expect(formTotals(BALANCED)).toEqual({ debit: 1250, credit: 1250 });
  });

  it("accepts equal debits and credits and leaves out unused rows", () => {
    const lines = [...BALANCED, blankLine()];
    expect(formProblem("Title", "2026-12-01", lines)).toBe("");
    const input = toJournalInput(" Title ", "2026-12-01", lines, true, false);
    expect(input.lines).toHaveLength(2);
    expect(input.lines[0]).toMatchObject({ account_id: 1, debit_cents: 1250, credit_cents: 0, description: "Title" });
  });

  it.each([
    ["no title", "", BALANCED, "title"],
    ["one side bigger", "T", [BALANCED[0], line({ accountId: 2, credit: "12.00" })], "$0.50 apart"],
    ["no account", "T", [line({ debit: "5" }), BALANCED[1]], "account on line 1"],
    ["no amount", "T", [BALANCED[0], line({ accountId: 2 })], "Line 2 needs"],
    ["letters for an amount", "T", [BALANCED[0], line({ accountId: 2, credit: "abc" })], "line 2 is not a number"],
    ["nothing filled in", "T", [blankLine(), blankLine()], "at least two lines"],
  ])("refuses %s", (_what, title, lines, message) => {
    expect(formProblem(title, "2026-12-01", lines)).toContain(message);
  });
});
