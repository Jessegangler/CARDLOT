import { useEffect, useReducer, useState } from "react";
import { AppLogic } from "./appLogic.js";
import type { ViewModel } from "./types";

/**
 * Owns the single AppLogic instance for the app and re-renders when its state changes.
 * Returns the view model (all values and handlers) for this render.
 */
export function useAppLogic(): ViewModel {
  const [, rerender] = useReducer((n: number) => n + 1, 0);
  const [logic] = useState(() => new AppLogic(() => rerender()));
  useEffect(() => logic.followBrowser(), [logic]);
  return logic.renderVals();
}
