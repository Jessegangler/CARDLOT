/**
 * Who owns the business (#429): backend/cardlot/services/owners.py. Set at sign-in, before any page opens, and again
 * when Settings changes it. The screens take every list of owners from here, and the words that go with them.
 */

export interface Owner {
  id: number;
  /** What purchases, drives and partner money are saved with. It never changes. */
  key: string;
  name: string;
  /** Their login, when they have one. */
  user_id: number | null;
  username: string;
  /** False for who left, or comes later. */
  now: boolean;
  /** Their own accounts as the chart has them, such as "3100 Capital Account - Ann". */
  capital_account: string;
  draws_account: string;
}

/** Someone who works for the business and doesn't own it (#434): backend/cardlot/routes/workers.py. */
export interface WorkerName {
  /** What drives and expenses are saved with, such as "worker:4". */
  key: string;
  name: string;
  user_id: number | null;
  /** False for who left. */
  now: boolean;
}

const COLORS = ["#d7263d", "#1f4fd1", "#1f9d55", "#a85a00", "#7b3fb5", "#0b7a87"];

let owners: readonly Owner[] = [];
let workers: readonly WorkerName[] = [];
let signedInId: number | undefined;

export function setOwners(list: readonly Owner[]): void {
  owners = list;
}

export function setWorkers(list: readonly WorkerName[]): void {
  workers = list;
}

export function setSignedInId(id: number | undefined): void {
  signedInId = id;
}

/** Who can be picked today. */
export const currentOwners = (): Owner[] => owners.filter((owner) => owner.now);

/** Also who left: an old entry can still be theirs. */
export const allOwners = (): readonly Owner[] => owners;

export const capital = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);

/** The workers who can be picked today. None while the business doesn't use them. */
export const currentWorkers = (): WorkerName[] => workers.filter((worker) => worker.now);

export const isWorker = (key: string): boolean => key.startsWith("worker:");

/** The name behind a key, of a worker too. */
export const ownerName = (key: string): string =>
  [...owners, ...workers].find((each) => each.key === key)?.name ?? capital(key);

/** Who drove or paid, for a form to start with: a worker on their own login, and otherwise as `firstPick`. */
export const firstPerson = (me: string = ""): string =>
  currentWorkers().find((worker) => worker.user_id !== null && worker.user_id === signedInId)?.key ?? firstPick(me);

/** The owner a form starts with: the one who is signed in, or else the first. "" while there is none. `me` is who was
 * picked on Home, which counts first: with sign-in off that says who is at the computer. */
export function firstPick(me: string = ""): string {
  const now = currentOwners();
  const picked = now.find((owner) => boardId(owner) === me);
  const signedIn = now.find((owner) => owner.user_id !== null && owner.user_id === signedInId);
  return (picked ?? signedIn ?? now[0])?.key ?? "";
}

/** The name an owner's to-dos and notes are kept under: their login's, as app/session.ts makes it. */
export const boardId = (owner: Owner): string => capital(owner.username || owner.key);

/** Whose to-dos and notes Home shows. */
export const boardIds = (): string[] => currentOwners().map(boardId);

/** The color of a person by their board's name: always the same one. Undefined for who is no owner. */
export function ownerColor(board: string): string | undefined {
  const at = owners.findIndex((owner) => boardId(owner) === board);
  return at < 0 ? undefined : COLORS[at % COLORS.length];
}

/** "partner" where there are more owners. A business with one owner never reads it. */
export const ownerWord = (): "owner" | "partner" => (currentOwners().length > 1 ? "partner" : "owner");

/** The same with a capital letter: "Partner money". */
export const OwnerWord = (): string => capital(ownerWord());
