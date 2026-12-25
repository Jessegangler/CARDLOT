import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ClearInventoryButton } from "./ClearInventoryButton";
import { DevelopmentTab } from "./DevelopmentTab";

let contents = { cards: 0, sold_in_app: 0 };
let posted: { path: string; body: unknown }[] = [];

beforeEach(() => {
  posted = [];
  vi.stubGlobal("fetch", async (path: string, init?: RequestInit) => {
    if (init?.method === "POST") {
      posted.push({ path, body: init.body });
      return new Response(JSON.stringify({ backup: "TEST.zip", files_left: 0 }));
    }
    if (path.endsWith("/contents")) return new Response(JSON.stringify(contents));
    return new Response("[]");
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Settings › Development (#258)", () => {
  it("says what the button does without opening it", () => {
    render(<DevelopmentTab say={vi.fn()} />);
    expect(screen.getByText(/Removes every card so you can test an import again/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Test: empty inventory" })).toBeInTheDocument();
  });
});

describe("the test button that empties the inventory", () => {
  it("asks first, says what goes and what stays, and does nothing on Cancel", async () => {
    contents = { cards: 7, sold_in_app: 2 };
    const onCleared = vi.fn();
    render(<ClearInventoryButton onCleared={onCleared} />);
    const ask = () => fireEvent.click(screen.getByRole("button", { name: "Test: empty inventory" }));
    ask();
    expect(await screen.findByText("5 cards")).toBeInTheDocument();
    expect(screen.getByText(/2 cards sold in the app will stay/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(posted).toEqual([]);

    ask();
    await screen.findByText("5 cards");
    fireEvent.click(screen.getByRole("button", { name: "Yes, empty it" }));
    await waitFor(() => expect(onCleared).toHaveBeenCalledWith(expect.stringContaining("5 cards removed")));
    expect(posted.map(({ path }) => path)).toEqual(["/api/beta-testing/clear"]);
    expect(screen.queryByText("Are you sure?")).not.toBeInTheDocument();
  });
});
