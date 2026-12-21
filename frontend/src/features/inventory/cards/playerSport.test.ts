import { describe, expect, it } from "vitest";
import { playerInTitle, playerToUpdate } from "./playerSport";

describe("a player's sport", () => {
  it.each([
    ["2025-26 Topps Chrome VJ Edgecombe #250 (RC)", "VJ Edgecombe"],
    ["2025 Topps Chrome - Jackson Holliday #88 (RC)", "Jackson Holliday"],
    ["2023 Donruss Optic - CJ Stroud Rated Rookie", "CJ Stroud"],
    ["2025-26 Topps Basketball #12 VJ Edgecombe Philadelphia 76ers", "VJ Edgecombe"],
    ["2024 Bowman Chrome Elly De La Cruz Refractor", "Elly De La Cruz"],
    ["2024 Prizm Marvin Harrison Jr. Silver", "Marvin Harrison Jr."],
    ["2024 Panini Select Shai Gilgeous-Alexander /99", "Shai Gilgeous-Alexander"],
  ])("finds the player in %s", (title, player) => {
    expect(playerInTitle(title)).toBe(player);
  });

  it("finds nobody in a title without a name", () => {
    expect(playerInTitle("2024 Topps Chrome Refractor #12")).toBe("");
    expect(playerInTitle("")).toBe("");
  });

  it("keeps the sport on one card when it is cleared, multi-sport, or there is no real name", () => {
    expect(playerToUpdate("Basketball", " VJ Edgecombe ")).toBe("VJ Edgecombe");
    expect(playerToUpdate("", "VJ Edgecombe")).toBeNull();
    expect(playerToUpdate("Multi-sport", "VJ Edgecombe")).toBeNull();
    expect(playerToUpdate("Basketball", "VJ")).toBeNull();
  });
});
