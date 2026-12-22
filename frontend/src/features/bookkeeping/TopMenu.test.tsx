import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { menuOf, MENUS } from "./navigation";
import { TopMenu } from "./TopMenu";

describe("TopMenu", () => {
  afterEach(cleanup);

  it("drops down a menu and opens the picked screen", () => {
    const go = vi.fn();
    render(<TopMenu organisation="TEST LLC" current="home" go={go} onSignOut={vi.fn()} />);

    fireEvent.click(screen.getByRole("button", { name: /accounting/i }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Chart of accounts" }));

    expect(go).toHaveBeenCalledWith("coa", undefined);
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("passes the report a Reporting item asks for", () => {
    const go = vi.fn();
    render(<TopMenu organisation="TEST LLC" current="home" go={go} onSignOut={vi.fn()} />);

    fireEvent.click(screen.getByRole("button", { name: /reporting/i }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Balance Sheet" }));

    expect(go).toHaveBeenCalledWith("reports", "balance-sheet");
  });

  it("closes on Escape", () => {
    render(<TopMenu organisation="TEST LLC" current="home" go={vi.fn()} onSignOut={vi.fn()} />);

    fireEvent.click(screen.getByRole("button", { name: /reporting/i }));
    fireEvent.keyDown(document, { key: "Escape" });

    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("says sign-in is off instead of Sign out while sign-in is off", () => {
    render(<TopMenu organisation="TEST LLC" current="home" go={vi.fn()} />);

    fireEvent.click(screen.getByRole("button", { name: /TEST LLC/ }));

    expect(screen.queryByRole("menuitem", { name: "Sign out" })).toBeNull();
    fireEvent.click(screen.getByRole("menuitem", { name: "Sign-in is off while we test" }));
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("opens set-up and signs out from the business-name menu", () => {
    const go = vi.fn();
    const onSignOut = vi.fn();
    render(<TopMenu organisation="TEST LLC" current="home" go={go} onSignOut={onSignOut} />);

    fireEvent.click(screen.getByRole("button", { name: /test llc/i }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Imports and exports" }));
    expect(go).toHaveBeenCalledWith("imports", undefined);

    fireEvent.click(screen.getByRole("button", { name: /test llc/i }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Sign out" }));
    expect(onSignOut).toHaveBeenCalled();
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
