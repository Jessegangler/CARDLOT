/** The "Update CARDLOT" button (backend routes/updates.py and cardlot/updater.py, #257). */

import { deleteJson, getJson, postJson } from "../../lib/apiClient";

const UPDATE = "/api/update";
/** While CARDLOT is closed, the update program answers here itself (STEP_ADDRESS in cardlot/updater.py). */
const STEPS_WHILE_CLOSED = "http://127.0.0.1:8001/";

export interface UpdateProgress {
  state: "starting" | "running" | "done";
  /** What it is doing now, in words. */
  step: string;
  /** Once done: whether CARDLOT is on the newer version. */
  updated: boolean;
  message: string;
}

export const startUpdate = () => postJson<UpdateProgress>(UPDATE, {});
export const loadUpdate = () => getJson<UpdateProgress | null>(UPDATE);
export const putAway = () => deleteJson(UPDATE);

/** From the update program, or null when it doesn't answer (not started yet, or finished). */
export async function stepWhileClosed(): Promise<UpdateProgress | null> {
  try {
    const answer = await fetch(STEPS_WHILE_CLOSED);
    return answer.ok ? ((await answer.json()) as UpdateProgress | null) : null;
  } catch {
    return null;
  }
}
