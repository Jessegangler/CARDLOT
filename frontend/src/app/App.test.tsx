import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { App } from "./App";

// Smoke test: the app boots to the login screen and signing in shows the home screen.
describe("App", () => {
  it("signs in and shows the main navigation", () => {
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: /sign in/i }));
    for (const area of ["Performance", "Inventory", "Bookkeeping", "Operations", "Sabo"]) {
      expect(screen.getAllByRole("button", { name: area }).length).toBeGreaterThan(0);
    }
  });

  it("opens every main area without crashing", () => {
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: /sign in/i }));
    for (const area of ["Performance", "Inventory", "Bookkeeping", "Operations", "Sabo"]) {
      fireEvent.click(screen.getAllByRole("button", { name: area })[0]);
    }
  });
});
