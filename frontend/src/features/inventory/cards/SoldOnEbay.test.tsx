import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { CardRecord } from "./cardEditLogic";
import { markSoldOnEbay } from "./cardsApi";
import { SoldOnEbay } from "./SoldOnEbay";

vi.mock("./cardsApi", () => ({ markSoldOnEbay: vi.fn(), freeFromEbayOrder: vi.fn() }));

const card = { id: 7, serial: "CL-000007", status: "listed", group_count: 1 } as CardRecord;

afterEach(cleanup);

it("locks the card with the order number from eBay's email", async () => {
  const locked = { sold_on_ebay: true, ebay_order_id: "00-00000-00001" };
  vi.mocked(markSoldOnEbay).mockResolvedValue(locked);
  const onChanged = vi.fn();
  render(<SoldOnEbay card={card} onChanged={onChanged} />);
  fireEvent.click(screen.getByRole("button", { name: "It sold on eBay" }));
  expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
  fireEvent.change(screen.getByLabelText("eBay order number"), { target: { value: " 00-00000-00001 " } });
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(onChanged).toHaveBeenCalledWith(locked));
  expect(markSoldOnEbay).toHaveBeenCalledWith(7, "00-00000-00001");
});
