import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { setSeeingAs, type Permission } from "../../lib/whoIsIn";
import { firstRange } from "../performance/dateRange";
import { FIGURES, figuresFor, loadFigures, pickedFigures } from "./homeFigures";
import { MyFigures } from "./MyFigures";

const TODAY = "2026-12-26";
const seller = (permission: Permission) => ["see_team", "see_cards", "sell"].includes(permission);

function serverWith(answers: Record<string, unknown>) {
  const fetched = vi.fn(async (path: string) => new Response(JSON.stringify(answers[path.split("?")[0]])));
  vi.stubGlobal("fetch", fetched);
  return fetched;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  setSeeingAs("");
});

it("never offers or shows a figure they may not see, whatever is saved", () => {
  expect(figuresFor(seller)).toEqual(["in_stock", "listed", "to_ship"]);
  expect(pickedFigures(["profit", "to_ship", "cash", "stock_cost"], seller)).toEqual(["to_ship"]);
});

it("asks only for what the picked figures need", async () => {
  const fetched = serverWith({ "/api/sabo/shipping": { since: null, to_ship: [{}, {}], shipped: [] } });
  const data = await loadFigures(["to_ship"], firstRange(TODAY), TODAY);
  expect(FIGURES.to_ship.words(data)).toBe("2");
  expect(fetched).toHaveBeenCalledTimes(1);
});

it("shows cash and sales tax, but asks for neither while looking as someone else", async () => {
  const fetched = serverWith({ "/api/performance/owners": { cash: { money_cents: 123400, sales_tax_cents: 5600 } } });
  const data = await loadFigures(["cash", "sales_tax"], firstRange(TODAY), TODAY);
  expect([FIGURES.cash.words(data), FIGURES.sales_tax.words(data)]).toEqual(["$1,234", "$56"]);
  setSeeingAs("TEST Ann");
  expect(FIGURES.cash.words(await loadFigures(["cash"], firstRange(TODAY), TODAY))).toBeNull();
  expect(fetched).toHaveBeenCalledTimes(1);
});

it("shows a dash for a figure that is refused, and the others as usual", async () => {
  const refused = new Response(JSON.stringify({ detail: "Not with your role." }), { status: 403 });
  const shipping = { since: null, to_ship: [{}, {}], shipped: [] };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string) =>
      path.startsWith("/api/performance/owners") ? refused : new Response(JSON.stringify(shipping)),
    ),
  );
  render(<MyFigures ids={["to_ship", "cash"]} range={firstRange(TODAY)} today={TODAY} />);
  expect(await screen.findByText("2")).toBeInTheDocument();
  expect(screen.getByText("—")).toBeInTheDocument();
  expect(screen.getByText("Not with your role.")).toBeInTheDocument();
});
