import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { AccountMenu } from "../../app/AccountMenu";
import { NEWS } from "./news";

afterEach(cleanup);

it("opens from the account menu, and closes with Escape", () => {
  const v = { settingsMenuOpen: true, accountName: "TEST", closeSettingsMenu: vi.fn(), openSettings: vi.fn() };
  render(<AccountMenu v={v} />);
  fireEvent.click(screen.getByRole("menuitem", { name: "What's new" }));
  expect(v.closeSettingsMenu).toHaveBeenCalled();
  expect(screen.getByRole("dialog", { name: "What's new" }).textContent).toContain(NEWS[0].lines[0]);
  fireEvent.keyDown(document, { key: "Escape" });
  expect(screen.queryByRole("dialog")).toBeNull();
});

it("has the newest day first, each once", () => {
  const days = NEWS.map(({ day }) => day);
  expect(days).toEqual([...new Set(days)].sort().reverse());
});
