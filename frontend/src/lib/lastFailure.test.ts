import { expect, it } from "vitest";
import { lastFailure, noteFailure } from "./lastFailure";

it("keeps which request failed, without anything that names a card, a person or a file (#452)", () => {
  noteFailure("GET", "/api/inventory/cards/by-serial/TEST-0012?search=test+buyer", 404);
  expect(lastFailure()).toBe("GET /api/inventory/… answered 404");
  noteFailure("PUT", "/api/team/test-name/color", 0);
  expect(lastFailure()).toBe("PUT /api/team/… answered 0");
  noteFailure("GET", "/api/search?q=test+buyer", 500);
  expect(lastFailure()).toBe("GET /api/search answered 500");
});
