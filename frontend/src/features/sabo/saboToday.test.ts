import { describe, expect, it } from "vitest";
import { salesToday } from "./saboLogic";

describe("what Sabo's Sales job can do today (#199)", () => {
  it("takes its label from the eBay connection, so it changes by itself", () => {
    const keys = { environment: "", connected: false, ready_to_list: false };
    expect(salesToday(keys, "").text).toContain("waits for the eBay keys (#91)");
    expect(salesToday({ ...keys, environment: "production" }, "").text).toContain("the approver's eBay sign-in");
    expect(salesToday({ ...keys, environment: "production", connected: true }, "")).toEqual({
      works: "yes",
      text: "Checks prices against our own sales, and lists on eBay with a click.",
    });
    expect(salesToday(null, "TEST down").works).toBe("part");
  });
});
