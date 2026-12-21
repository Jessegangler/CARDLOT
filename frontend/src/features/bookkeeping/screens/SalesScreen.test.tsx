import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { booksApi } from "../api";
import { SalesScreen } from "./SalesScreen";

describe("Sales overview", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("shows income per channel and the total", async () => {
    const sales = vi.spyOn(booksApi, "sales").mockResolvedValue({
      date_from: "2026-01-01",
      date_to: "2026-12-21",
      by_channel: { ebay: 10_000, whatnot: 4_000, direct: 0, in_person: 0 },
    });
    render(<SalesScreen isApprover go={vi.fn()} />);

    expect(await screen.findByText("Total $140.00")).toBeTruthy();
    expect(screen.getByText("Whatnot")).toBeTruthy();
    expect(sales).toHaveBeenCalledWith(expect.stringMatching(/-01-01$/), expect.any(String));
  });
});
