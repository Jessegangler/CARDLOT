import { useEffect, useState } from "react";
import { isLookingAround } from "./lookingAround";
import { getJson, onceServerIsUp } from "./apiClient";

/** Whether this is the practice copy; false until the server has said so. The server decides (CARDLOT_PRACTICE_COPY),
 * because the server is what holds the books. */
export function usePracticeCopy(): boolean {
  const [isPracticeCopy, setIsPracticeCopy] = useState(false);

  useEffect(() => {
    onceServerIsUp(() => getJson<{ practice_copy: boolean }>("/api/health")).then(
      (health) => setIsPracticeCopy(health.practice_copy),
      (error) => console.error("Could not ask the server if this is the practice copy.", error),
    );
  }, []);

  // The made-up business is one to the server too, but has a banner of its own (#441).
  return isPracticeCopy && !isLookingAround();
}
