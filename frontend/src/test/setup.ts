import "@testing-library/jest-dom/vitest";
import { beforeEach } from "vitest";
import { boardId, setOwners, setSignedInId, type Owner } from "../lib/owners";
import { setTeam } from "../lib/team";

// The app keeps its open page in the address (app/pageAddress.ts): every test starts without one.
beforeEach(() => window.history.replaceState(null, "", "/"));

/** Our own three owners, as the server lists them after the update. A test of another business sets its own. */
export const OUR_OWNERS: Owner[] = [
  ["jesse", "Jesse", "3100 Capital Account - Jesse Gangler", "3200 Member Draws - Member 1"],
  ["lucas", "Lucas", "3110 Capital Account - Lucas Shook", "3210 Member Draws - Member 2"],
  ["jaren", "Jaren", "3120 Capital Account - Jaren Sposato", "3220 Member Draws - Member 3"],
].map(([key, name, capital_account, draws_account], at) => ({
  id: at + 1,
  key,
  name,
  user_id: at + 1,
  username: key,
  now: true,
  capital_account,
  draws_account,
}));

beforeEach(() => {
  setOwners(OUR_OWNERS);
  setSignedInId(undefined);
  setTeam({
    members: OUR_OWNERS.map((owner) => ({ id: boardId(owner), name: owner.name, color: "#475569", active: true })),
  });
});
