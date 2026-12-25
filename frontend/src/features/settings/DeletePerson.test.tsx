import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { DeletePerson } from "./DeletePerson";

const SOLD_TO = { key: "a", where: "Booked entry", text: "Direct sale to TEST Player", sure: true };
const ON_A_CARD = { key: "b", where: "History", text: "Changed TEST Player rookie", sure: false };

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("deletes only what is ticked, and only after a second press", async () => {
  const sent: [string, unknown][] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string, init: RequestInit) => {
      sent.push([path, JSON.parse(init.body as string)]);
      const left = { places: [ON_A_CARD], rename_by_hand: [] };
      const found = { places: [SOLD_TO, ON_A_CARD], rename_by_hand: ["TEST lot"] };
      return new Response(JSON.stringify(path.endsWith("find") ? found : { changed: 1, left }));
    }),
  );
  render(<DeletePerson />);
  fireEvent.change(screen.getByLabelText("Their full name"), { target: { value: "TEST Player" } });
  fireEvent.click(screen.getByRole("button", { name: "Find it" }));

  expect(await screen.findByRole("checkbox", { name: /Direct sale to/ })).toBeChecked();
  expect(screen.getByRole("checkbox", { name: /rookie/ })).not.toBeChecked();
  expect(screen.getByText(/TEST lot/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Delete in 1 place" }));
  expect(sent).toHaveLength(1);
  fireEvent.click(screen.getByRole("button", { name: "Yes, delete it" }));

  expect(await screen.findByText("Deleted in 1 place. No amount changed.")).toBeInTheDocument();
  expect(sent[1]).toEqual(["/api/person-data/delete", { name: "TEST Player", keys: ["a"] }]);
  expect(screen.getByRole("checkbox", { name: /rookie/ })).not.toBeChecked();
});
