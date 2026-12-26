import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { booksApi, type Account, type StatementPreview } from "../../api";
import { StatementPreviewModal } from "./StatementPreviewModal";

const NONE = { count: 0, money_in_cents: 0, money_out_cents: 0, lines: [] };
const LINE = { row: 2, line_date: "2026-12-01", description: "TEST SHOP", amount_cents: -4800 };
const ASKING: StatementPreview = {
  has_own_importer: false,
  choices: { date: "Date", description: "Description", amount: "Amount" },
  columns: [{ index: 0, heading: "Trans Date", column: "date", samples: ["12/01/2026"] }],
  missing: [],
  asks_day_first: false,
  asks_plus_is_out: true,
  day_first: false,
  plus_is_out: null,
  is_clear: false,
  new: NONE,
  maybe_in: NONE,
  already_in: 0,
  left_out: [],
  left_out_count: 0,
  warnings: [],
  seen: "first",
};
const ANSWERED: StatementPreview = {
  ...ASKING,
  asks_plus_is_out: false,
  plus_is_out: true,
  is_clear: true,
  new: { count: 1, money_in_cents: 0, money_out_cents: 4800, lines: [LINE] },
  maybe_in: { count: 1, money_in_cents: 500, money_out_cents: 0, lines: [{ ...LINE, row: 3, amount_cents: 500 }] },
  seen: "second",
};

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it("imports nothing before its question is answered, and then what was looked at", async () => {
  const read = vi.spyOn(booksApi, "previewStatement").mockResolvedValue(ANSWERED);
  const save = vi.spyOn(booksApi, "importStatement").mockResolvedValue({ added: 1, already_in: 0 });
  const file = new File(["x"], "card.csv");
  const onImported = vi.fn();
  render(
    <StatementPreviewModal
      file={file}
      account={{ id: 7, name: "Test Credit Card" } as Account}
      firstPreview={ASKING}
      onClose={vi.fn()}
      onImported={onImported}
    />,
  );
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Import" }).disabled).toBe(true);

  fireEvent.change(screen.getByLabelText("How does this statement show something you paid for?"), {
    target: { value: "true" },
  });
  const answers = { columns: {}, plusIsOut: true };
  expect(read).toHaveBeenCalledWith(file, 7, answers);
  // The line that may be in already stays out unless somebody says otherwise.
  fireEvent.click(await screen.findByRole("button", { name: "Import 1 line" }));
  await waitFor(() => expect(onImported).toHaveBeenCalled());
  expect(save).toHaveBeenCalledWith(file, 7, answers, { seen: "second", bringInDoubts: false });
});
