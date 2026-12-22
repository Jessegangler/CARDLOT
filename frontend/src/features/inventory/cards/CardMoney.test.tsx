import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { CardRecord, CardSale } from "./cardEditLogic";
import { CardMoney } from "./CardMoney";

const sale: CardSale = {
  sold_date: "2026-05-01",
  price_cents: 4000,
  net_cents: 3300,
  fees_known: true,
  profit_before_fees_cents: 2000,
  profit_cents: 950,
};
const card = { cost_cents: 2000, purchase_fees_cents: 350, sale } as CardRecord;
const valueOf = (label: string) => screen.getByText(label).nextSibling?.textContent;

describe("the money boxes in Card details", () => {
  afterEach(cleanup);

  it("shows the cost with fees, the sale and both profits", () => {
    render(<CardMoney card={card} />);
    expect(valueOf("Cost after fees")).toBe("$23.50");
    expect(valueOf("Sold price after fees")).toBe("$33.00");
    expect(valueOf("Profit before fees")).toBe("$20.00");
    expect(valueOf("Profit after fees")).toBe("$9.50");
  });

  it("shows a loss as a loss", () => {
    render(<CardMoney card={{ ...card, sale: { ...sale, profit_cents: -1450 } }} />);
    expect(valueOf("Profit after fees")).toBe("-$14.50");
  });

  it("does not claim a profit after fees while the fees are not known", () => {
    render(<CardMoney card={{ ...card, sale: { ...sale, fees_known: false } }} />);
    expect(valueOf("Profit after fees")).toBe("—");
  });

  it("shows nothing for a card that is not sold and has no fees", () => {
    const { container } = render(<CardMoney card={{ ...card, purchase_fees_cents: null, sale: null }} />);
    expect(container.textContent).toBe("");
  });
});
