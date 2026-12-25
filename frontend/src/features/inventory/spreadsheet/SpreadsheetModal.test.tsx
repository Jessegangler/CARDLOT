import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { setPermissions } from "../../../lib/whoIsIn";
import { InventoryDatabase } from "../InventoryDatabase";
import { SpreadsheetModal } from "./SpreadsheetModal";
import type { Preview, SheetImport } from "./spreadsheetApi";
import { changeColumn, NO_CHOICES, problemsCsv } from "./spreadsheetLogic";

const IMPORTED: SheetImport = {
  id: 7,
  created_at: "2026-12-23T12:00:00Z",
  created_by: "TEST",
  file_name: "TEST.csv",
  name: "TEST",
  cards: 2,
  cost_cents: 1500,
  sold_cards: 0,
  rows_left_out: 1,
  rows_already_in: 0,
  undone_at: null,
  can_undo: true,
  why_not: "",
};

const NONE = { cards: 0, cost_cents: 0 };

function preview(costCents: number, field: string | null): Preview {
  const column = {
    sureness: "guess" as const,
    why: "TEST reason.",
    samples: ["7.50"],
    chosen_by_person: false,
    as_last_time: false,
  };
  return {
    file_name: "TEST.csv",
    already_in: "",
    fields: [{ key: "cost_cents", label: "Price paid" }],
    sheets: [
      {
        name: "TEST",
        is_read: true,
        reason: "",
        recognised_as: null,
        cards: 2,
        columns: [{ ...column, index: 1, heading: "Money", field }],
        asks_day_first: false,
        warnings: [],
      },
    ],
    totals: { cards: 2, cost_cents: costCents, purchase_fees_cents: 0, sold: 0, listed: 0, problem_rows: 1 },
    again: { in_file: { cards: 2, cost_cents: costCents }, sure: NONE, left_out: NONE, doubts: [] },
    seen: `TEST ${costCents}`,
    cards: [],
    problems: [{ sheet: "TEST", row: 4, reason: "TEST problem.", values: { Money: "ten" }, columns: [1] }],
    more_problems: 0,
    left_blank: [],
    more_left_blank: 0,
    warnings: [],
  };
}

const answer = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });

/** Opens the window with a file dropped in it. `previews` answer the reads, in order. */
async function openWithFile(...previews: (Preview | Promise<Response>)[]) {
  const calls: { path: string; form: FormData | null }[] = [];
  vi.stubGlobal("fetch", (path: string, init: RequestInit) => {
    calls.push({ path, form: init.body instanceof FormData ? init.body : null });
    if (path.endsWith("/import-previews")) {
      const next = previews.shift();
      return next instanceof Promise ? next : Promise.resolve(answer(next));
    }
    return Promise.resolve(answer(init.method === "GET" ? [] : IMPORTED));
  });
  const v = { inventoryChanged: vi.fn(), closeSpreadsheet: vi.fn() };
  render(<SpreadsheetModal v={v} />);
  const file = new File(["TEST"], "TEST.csv");
  fireEvent.change(screen.getByLabelText("Your spreadsheet"), { target: { files: [file] } });
  await screen.findByText("Here's how I read your cards. Is this right?");
  return { v, calls, saves: () => calls.filter((call) => call.path === "/api/inventory/imports" && call.form) };
}

const money = () => screen.getByLabelText('What "Money" is');
const yep = () => screen.getByRole("button", { name: "Yep, that looks right" });

