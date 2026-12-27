import { useEffect, useState } from "react";
import { getJson } from "./apiClient";

/** On a server with several businesses someone has one login for all of them, with their email address (#443). Null
 * until the server has said which it is. */
export function useSignInByEmail(): boolean | null {
  const [byEmail, setByEmail] = useState<boolean | null>(null);
  useEffect(() => {
    getJson<{ sign_in_by_email?: boolean }>("/api/health").then(
      (health) => setByEmail(!!health.sign_in_by_email),
      () => undefined, // Without an answer nobody can sign in either.
    );
  }, []);
  return byEmail;
}
