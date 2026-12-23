/** Backups of the books (backend routes/backups.py). Only the approver may call these; the server checks. */

import { deleteJson, downloadFile, getJson, postJson, putJson } from "../../lib/apiClient";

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
  /** "settings" when picked on this page, "windows" when set with CARDLOT_BACKUP_DIR, null with none. */
  second_folder_from: "settings" | "windows" | null;
  /** When the newest backup last reached the second folder. */
  second_copy_last_worked: string | null;
  /** False in the practice copy, which never copies its backups anywhere else. */
  can_choose_folder: boolean;
  /** OneDrive, Google Drive and plugged-in drives found on the computer CARDLOT runs on. */
  places: Place[];
  backups: Backup[];
  /** The backup ZIPs, with everything in them (#256). */
  zips?: { name: string; size_bytes: number; in_second_folder: boolean }[];
}

export interface Place {
  name: string;
  kind: "onedrive" | "google_drive" | "drive";
  path: string;
}

export const loadBackups = () => getJson<BackupList>(BACKUPS);

/** `problems` says in plain words what went wrong. The list may still have a new backup in it. */
export const backUpNow = () => postJson<BackupList & { problems: string[] }>(BACKUPS, {});

/** One ZIP with everything in it: the database, receipts and photos (#256). */
export const downloadZip = (name: string) => downloadFile(`${BACKUPS}/zips/${encodeURIComponent(name)}/download`, name);

/** The database of one daily backup, without the files. */
export const downloadBackup = (name: string) => downloadFile(`${BACKUPS}/${encodeURIComponent(name)}/download`, name);

/** Pick where the second copy goes (#256). The newest backup is copied there at once; `problems` says what failed. */
export const chooseSecondFolder = (folder: string) =>
  putJson<BackupList & { problems: string[] }>(`${BACKUPS}/second-folder`, { folder });

export const forgetSecondFolder = () => deleteJson<BackupList>(`${BACKUPS}/second-folder`);
