import "@testing-library/jest-dom/vitest";
import { beforeEach } from "vitest";

// The app keeps its open page in the address (app/pageAddress.ts): every test starts without one.
beforeEach(() => window.history.replaceState(null, "", "/"));
