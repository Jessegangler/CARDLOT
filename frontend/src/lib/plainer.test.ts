import { describe, expect, it } from "vitest";
import { plainer } from "./apiClient";

describe("server messages in plain words (#199)", () => {
  it("says the chart of accounts isn't set up, in place of a missing account number", () => {
    expect(plainer("Account 1290 is missing from the chart of accounts.")).toBe(
      "Your chart of accounts isn't set up yet. Set it up under Bookkeeping › Accounting › Chart of accounts.",
    );
    expect(plainer("Account 5000 Cost of Goods Sold is missing from the chart of accounts.")).toContain("isn't set up");
    expect(plainer("The current password is wrong.")).toBe("The current password is wrong.");
  });
});
