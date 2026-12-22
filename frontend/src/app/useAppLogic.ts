import { useEffect, useReducer, useState } from "react";
import { AppLogic } from "./appLogic.js";
import { GO_EVENT, type AppLink } from "../lib/goTo";
import type { ViewModel } from "./types";

/**
 * Owns the single AppLogic instance for the app and re-renders when its state changes.
 * Returns the view model (all values and handlers) for this render.
 */
export function useAppLogic(): ViewModel {
  const [, rerender] = useReducer((n: number) => n + 1, 0);
  const [logic] = useState(() => new AppLogic(() => rerender()));
  useEffect(() => logic.followBrowser(), [logic]);
  useEffect(() => {
    const follow = (event: Event) => logic.goToLink((event as CustomEvent<AppLink>).detail);
    window.addEventListener(GO_EVENT, follow);
    return () => window.removeEventListener(GO_EVENT, follow);
  }, [logic]);
  return logic.renderVals();
}
