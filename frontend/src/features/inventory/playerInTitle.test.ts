import { describe, expect, it } from "vitest";
import { playerAfterTitleChange, playerInTitle } from "./playerInTitle";

describe("playerInTitle", () => {
  it.each([
    // The way our titles are written
    ["2025 Topps Chrome - Jackson Holliday #88 (RC)", "Jackson Holliday"],
    ["2026 Topps Series 1 - Future Stars Kristian Campbell #125 Green Rainbow Foil /99", "Kristian Campbell"],
    ["2023 Donruss Optic - CJ Stroud Rated Rookie", "CJ Stroud"],
    ["1997 Topps - Sweet Strokes Gary Sheffield #SS13", "Gary Sheffield"],
    ["2001 Topps - Ichiro #726", "Ichiro"],
    // The name anywhere else
    ["2025 Topps Finest Cooper Flagg Finishers RC", "Cooper Flagg"],
    ["Panini Select 2024-25 Victor Wembanyama Spurs Concourse Silver Prizm #9", "Victor Wembanyama"],
    ["Shohei Ohtani 2018 Topps Update PSA 10 Los Angeles Angels", "Shohei Ohtani"],
    ["2020 Panini Prizm Justin Herbert Chargers Rookie Auto 12/25", "Justin Herbert"],
    // Names with more than two plain words
    ["2024 Bowman Chrome Elly De La Cruz Refractor", "Elly De La Cruz"],
    ["1989 Upper Deck Ken Griffey Jr. #1", "Ken Griffey Jr."],
    ["2024 Topps - Jung Hoo Lee #50", "Jung Hoo Lee"],
    ["2021 Mosaic Amon-Ra St. Brown Lions", "Amon-Ra St. Brown"],
    ["2018 Prizm Shai Gilgeous-Alexander #184", "Shai Gilgeous-Alexander"],
    ["2018 Topps Ronald Acuña Jr. RC", "Ronald Acuña Jr."],
    // Names that look like colours or teams
    ["2021 Prizm Jalen Green Green Wave /75", "Jalen Green"],
    ["2016 Select Blue Jaylen Brown Celtics", "Jaylen Brown"],
    ["1980 Topps Magic Johnson Lakers", "Magic Johnson"],
    ["2022 Prizm Paolo Banchero Orlando Magic", "Paolo Banchero"],
    ["2024 Donruss Jrue Holiday Boston Celtics", "Jrue Holiday"],
    ["2022 Topps Julio Rodríguez Dallas Stars", "Julio Rodríguez"],
    // An unknown word stuck to the name
    ["2024 Topps - Zany Swingers Aaron Judge #ZS1", "Aaron Judge"],
    // Capitals
    ["2024 prizm caitlin clark #22 silver", "Caitlin Clark"],
    ["2023 OPTIC CJ STROUD", "CJ Stroud"],
    ["2020 select t.j. watt", "T.J. Watt"],
    ["2015 young guns connor mcdavid", "Connor McDavid"],
    ["2024 Topps LeBron James", "LeBron James"],
  ])("%s", (title, player) => {
    expect(playerInTitle(title)).toBe(player);
  });

  it.each([
    "",
    "   ",
    "2025 Topps Chrome",
    "2025 Topps Chrome - ",
    "20/25 2023 Panini All-Time Contenders Autographs",
    "2024 Prizm Silver New York Yankees #12",
    "#88 /99 (RC) ???",
  ])("finds no name in %j", (title) => {
    expect(playerInTitle(title)).toBe("");
  });
});

describe("playerAfterTitleChange", () => {
  it("follows the title letter by letter", () => {
    const title = "2024 Prizm Caitlin Clark Silver";
    let row = { title: "", player: "" };
    for (let length = 1; length <= title.length; length += 1) {
      const typed = title.slice(0, length);
      row = { title: typed, player: playerAfterTitleChange(row, typed) };
    }
    expect(row.player).toBe("Caitlin Clark");
  });

  it("changes the name when the title gets a different player", () => {
    const row = { title: "2024 Prizm Caitlin Clark", player: "Caitlin Clark" };
    expect(playerAfterTitleChange(row, "2024 Prizm Angel Reese")).toBe("Angel Reese");
    expect(playerAfterTitleChange(row, "")).toBe("");
  });

  it("keeps a name typed by hand", () => {
    const row = { title: "2024 Prizm Caitlin Clark", player: "C. Clark" };
    expect(playerAfterTitleChange(row, "2024 Prizm Caitlin Clark Silver")).toBe("C. Clark");
  });
});
