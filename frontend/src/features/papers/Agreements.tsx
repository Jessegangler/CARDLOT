// Settings › My business: which papers were agreed to, by whom and when (#448).

import { useEffect, useState } from "react";
import { loadAgreements, longDay, PAPER_LINKS, paperAddress, type Agreement } from "./papersApi";

export function Agreements() {
  const [agreements, setAgreements] = useState<Agreement[]>([]);
  useEffect(() => {
    loadAgreements().then(setAgreements, () => undefined);
  }, []);
  if (!agreements.length) return null;
  return (
    <section className="card set-card">
      <div>
        <b>What you agreed to</b>
        <ul>
          {agreements.map((each) => (
            <li key={`${each.paper} ${each.version}`}>
              <a href={paperAddress(each.paper, each.version)} target="_blank" rel="noreferrer">
                {PAPER_LINKS[each.paper] ?? each.paper}
              </a>
              , the version of {longDay(each.version)}. {each.username} agreed on {longDay(each.agreed_at.slice(0, 10))}
              .
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
