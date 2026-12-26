import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { BuyCheckTab } from "./BuyCheckTab";
import { checkBuy, type BuyCheck } from "./tablePricesApi";

vi.mock("./tablePricesApi", async (real) => ({ ...(await real<object>()), checkBuy: vi.fn() }));
afterEach(cleanup);

const PAGES = { listed_search_url: "https://ebay.test/now", sold_search_url: "https://ebay.test/sold" };
const SOLD = { price_cents: 10_000, where: "on Whatnot", sold_on: "2026-11-03", title: "TEST" };
const FOUND: BuyCheck = {
  verdict: "counter",
  own_sale: SOLD,
  most_to_pay_cents: 5_425,
  title_too_vague: false,
  ...PAGES,
};

async function ask(answer: BuyCheck) {
  vi.mocked(checkBuy).mockResolvedValue(answer);
  render(<BuyCheckTab />);
  expect(screen.getByRole("button", { name: "Check" })).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Card"), { target: { value: " 2025 TEST Chrome Sam Testman #1 " } });
  fireEvent.change(screen.getByLabelText("They ask"), { target: { value: "60" } });
  fireEvent.click(screen.getByRole("button", { name: "Check" }));
  expect(await screen.findByRole("link", { name: /See this card on eBay/ })).toBeInTheDocument();
  return screen.getByRole("status");
}

it("says what to offer and why, until something else is typed", async () => {
  const answer = await ask(FOUND);
  expect(checkBuy).toHaveBeenCalledWith("2025 TEST Chrome Sam Testman #1", 6_000);
  expect(answer).toHaveTextContent("Offer $54.25");
  expect(answer).toHaveTextContent("We sold this card for $100.00 on Whatnot on Nov 3, 2026");
  fireEvent.change(screen.getByLabelText("They ask"), { target: { value: "50" } });
  expect(answer).toBeEmptyDOMElement();
});

it.each([
  [{ ...FOUND, verdict: "buy" } as const, "Buy"],
  [{ ...FOUND, verdict: "pass" } as const, "Pass"],
  [
    { ...PAGES, verdict: "unknown", own_sale: null, most_to_pay_cents: null, title_too_vague: false } as const,
    "gives no advice",
  ],
  [
    { ...PAGES, verdict: "unknown", own_sale: null, most_to_pay_cents: null, title_too_vague: true } as const,
    "year and the player",
  ],
])("answers %#", async (answer, words) => {
  expect(await ask(answer)).toHaveTextContent(words);
});
