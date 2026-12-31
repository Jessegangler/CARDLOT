import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { quietShow } from "../../events/quietShow.testData";
import type { Goals, Sale } from "../performanceApi";
import { finishedPeriods, periodOf } from "../periods";
import { RecapNotes } from "./RecapNotes";
import { RecapShelf } from "./RecapShelf";
import { RecapStory } from "./RecapStory";
import { buildRecap, goalResults, noteColor, recapsForNotes } from "./recapLogic";
import { useRecapNotes } from "./useRecapNotes";
import { markWatched, readWatched } from "./watched";

const open = vi.fn();

/** Two of the three boards on Home. */
function Boards({ viewer = "Jaren" }: { viewer?: string }) {
  const recaps = useRecapNotes();
  return (
    <>
      {["Lucas", "Jaren"].map((person) => (
        <section key={person} aria-label={person}>
          <RecapNotes recaps={recaps} person={person} canOpen={person === viewer} open={open} />
        </section>
      ))}
    </>
  );
}
const NO_GOALS: Goals = {
  ...{ sales: null, profit: null, cards: null, days: null },
  ...{ gross: null, margin: null, average: null, fee_rate: null },
};
/** Three finished shows: one in the books, one from long ago, and one that waits for the final OK. */
const show = (id: number, name: string, date: string) => ({ type: "card_show", id, name, date, state: "done" });
const answers = {
  "/goals/history": [],
  "/goals": NO_GOALS,
  "/api/events": [
    show(7, "TEST Novi show", "2026-12-20"),
    show(8, "TEST waiting show", "2026-12-27"),
    show(6, "TEST old show", "2026-10-04"),
    { ...show(9, "TEST stream", "2026-12-21"), type: "whatnot" },
  ],
  "/to-wrap-up": [{ show_id: 8 }],
  "/7/results": quietShow,
};
const board = (person: string) => within(screen.getByRole("region", { name: person }));

let nextId = 1;
const sale = (sold_date: string, price_cents: number, more: Partial<Sale> = {}): Sale => ({
  card_id: nextId,
  serial: `CL-${nextId}`,
  description: `TEST card ${nextId++}`,
  sport: "Hockey",
  lot: "",
  channel: "ebay",
  sold_date,
  price_cents,
  net_cents: price_cents,
  fees_known: true,
  cost_cents: 500,
  profit_cents: price_cents - 500,
  days_to_sell: null,
  ...more,
});
const slide = (slides: ReturnType<typeof buildRecap>, key: string) => slides.find((one) => one.key === key);
const november = periodOf("month", "2026-11-15");

describe("periods", () => {
  it("cuts the calendar into months, quarters and years", () => {
    expect(periodOf("month", "2028-02-10")).toMatchObject({ key: "2028-02", from: "2028-02-01", to: "2028-02-29" });
    expect(periodOf("quarter", "2026-12-31")).toMatchObject({ key: "2026-Q4", from: "2026-10-01", to: "2026-12-31" });
    expect(periodOf("year", "2026-05-05")).toMatchObject({ key: "2026", from: "2026-01-01", to: "2026-12-31" });
  });

  it("lists what is over, back to the first sale", () => {
    const keys = finishedPeriods("month", "2027-01-01", "2026-10-31").map((period) => period.key);
    expect(keys).toEqual(["2026-12", "2026-11", "2026-10"]);
    expect(finishedPeriods("year", "2026-12-31", "2026-01-05")).toEqual([]);
  });
});

