// Settings › Users and roles. Mock-up until #146 reads the real logins and saves roles.

import { useState } from "react";

const PARTNERS = [
  { name: "Jesse", role: "approver", job: "Business administrator: bookkeeping, legal, editing" },
  { name: "Lucas", role: "partner", job: "Inventory, buying, social media, Whatnot streamer" },
  { name: "Jaren", role: "partner", job: "Shipping and receiving, the eBay store" },
];
const ROLES: Record<string, string> = {
  approver: "Approver: can post, approve, reverse and lock in the books, and change roles",
  partner: "Partner: can enter everything as a draft; the approver posts it",
};

export function UsersTab({ isApprover }: { isApprover: boolean }) {
  const [roles, setRoles] = useState(PARTNERS.map((partner) => partner.role));
  return (
    // BACKEND (users and roles): GET /api/users; PATCH /api/users/:id {role}, approver only (the server checks).
    <section className="card set-card">
      {PARTNERS.map((partner, i) => (
        <div key={partner.name} className="set-row">
          <div className="set-user">
            <span className="set-avatar">{partner.name[0]}</span>
            <div>
              <b>{partner.name}</b>
              <div className="set-about">{partner.job}</div>
            </div>
          </div>
          <select
            className="in set-select"
            value={roles[i]}
            disabled={!isApprover}
            aria-label={`${partner.name}'s role`}
            onChange={(e) => setRoles(roles.map((role, r) => (r === i ? e.target.value : role)))}
          >
            <option value="approver">Approver</option>
            <option value="partner">Partner</option>
          </select>
        </div>
      ))}
      <ul className="set-roles">
        {Object.entries(ROLES).map(([key, text]) => (
          <li key={key}>{text}</li>
        ))}
      </ul>
      {!isApprover ? <div className="set-about">Only the approver can change roles.</div> : null}
    </section>
  );
}
