import { expect, it } from "vitest";
import { CONDITIONS, conditionsFor } from "./saboSellerLogic";

it("asks for a game card's condition in eBay's words for games, with the same answers", () => {
  expect(conditionsFor("game").map(({ value }) => value)).toEqual(CONDITIONS.map(({ value }) => value));
  expect(conditionsFor("game")[1].label).toBe("Lightly played");
  expect(conditionsFor()).toBe(CONDITIONS);
});
