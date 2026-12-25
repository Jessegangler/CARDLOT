import { expect, it } from "vitest";
import { pickedSerials } from "./pickedSerials";

it("reads every card of a lot, and how many of a group", () => {
  expect(pickedSerials(" CL-000412 ")).toEqual([{ serial: "CL-000412" }]);
  expect(pickedSerials("CL-000412, CL-000413 x3 CL-000414 × 12")).toEqual([
    { serial: "CL-000412" },
    { serial: "CL-000413", count: 3 },
    { serial: "CL-000414", count: 12 },
  ]);
});
