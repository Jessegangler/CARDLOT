import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, getJson, postJson, wentWrong } from "./apiClient";
import { startLookingAround } from "./lookingAround";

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

describe("looking around in the made-up business (#441)", () => {
  const reload = vi.fn();
  beforeEach(() => {
    sessionStorage.clear();
    vi.stubGlobal("location", { reload });
  });
  afterEach(() => sessionStorage.clear());

  it("says so with every request, also one that saves", async () => {
    const fetched = vi.fn((_path: string, _init: RequestInit) => Promise.resolve(new Response("{}")));
    vi.stubGlobal("fetch", fetched);
    const asked = () => fetched.mock.lastCall?.[1].headers;
    await getJson("/api/test");
    expect(asked()).not.toHaveProperty("X-Cardlot-Look-Around");
    startLookingAround();
    await getJson("/api/test");
    expect(asked()).toHaveProperty("X-Cardlot-Look-Around");
    await postJson("/api/test", {});
    expect(asked()).toHaveProperty("X-Cardlot-Look-Around");
  });

  it("goes back to the real one when it is over", async () => {
    startLookingAround();
    reload.mockClear();
    answers(new Response('{"detail": "Looking around is over."}', { status: 410 }));
    await expect(getJson("/api/test")).rejects.toThrow("Looking around is over.");
    expect(sessionStorage).toHaveLength(0);
    expect(reload).toHaveBeenCalled();
  });
});
