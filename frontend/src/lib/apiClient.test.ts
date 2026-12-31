import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, getJson, postJson, wentWrong } from "./apiClient";

afterEach(() => vi.unstubAllGlobals());

const answers = (response: Response) => vi.stubGlobal("fetch", () => Promise.resolve(response));

describe("what an error says about their data (#452)", () => {
  it("never tells someone to send it again when the server may have saved it", async () => {
    answers(new Response('{"id": 1, "ser', { status: 200 }));
    await expect(postJson("/api/test", {})).rejects.toThrow("look whether it is there before you try again");
    expect(wentWrong(new TypeError("TEST"))).toContain("look whether it is there before you try again");
    expect(wentWrong(new ApiError("Give the card a title.", 400))).toBe("Give the card a title.");
  });

  it("doesn't say that nothing was changed when only the list after it can't be loaded", async () => {
    answers(new Response("", { status: 500 }));
    await expect(getJson("/api/test")).rejects.toThrow("What you saved before is still there.");
  });
});