describe("recap", () => {
  it("tells the real figures of the period and nothing outside it", () => {
    const sales = [
      sale("2026-10-31", 1000),
      sale("2026-11-02", 2000),
      sale("2026-11-02", 9000, { description: "TEST star" }),
      sale("2026-12-01", 99000),
    ];
    const slides = buildRecap(november, sales, { ...NO_GOALS, sales: 10000 });
    expect(slide(slides, "cards")?.headline).toBe("2 cards");
    expect(slide(slides, "money")).toMatchObject({ headline: "$110" });
    expect(slide(slides, "money")?.text).toBe("$100 of that was net profit. Sales were up 1000% on October 2026!");
    expect(slide(slides, "star")?.headline).toBe("TEST star");
    expect(slide(slides, "bestDay")?.headline).toBe("Nov 2");
    expect(slide(slides, "bestMonth")).toBeUndefined();
    expect(slide(slides, "goals")?.headline).toBe("Goal reached!");
  });

  it("stays kind and honest after a bad month", () => {
    const sales = [sale("2026-10-31", 90000), sale("2026-11-02", 300)];
    const slides = buildRecap(november, sales, { ...NO_GOALS, sales: 10000 });
    expect(slide(slides, "money")?.text).toContain("Net profit came out at −$2");
    expect(slides.map((one) => one.text).join(" ")).not.toMatch(/down|fail|miss/i);
    expect(slide(slides, "goals")?.headline).toBe("Something to build on");
    expect(slide(slides, "finale")?.figures?.[0]).toEqual({ label: "Sales", value: "$3" });
  });

  it("has a short recap without any sales", () => {
    const keys = buildRecap(november, [], NO_GOALS).map((one) => one.key);
    expect(keys).toEqual(["opening", "quiet", "goals", "finale"]);
  });

  it("says when fees are missing, and names the biggest month of a quarter", () => {
    const sales = [sale("2026-10-05", 1000, { fees_known: false }), sale("2026-11-05", 5000)];
    const slides = buildRecap(periodOf("quarter", "2026-11-01"), sales, NO_GOALS);
    expect(slide(slides, "bestMonth")?.headline).toBe("November 2026");
    expect(slide(slides, "finale")?.text).toContain("before fees on 1 card");
  });

  it("names a favorite only when one stands out", () => {
    const sold = (sport: string, channel: string) => sale("2026-11-02", 1000, { sport, channel });
    const favourite = (sales: Sale[]) => slide(buildRecap(november, sales, NO_GOALS), "favourite");
    const tie = [sold("Hockey", "ebay"), sold("Football", "whatnot")];
    expect(favourite(tie)).toBeUndefined();
    expect(favourite([sold("Hockey", "ebay"), sold("Hockey", "ebay")])).toBeUndefined();
    expect(favourite([...tie, sold("Hockey", "whatnot")])?.text).toBe("2 of the 3 cards sold were Hockey.");
    expect(favourite([...tie, sold("Baseball", "ebay")])?.text).toBe("2 of the 3 cards sold went through eBay.");
  });

  it("names no biggest month when two are level", () => {
    const sales = [sale("2026-10-05", 1000), sale("2026-11-05", 1000)];
    expect(slide(buildRecap(periodOf("quarter", "2026-11-01"), sales, NO_GOALS), "bestMonth")).toBeUndefined();
  });

  it("gives only a year its extra slides", () => {
    const sales = [
      sale("2026-03-14", 90000, { description: "TEST priciest", profit_cents: -500, lot: "TEST lot A" }),
      sale("2026-10-05", 60000, { description: "TEST flip", profit_cents: 20000, days_to_sell: 2, lot: "TEST lot B" }),
      sale("2026-10-06", 50000, { days_to_sell: 1, profit_cents: -100 }),
    ];
    const extras = ["priciest", "fastestFlip", "bestLot"];
    const year = buildRecap(periodOf("year", "2026-01-01"), sales, NO_GOALS);
    expect(slide(year, "priciest")).toMatchObject({ headline: "$900" });
    expect(slide(year, "priciest")?.text).toContain("TEST priciest, sold on Mar 14");
    expect(slide(year, "fastestFlip")?.headline).toBe("2 days");
    expect(slide(year, "bestLot")?.headline).toBe("TEST lot B");
    expect(slide(year, "bestMonth")).toMatchObject({ headline: "October 2026" });
    expect(slide(year, "bestMonth")?.text).toContain("$1,100 in sales from 2 cards");
    expect(slide(year, "bestMonth")?.months?.map((month) => month.cents)).toEqual([
      0, 0, 90000, 0, 0, 0, 0, 0, 0, 110000, 0, 0,
    ]);
    for (const length of ["month", "quarter"] as const) {
      const slides = buildRecap(periodOf(length, "2026-10-05"), sales, NO_GOALS);
      expect(slides.filter((one) => extras.includes(one.key) || one.months)).toEqual([]);
    }
  });

  it("leaves out the year's slides it has nothing to tell on, and tells a lone month", () => {
    const slides = buildRecap(periodOf("year", "2026-01-01"), [sale("2026-11-02", 9000)], NO_GOALS);
    expect(slide(slides, "fastestFlip")).toBeUndefined();
    expect(slide(slides, "bestLot")).toBeUndefined();
    expect(slide(slides, "bestMonth")?.headline).toBe("November 2026");
  });

  it("draws the months of a year", () => {
    const sales = [sale("2026-10-05", 1000), sale("2026-11-05", 5000)];
    const year = periodOf("year", "2026-01-01");
    render(<RecapStory title="2026" slides={buildRecap(year, sales, NO_GOALS)} close={vi.fn()} watched={vi.fn()} />);
    while (!screen.queryByRole("heading", { name: "November 2026" })) {
      fireEvent.click(screen.getByRole("button", { name: "Next" }));
    }
    const months = within(screen.getByRole("list", { name: "Sales by month" }));
    expect(months.getAllByRole("listitem")).toHaveLength(12);
    expect(months.getByTitle("Nov 2026: $50")).toHaveClass("best");
    cleanup();
  });

  it("never rounds a goal just missed up to 100%", () => {
    expect(goalResults([sale("2026-11-02", 9999)], { ...NO_GOALS, sales: 10000 })[0]).toMatchObject({
      percent: 99,
      reached: false,
    });
  });
});

