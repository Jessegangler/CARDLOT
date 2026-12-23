import { describe, expect, it } from "vitest";
import { teamInTitle } from "../inventory/playerInTitle";
import { byTraits, combinationOf, printRun, salesIn, traitOf, yearInTitle } from "./cardTraits";
import type { Sale } from "./performanceApi";

function sale(description: string, changes: Partial<Sale> = {}): Sale {
  return {
    card_id: 1,
    serial: "CL-000001",
    description,
    sport: "",
    lot: "TEST lot",
    channel: "ebay",
    sold_date: "2026-12-01",
    price_cents: 1000,
    net_cents: 850,
    fees_known: true,
    cost_cents: 400,
    profit_cents: 450,
    days_to_sell: 10,
    ...changes,
  };
}

const meeker = "2025 Topps Update Series - James Meeker #US326 Gold /2025 (RC)";

describe("card traits", () => {
  it("reads the year, and not a print run that looks like one", () => {
    expect(yearInTitle(meeker)).toBe("2025");
    expect(yearInTitle("2024-25 Panini Prizm Victor Wembanyama")).toBe("2024-25");
    expect(yearInTitle("Topps Chrome Gold /2025")).toBe("");
  });

  it("reads the print run", () => {
    expect(printRun(meeker)).toBe(2025);
    expect(printRun("Bowman Chrome Auto 12/99")).toBe(99);
    expect(printRun("Superfractor 1/1")).toBe(1);
    expect(printRun("2023 Prizm Silver")).toBeNull();
  });

  it("finds the team when the title names one", () => {
    expect(teamInTitle("2024 Prizm Jahmyr Gibbs Detroit Lions Silver")).toBe("Detroit Lions");
    expect(teamInTitle("Shohei Ohtani dodgers base")).toBe("Dodgers");
    expect(teamInTitle(meeker)).toBe("");
  });

  it("sorts a card into each trait", () => {
    const card = sale(meeker);
    expect(traitOf(card, "player")).toBe("James Meeker");
    expect(traitOf(card, "rookie")).toBe("Rookie");
    expect(traitOf(card, "brand")).toBe("Topps");
    expect(traitOf(card, "parallel")).toBe("Gold");
    expect(traitOf(card, "numbered")).toBe("/500 and up");
    expect(traitOf(card, "auto")).toBe("No autograph");
    expect(traitOf(card, "graded")).toBe("Raw");
    expect(traitOf(sale("2023 Prizm CJ Stroud RC PSA 10"), "graded")).toBe("PSA 10");
    expect(traitOf(sale("Optic Wembanyama Holo"), "brand")).toBe("Panini");
    expect(traitOf(sale("x", { price_cents: 7500 }), "price")).toBe("$70 and up");
  });

  it("ranks groups best first and leaves the not-found group last", () => {
    const sales = [
      sale("2025 Topps Chrome Cooper Flagg RC", { profit_cents: 900 }),
      sale("2025 Topps Chrome Cooper Flagg RC Refractor", { profit_cents: 600 }),
      sale("2024 Prizm Jayden Daniels RC", { profit_cents: 1200, days_to_sell: 2 }),
      sale("random lot of commons", { profit_cents: 5000 }),
      sale("2025 Topps Chrome Cooper FLAGG", { profit_cents: 100, days_to_sell: null }),
    ];
    const rows = byTraits(sales, ["player"], "profit");
    expect(rows.map((row) => `${row.label} ${row.cards} ${row.profitCents}`)).toEqual([
      "Cooper Flagg 3 1600",
      "Jayden Daniels 1 1200",
      "No player found 1 5000",
    ]);
    expect(byTraits(sales, ["player"], "days")[0].label).toBe("Jayden Daniels");
    expect(byTraits(sales, ["year"], "cards").map((row) => row.label)).toEqual(["2025", "2024", "No year in title"]);
    expect(salesIn(sales, ["player"], "Cooper Flagg")).toHaveLength(3);
  });

  it("combines several traits, and names only what the card has", () => {
    const sales = [
      sale("2024 Prizm TEST One RC Gold Auto Patch 5/10 PSA 10", { profit_cents: 900 }),
      sale("2024 Prizm TEST Two RC Gold Auto Patch 7/10 PSA 10", { profit_cents: 600 }),
      sale("2024 Prizm TEST Three RC Auto", { profit_cents: 700 }),
      sale("2024 Prizm TEST Four", { profit_cents: 100 }),
    ];
    const rows = byTraits(sales, ["rookie", "parallel", "numbered", "auto", "memorabilia", "graded"], "profit");
    expect(rows.map((row) => `${row.label}: ${row.cards}, ${row.profitCents}`)).toEqual([
      "Rookie · Gold · /25 or less · Autograph · Patch or relic · PSA 10: 2, 1500",
      "Rookie · Autograph: 1, 700",
      "Not a rookie · Base or not in title · Not numbered · No autograph · No patch or relic · Raw: 1, 100",
    ]);
    expect(salesIn(sales, ["rookie", "auto"], "Rookie · Autograph")).toHaveLength(3);
    expect(combinationOf(sales[3], ["auto"])).toBe("No autograph");
  });

  it("puts a combination last when one of its traits was not found", () => {
    const sales = [sale("random lot auto", { profit_cents: 9000 }), sale("2024 Prizm TEST Auto", { profit_cents: 1 })];
    expect(byTraits(sales, ["year", "auto"], "profit").map((row) => row.label)).toEqual([
      "2024 · Autograph",
      "No year in title · Autograph",
    ]);
  });

  it("uses the card's saved player, team, year and rookie first, and the title only where they're blank (#100)", () => {
    const saved = sale("2023 Topps Chrome TEST Title Guy", {
      player: "TEST Saved Player",
      team: "TEST Team",
      year: "2024-25",
      rookie: true,
    });
    expect(traitOf(saved, "player")).toBe("TEST Saved Player");
    expect(traitOf(saved, "team")).toBe("TEST Team");
    expect(traitOf(saved, "year")).toBe("2024-25");
    expect(traitOf(saved, "rookie")).toBe("Rookie");
    const blank = sale("2023 Topps Chrome", { player: "", team: "  ", year: "", rookie: false });
    expect(traitOf(blank, "year")).toBe("2023");
    expect(traitOf(blank, "rookie")).toBe("Not a rookie");
  });
});
