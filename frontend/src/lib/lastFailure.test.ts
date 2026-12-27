import { expect, it } from "vitest";
import { lastFailure, noteFailure } from "./lastFailure";

it("keeps which request failed, without anything that names a card, a buyer or a file (#452)", () => {
  noteFailure("GET", "/api/inventory/cards/by-serial/TEST-0012?search=test+buyer", 404);
  expect(lastFailure()).toBe("GET /api/inventory/cards/by-serial/… answered 404");
  noteFailure("POST", "/api/bookkeeping/entries/12/post", 0);
  expect(lastFailure()).toBe("POST /api/bookkeeping/entries/…/post answered 0");
});
