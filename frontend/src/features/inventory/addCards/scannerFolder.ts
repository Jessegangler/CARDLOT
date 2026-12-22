/**
 * Picks up scans as a card scanner makes them. A web page cannot run a scanner itself, but scanner software saves each
 * scan as a picture in a folder: the person picks that folder once and new pictures in it come in by themselves.
 * Only Chrome and Edge on a computer let a page read a folder; elsewhere the button is not shown.
 */

import { useEffect, useRef, useState } from "react";

const CHECK_EVERY_MS = 1000;
const PICTURE_NAME = /\.(jpe?g|png|webp)$/i;

type PickFolder = (options: { id: string; mode: "read" }) => Promise<FileSystemDirectoryHandle>;

function folderPicker(): PickFolder | null {
  // Not in TypeScript's browser types yet.
  const pick = (window as unknown as { showDirectoryPicker?: PickFolder }).showDirectoryPicker;
  return pick ? pick.bind(window) : null;
}

/** Tells new, finished pictures from ones already seen and ones the scanner is still writing. */
export class FolderWatch {
  private readonly seen = new Map<string, string>();
  private readonly unfinished = new Map<string, string>();

  /** `already` is what was in the folder before: old scans don't come in. */
  constructor(already: File[]) {
    for (const file of already) this.seen.set(file.name, version(file));
  }

  /** The pictures that are new and have stopped growing since the last look, oldest first. */
  newPictures(files: File[]): File[] {
    const ready = files.filter((file) => {
      const now = version(file);
      if (file.size === 0 || this.seen.get(file.name) === now) return false;
      if (this.unfinished.get(file.name) !== now) {
        this.unfinished.set(file.name, now);
        return false;
      }
      this.unfinished.delete(file.name);
      this.seen.set(file.name, now);
      return true;
    });
    return ready.sort(
      (a, b) => a.lastModified - b.lastModified || a.name.localeCompare(b.name, undefined, { numeric: true }),
    );
  }
}

/** Scanners may use the same name again, so the name alone doesn't say which scan it is. */
function version(file: File): string {
  return `${file.lastModified}-${file.size}`;
}

async function picturesIn(folder: FileSystemDirectoryHandle): Promise<File[]> {
  const pictures: File[] = [];
  // `values()` is missing from TypeScript's browser types without its async-iterable library.
  const entries = (folder as unknown as { values(): AsyncIterable<FileSystemHandle> }).values();
  for await (const entry of entries) {
    if (entry.kind !== "file" || !PICTURE_NAME.test(entry.name)) continue;
    try {
      pictures.push(await (entry as FileSystemFileHandle).getFile());
    } catch {
      // The scanner renamed or removed it a moment ago. The next look finds it if it is still there.
    }
  }
  return pictures;
}

/** A copy that stays readable if the scanner's software moves the file. */
async function copyOf(file: File): Promise<File> {
  return new File([await file.arrayBuffer()], file.name, { type: file.type });
}

export interface ScannerFolder {
  available: boolean;
  connected: boolean;
  /** The folder being watched. */
  name: string;
  error: string;
  connect: () => Promise<void>;
  stop: () => void;
}

/** Watches the folder while the form is open. `onPictures` gets each new batch of pictures. */
export function useScannerFolder(onPictures: (files: File[]) => void): ScannerFolder {
  const [watched, setWatched] = useState<{ folder: FileSystemDirectoryHandle; watch: FolderWatch } | null>(null);
  const [error, setError] = useState("");
  const latest = useRef(onPictures);
  useEffect(() => {
    latest.current = onPictures;
  });

  useEffect(() => {
    if (!watched) return;
    let timer = 0;
    let stopped = false;
    const look = async () => {
      try {
        const found = watched.watch.newPictures(await picturesIn(watched.folder));
        const copies = await Promise.all(found.map(copyOf));
        if (!stopped && copies.length) latest.current(copies);
        if (!stopped) timer = window.setTimeout(look, CHECK_EVERY_MS);
      } catch {
        if (stopped) return;
        setError("Can't read the scanner's folder any more. Connect it again.");
        setWatched(null);
      }
    };
    void look();
    return () => {
      stopped = true;
      window.clearTimeout(timer);
    };
  }, [watched]);

  const connect = async () => {
    const pick = folderPicker();
    if (!pick) return;
    setError("");
    try {
      // The browser remembers the last folder picked under this id and opens there next time.
      const folder = await pick({ id: "cardlot-scanner", mode: "read" });
      setWatched({ folder, watch: new FolderWatch(await picturesIn(folder)) });
    } catch (problem) {
      const closedThePicker = problem instanceof DOMException && problem.name === "AbortError";
      if (!closedThePicker) setError("That folder can't be read. Pick another one.");
    }
  };

  return {
    available: folderPicker() !== null,
    connected: watched !== null,
    name: watched?.folder.name ?? "",
    error,
    connect,
    stop: () => setWatched(null),
  };
}
