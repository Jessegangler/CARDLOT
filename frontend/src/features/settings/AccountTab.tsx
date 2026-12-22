// Settings › Account and password. Mock-up until #146 saves it.

export function AccountTab({ me, say }: { me: string; say: (text: string) => void }) {
  return (
    // BACKEND (account): PATCH /api/users/me {display_name, email}; POST /api/auth/change-password (Jesse's side).
    <section className="card set-card">
      <div className="set-fields">
        <label>
          <span className="lbl">Name shown in the app</span>
          <input className="in" defaultValue={me} />
        </label>
        <label>
          <span className="lbl">Email for summaries</span>
          <input className="in" type="email" placeholder="you@example.com" />
        </label>
      </div>
      <div className="set-row">
        <div>
          <b>Password</b>
          <div className="set-about">Sign-in is switched off while we test. Passwords come back with it.</div>
        </div>
        <button className="btn2" disabled>
          Change password
        </button>
      </div>
      <div className="set-row">
        <div>
          <b>Theme</b>
          <div className="set-about">Pick it from the gear menu: Light, Lights out, Dim or Night game.</div>
        </div>
      </div>
      <div>
        <button className="btn" onClick={() => say("Account saved (mock-up).")}>
          Save
        </button>
      </div>
    </section>
  );
}
