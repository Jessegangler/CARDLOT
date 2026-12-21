import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { menuOf, MENUS } from "./navigation";
import { TopMenu } from "./TopMenu";

describe("TopMenu", () => {
  afterEach(cleanup);

  it("drops down a menu and opens the picked screen", () => {
    const go = vi.fn();
    render(<TopMenu current="home" go={go} />);

    fireEvent.click(screen.getByRole("button", { name: /accounting/i }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Chart of accounts" }));

    expect(go).toHaveBeenCalledWith("coa", undefined);
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("passes the report a Reporting item asks for", () => {
    const go = vi.fn();
    render(<TopMenu current="home" go={go} />);

    fireEvent.click(screen.getByRole("button", { name: /reporting/i }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Balance Sheet" }));

    expect(go).toHaveBeenCalledWith("reports", "balance-sheet");
  });

  it("closes on Escape", () => {
    render(<TopMenu current="home" go={vi.fn()} />);

    fireEvent.click(screen.getByRole("button", { name: /reporting/i }));
    fireEvent.keyDown(document, { key: "Escape" });

    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("puts every screen under exactly one menu", () => {
    const screensPerMenu = MENUS.map(
      (menu) => new Set([menu.home, ...(menu.sections ?? []).flat().map((item) => item.tab)].filter(Boolean)),
    );
    const allScreens = screensPerMenu.flatMap((screens) => [...screens]);
    expect(new Set(allScreens).size).toBe(allScreens.length);
    expect(menuOf("coa")?.label).toBe("Accounting");
  });
});
