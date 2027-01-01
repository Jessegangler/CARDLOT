import { useEffect, useReducer, useState } from "react";
import { AppLogic } from "./appLogic.js";
import { USES_CHANGED } from "../lib/featureSwitch";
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
  // The message at the bottom goes away after a while, but not once the app itself is gone.
  useEffect(() => () => clearTimeout((logic as unknown as { _toast?: number })._toast), [logic]);
  useEffect(() => {
    // goToLink comes from the home view model, mixed into AppLogic (features/home/viewModel.js).
    const app = logic as unknown as { goToLink: (link: AppLink) => void };
    const follow = (event: Event) => app.goToLink((event as CustomEvent<AppLink>).detail);
    window.addEventListener(GO_EVENT, follow);
    return () => window.removeEventListener(GO_EVENT, follow);
  }, [logic]);
  useEffect(() => {
    const drawAgain = () => logic.setState({});
    window.addEventListener(USES_CHANGED, drawAgain);
    return () => window.removeEventListener(USES_CHANGED, drawAgain);
  }, [logic]);
  useEffect(() => {
    // Back in this tab: someone else may have signed in from another one meanwhile (#438).
    const look = () => {
      if (logic.state.meId) logic.refreshAccess();
    };
    window.addEventListener("focus", look);
    return () => window.removeEventListener("focus", look);
  }, [logic]);
  return logic.renderVals();
}
