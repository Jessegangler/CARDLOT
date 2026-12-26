import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { booksApi } from "../api";
import { YearEndScreen } from "./YearEndScreen";

describe("Tax time", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("shows each partner's third and the 1099-K check, and downloads the package in one click", async () => {
    vi.spyOn(booksApi, "yearEndSummary").mockResolvedValue({
      year: 2026,
      net_profit_cents: 30_001,
      partner_shares: { Jesse: 10_001, Lucas: 10_000, Jaren: 10_000 },
      share_words: { Jesse: "1/3", Lucas: "1/3", Jaren: "1/3" },
      no_split_because: "",
      filing: {
        title: "Filed as a partnership",
        treatment: "partnership",
        forms: "Form 1065",
        checklist: ["The agreement"],
        review: "",
      },
      platform_sales: { ebay: 50_000, whatnot: 20_000 },
    });
    const download = vi.spyOn(booksApi, "downloadYearEnd").mockResolvedValue(undefined);
    render(<YearEndScreen isApprover go={vi.fn()} />);

    expect(await screen.findByText("Jesse's third")).toBeTruthy();
    expect(screen.getByText("$100.01")).toBeTruthy();
    expect(screen.getByText("$500.00")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /download the \d+ package/i }));
    expect(download).toHaveBeenCalled();
  });

  it("offers no split to a business with one owner, and never says partner", async () => {
    vi.spyOn(booksApi, "yearEndSummary").mockResolvedValue({
      year: 2026,
      net_profit_cents: 30_001,
      partner_shares: {},
      share_words: {},
      no_split_because: "The business has one owner, so there is no profit to split.",
      filing: {
        title: "Filed as an S corporation",
        treatment: "s_corporation",
        forms: "Form 1120-S",
        checklist: ["The letter"],
        review: "",
      },
      platform_sales: { ebay: 50_000, whatnot: 20_000 },
    });
    const { container } = render(<YearEndScreen isApprover go={vi.fn()} />);

    expect(await screen.findByText(/one owner/)).toBeTruthy();
    expect(screen.getByText("Form 1120-S")).toBeTruthy();
    expect(screen.getByText("The letter")).toBeTruthy();
    expect(screen.getByText(/what each owner took out/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /split/i })).toBeNull();
    expect(container.textContent).not.toMatch(/partner/i);
  });

  it("names no form while it isn't clear how the business files", async () => {
    vi.spyOn(booksApi, "yearEndSummary").mockResolvedValue({
      year: 2026,
      net_profit_cents: 30_001,
      partner_shares: {},
      share_words: {},
      no_split_because: "It changed.",
      filing: {
        title: "How the business files needs a look",
        treatment: "",
        forms: "",
        checklist: [],
        review: "It changed.",
      },
      platform_sales: { ebay: 0, whatnot: 0 },
    });
    render(<YearEndScreen isApprover go={vi.fn()} />);

    expect(await screen.findByText(/no form is picked/)).toBeTruthy();
    expect(screen.queryByText(/go over with your accountant/)).toBeNull();
    expect(screen.getByRole("button", { name: /download the \d+ package/i })).toBeTruthy();
  });
});
