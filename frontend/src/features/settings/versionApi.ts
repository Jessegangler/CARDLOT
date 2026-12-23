/** Which version of CARDLOT is running, and whether a newer one is ready (backend api.py, /api/version, #257). */

import { getJson } from "../../lib/apiClient";

export interface Version {
  commit: string;
  /** When it was made, ISO 8601. */
  date: string;
}

export interface VersionNews {
  /** Null when this copy isn't from git, as on a test server. */
  running: Version | null;
  /** Null while GitHub can't be reached: then nothing is said. */
  newest: Version | null;
  newer: boolean;
  /** Titles of what was merged since, newest first. */
  changes: string[];
}

export const loadVersion = () => getJson<VersionNews>("/api/version");
