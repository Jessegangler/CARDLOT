import { describe, expect, it } from "vitest";
import { playerToUpdate } from "./playerSport";

describe("a player's sport", () => {
  it("keeps the sport on one card when it is cleared, multi-sport, or there is no real name", () => {
    expect(playerToUpdate("Basketball", " VJ Edgecombe ")).toBe("VJ Edgecombe");
    expect(playerToUpdate("", "VJ Edgecombe")).toBeNull();
    expect(playerToUpdate("Multi-sport", "VJ Edgecombe")).toBeNull();
    expect(playerToUpdate("Basketball", "VJ")).toBeNull();
  });
});