describe("Bring in a spreadsheet", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("shows how the file is read, and saves only after the button, with the totals that are on the screen", async () => {
    const { v, saves } = await openWithFile(preview(0, null), preview(1500, "cost_cents"));
    expect(screen.getByText(/2 cards are ready, 1 row needs a look/)).toBeVisible();
    expect(screen.getByText(/TEST problem/)).toBeVisible();

    fireEvent.change(money(), { target: { value: "cost_cents" } });
    expect(yep()).toBeDisabled(); // the totals on the screen are the old ones
    await screen.findByText("$15.00");
    expect(saves()).toEqual([]);

    fireEvent.click(yep());
    await screen.findByText("2 cards are in");
    const form = saves()[0].form!;
    expect([form.get("cards"), form.get("cost_cents"), form.get("seen")]).toEqual(["2", "1500", "TEST 1500"]);
    expect(JSON.parse(String(form.get("corrections")))).toEqual([{ sheet: "TEST", column: 1, field: "cost_cents" }]);
    expect(v.inventoryChanged).toHaveBeenCalledOnce();
  });

  it("ignores a late answer to an earlier choice", async () => {
    let answerLate = (_: Response) => {};
    const late = new Promise<Response>((done) => (answerLate = done));
    await openWithFile(preview(0, null), late, preview(1500, "cost_cents"));
    fireEvent.change(money(), { target: { value: "leave_out" } });
    fireEvent.change(money(), { target: { value: "cost_cents" } });
    await screen.findByText("$15.00");
    answerLate(answer(preview(99, "leave_out")));
    await new Promise((done) => setTimeout(done));
    expect(screen.getByText("$15.00")).toBeVisible();
    expect(money()).toHaveValue("cost_cents");
  });

  it("asks about a card that may be in already, and leaves it out until someone says otherwise", async () => {
    const asked = (bringIn: boolean): Preview => {
      const row = { sheet: "TEST", row: 3, title: "TEST b", cost_cents: 500, bring_in: bringIn };
      const card = { serial: "CL-000009", card_title: "TEST other", card_cost_cents: 100 };
      const one = { cards: 1, cost_cents: 500 };
      const doubt = {
        ...one,
        kind: "other_card" as const,
        rows: 1,
        bring_in: false,
        first_rows: [{ ...row, ...card }],
      };
      const again = { in_file: { cards: 2, cost_cents: 1500 }, sure: NONE, left_out: bringIn ? NONE : one };
      return { ...preview(bringIn ? 1500 : 1000, "cost_cents"), again: { ...again, doubts: [doubt] } };
    };
    const { saves } = await openWithFile(asked(false), asked(true));
    expect(screen.getByText("1 may be in, 1 is new.")).toBeVisible();
    expect(screen.getByText(/Left out, because they are in or may be: 1 for \$5\.00/)).toBeVisible();
    expect(screen.getByLabelText("Already in")).toBeChecked();
    fireEvent.click(screen.getByLabelText("Bring in too"));
    await screen.findByText("$15.00");
    fireEvent.click(yep());
    await screen.findByText("2 cards are in");
    const rows = JSON.parse(String(saves()[0].form!.get("bring_in_rows")));
    expect(rows).toEqual([{ sheet: "TEST", row: 3, bring_in: true }]);
  });

  it("asks whether a row with many cards is a pile, and saves the answer", async () => {
    const box = { sheet: "TEST", row: 2, name: "TEST Dollar box", cards: 400, cost_cents: 1500 };
    const read = (becomes: "cards" | "pile"): Preview => ({
      ...preview(1500, "cost_cents"),
      boxes: [{ ...box, asking_price_cents: 100, becomes, cards_in_pile: null }],
    });
    const { saves } = await openWithFile(read("cards"), read("pile"));
    expect(screen.getByText("400 cards for $15.00 · asking $1.00 each")).toBeVisible();
    expect(screen.getByLabelText("The same card")).toBeChecked();
    fireEvent.click(screen.getByLabelText("A pile"));
    await waitFor(() => expect(yep()).toBeEnabled());
    expect(screen.getByLabelText("A pile")).toBeChecked();
    fireEvent.click(yep());
    await screen.findByText("2 cards are in");
    const boxes = JSON.parse(String(saves()[0].form!.get("boxes")));
    expect(boxes).toEqual([{ sheet: "TEST", row: 2, becomes: "pile" }]);
  });

  it("saves what was typed in a row, and takes it back with Undo", async () => {
    const read = preview(1500, "cost_cents");
    const fixed = { ...preview(2500, "cost_cents"), problems: [] };
    fixed.totals = { ...fixed.totals, cards: 3, problem_rows: 0 };
    const { calls, saves } = await openWithFile(read, fixed, read, fixed);
    const type = (value: string) => {
      fireEvent.change(screen.getByRole("textbox", { name: "Money" }), { target: { value } });
      fireEvent.click(screen.getByRole("button", { name: "Add this card" }));
    };
    type("10");
    expect(yep()).toBeDisabled(); // the totals don't have it yet
    await screen.findByText("$25.00");
    expect(screen.getByText(/Money is now 10/)).toBeVisible();

    fireEvent.click(screen.getByRole("button", { name: "Undo row 4" }));
    await screen.findByText("$15.00");
    expect(calls.at(-1)!.form!.get("typed")).toBeNull();
    expect(screen.getByRole("textbox", { name: "Money" })).toHaveValue("ten");

    type("10");
    await screen.findByText("$25.00");
    fireEvent.click(yep());
    await screen.findByText("2 cards are in");
    const typed = [{ sheet: "TEST", row: 4, column: 1, value: "10" }];
    expect(JSON.parse(String(saves()[0].form!.get("typed")))).toEqual(typed);
  });

  it("undoes the import after one more click", async () => {
    const { v, calls } = await openWithFile(preview(1500, "cost_cents"));
    fireEvent.click(yep());
    fireEvent.click(await screen.findByRole("button", { name: "Undo this import" }));
    expect(calls.some((call) => call.path.endsWith("/undo"))).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Yes, take out 2 cards" }));
    await waitFor(() => expect(v.inventoryChanged).toHaveBeenCalledTimes(2));
    expect(calls.some((call) => call.path === "/api/inventory/imports/7/undo")).toBe(true);
    expect(screen.getByText("Drop your spreadsheet here")).toBeVisible();
  });

  it("has a button in Inventory for who may save it, and not for the accountant", () => {
    vi.stubGlobal("fetch", () => new Promise(() => {}));
    const button = () => screen.queryByRole("button", { name: "Bring in a spreadsheet" });
    setPermissions(["see_cards", "see_cost"]);
    const { rerender } = render(<InventoryDatabase v={{ role: "accountant" }} />);
    expect(button()).toBeNull();
    setPermissions(["see_cards", "import_cards"]);
    rerender(<InventoryDatabase v={{ role: "approver" }} />);
    expect(button()).toBeVisible();
    setPermissions(undefined);
  });

  it("gives a field to one column, and never writes a formula in the file of problem rows", () => {
    const first = changeColumn(NO_CHOICES, "TEST", 1, "cost_cents");
    expect(changeColumn(first, "TEST", 2, "cost_cents").corrections).toEqual([
      { sheet: "TEST", column: 2, field: "cost_cents" },
    ]);
    const csv = problemsCsv([
      { sheet: "TEST", row: 4, reason: "TEST", values: { Card: "=1+1", Paid: "-5.00" }, columns: [] },
    ]);
    expect(csv.split("\r\n")[1]).toBe(`'=1+1,-5.00,"TEST, row 4",TEST`);
  });
});
