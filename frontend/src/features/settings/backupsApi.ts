/** Backups of the books (backend routes/backups.py). Only the approver may call these; the server checks. */

import { downloadFile, getJson, postJson } from "../../lib/apiClient";

const BACKUPS = "/api/backups";

export interface Backup {
  name: string;
  made_at: string;
  size_bytes: number;
  /** False for copies made before backups were checked. */
  passed_check: boolean;
  in_second_folder: boolean;
}

export interface BackupList {
  /** The folder off this computer, or null when every backup is only here. */
  second_folder: string | null;
  /** False while that folder can't be reached, for example with its drive unplugged. */
  second_folder_found: boolean;
  backups: Backup[];
}

export const loadBackups = () => getJson<BackupList>(BACKUPS);

/** `problems` says in plain words what went wrong. The list may still have a new backup in it. */
export const backUpNow = () => postJson<BackupList & { problems: string[] }>(BACKUPS, {});

export const downloadBackup = (name: string) => downloadFile(`${BACKUPS}/${encodeURIComponent(name)}/download`, name);