describe("sticky notes on Home", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2027, 0, 1, 12));
    vi.stubGlobal("fetch", async (path: string) => {
      const answer = Object.entries(answers).find(([part]) => path.includes(part))?.[1];
      return new Response(JSON.stringify(answer ?? [sale("2026-12-05", 2000)]));
    });
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("puts up one note for each period that ended, until it was watched", () => {
    const keys = (today: string, watched: string[] = []) => recapsForNotes(today, watched).map((period) => period.key);
    expect(keys("2027-01-01")).toEqual(["2026-12", "2026-Q4", "2026"]);
    expect(keys("2027-01-01", ["2026-Q4"])).toEqual(["2026-12", "2026"]);
    expect(keys("2026-12-21")).toEqual(["2026-11", "2026-Q3", "2025"]);
    expect(keys("2027-02-15", ["2026-Q4", "2026"])).toEqual(["2027-01"]);
  });

  it("is green when every goal was reached, red when one was not, and yellow without goals", () => {
    const sales = [sale("2026-11-02", 9000)];
    const color = (goals: Partial<Goals>) => noteColor(november, sales, { ...NO_GOALS, ...goals });
    expect(color({ sales: 9000, cards: 1 })).toBe("green");
    expect(color({ sales: 9000, cards: 2 })).toBe("red");
    expect(color({})).toBe("yellow");
  });

  it("says which goals a note is about, on every board, and opens that period", async () => {
    render(<Boards viewer="Lucas" />);
    expect(await screen.findAllByRole("button", { name: /Quarterly goals.*Q4 2026 is a wrap!/ })).toHaveLength(2);
    expect(board("Jaren").getByRole("button", { name: /Monthly goals.*December 2026/ })).toBeInTheDocument();
    fireEvent.click(board("Jaren").getByRole("button", { name: /Yearly goals/ }));
    expect(open).not.toHaveBeenCalled(); // only the owner opens a note
    fireEvent.click(board("Lucas").getByRole("button", { name: /Yearly goals.*2026/ }));
    expect(open).toHaveBeenCalledWith(expect.objectContaining({ length: "year", key: "2026" }));
    expect(board("Lucas").getByRole("button", { name: /Yearly goals/ })).toBeInTheDocument();
  });

  it("leaves the note up when it is clicked", async () => {
    render(<Boards />);
    await screen.findAllByRole("button", { name: /Quarterly goals/ });
    fireEvent.click(board("Jaren").getByRole("button", { name: /Quarterly goals/ }));
    expect(board("Jaren").getByRole("button", { name: /Quarterly goals/ })).toBeInTheDocument();
  });

  it("takes the note down only for whoever watched to the end", () => {
    render(
      <RecapShelf
        length="month"
        sales={[sale("2026-12-05", 2000)]}
        past={[]}
        today="2027-01-01"
        startWith={periodOf("month", "2026-12-05")}
        viewer="Jaren"
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    fireEvent.click(screen.getByRole("button", { name: "Close the recap" }));
    expect(readWatched()).toEqual({});
    fireEvent.click(screen.getByRole("button", { name: /December/ }));
    while (screen.queryByRole("button", { name: "Next" }))
      fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.getByRole("button", { name: "Done" })).toBeInTheDocument();
    expect(readWatched()).toEqual({ Jaren: [periodOf("month", "2026-12-05").key] });
  });

  it("plays the recap a slide at a time and closes with Escape", () => {
    const close = vi.fn();
    const { container } = render(
      <RecapStory
        title="November 2026"
        slides={buildRecap(november, [sale("2026-11-05", 2000)], NO_GOALS)}
        close={close}
        watched={vi.fn()}
      />,
    );
    expect(container.querySelector(".recap-confetti")).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(container.querySelector(".recap-confetti")).toBeNull();
    expect(screen.getByRole("heading", { name: "1 card" })).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(close).toHaveBeenCalled();
  });

  it("leaves the board of whoever watched the recap, and stays on the others", async () => {
    markWatched("Jaren", periodOf("quarter", "2026-12-05").key);
    render(<Boards />);
    expect(await screen.findAllByRole("button", { name: /is a wrap!/ })).toHaveLength(7);
    expect(board("Jaren").queryByRole("button", { name: /Q4 2026/ })).toBeNull();
    expect(board("Lucas").getByRole("button", { name: /Q4 2026/ })).toBeInTheDocument();
  });

  it("puts up a note for a card show in the books, plays it there, and takes it off one board", async () => {
    render(<Boards />);
    const notes = await screen.findAllByRole("button", { name: /Card show.* is a wrap!/ });
    expect(notes.map((note) => note.textContent)).toEqual(Array(2).fill("🎉 Card showTEST Novi show is a wrap!"));
    fireEvent.click(board("Jaren").getByRole("button", { name: /Novi/ }));
    await screen.findByRole("dialog", { name: "Recap of TEST Novi show" });
    while (screen.queryByRole("button", { name: "Next" }))
      fireEvent.click(screen.getByRole("button", { name: "Next" }));
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(board("Jaren").queryByRole("button", { name: /Novi/ })).toBeNull();
    expect(board("Lucas").getByRole("button", { name: /Novi/ })).toBeInTheDocument();
  });

  it("keeps every card show's recap on the shelf", async () => {
    const shelf = { length: "month" as const, startWith: null, sales: [], past: [], today: "2027-01-01" };
    render(<RecapShelf {...shelf} viewer="Jaren" />);
    expect(await screen.findByRole("button", { name: /TEST old show/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /TEST waiting show/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Novi/ }));
    expect(await screen.findByRole("dialog", { name: "Recap of TEST Novi show" })).toBeInTheDocument();
  });
});
