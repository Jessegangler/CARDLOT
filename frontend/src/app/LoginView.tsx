// Ported from the clickable mockup ("CARDLOT app: rough UI mockup").
// Sign-in screen (one login per partner).
// Signing in comes from the view model (v); a forgotten password is handled here (#438).

import { useEffect, useState } from "react";
import { AuthenticatorSetup } from "../features/settings/AuthenticatorSetup";
import { CodeInput } from "../features/settings/ProofInputs";
import { getJson } from "../lib/apiClient";
import { AcceptInvitation } from "./AcceptInvitation";
import { ForgotPassword } from "./ForgotPassword";
import { NewEmail } from "./NewEmail";
import { NewPassword } from "./NewPassword";
import { PickBusiness } from "./PickBusiness";
import { forgetLink, invitationToken, newEmailToken, passwordLinkToken } from "./passwordLink";
import type { ViewProps } from "./types";

const STEP_TITLE: Record<string, string> = {
  code: "One more step",
  setUp: "Set up the second step",
  pick: "Pick a business",
};

export function LoginView({ v }: ViewProps) {
  const [token, setToken] = useState(passwordLinkToken);
  const [invited, setInvited] = useState(invitationToken);
  const [newEmail, setNewEmail] = useState(newEmailToken);
  const [news, setNews] = useState("");
  const byEmail = useSignInByEmail();
  const backToSignIn = (whatHappened = "") => {
    forgetLink();
    setToken(null);
    setInvited(null);
    setNewEmail(null);
    setNews(whatHappened);
  };

  return (
    <>
      <main
        className="fits-phone"
        style={{
          flex: "1",
          minHeight: "100vh",
          boxSizing: "border-box",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          padding: "110px 16px 48px",
          position: "relative",
          overflow: "hidden",
          background:
            "linear-gradient(180deg, #06204f 0%, #0f55b8 26%, #2a8ce0 40%, #0b2f66 52%, #081a3a 60%, #145c2c 61%, #2f9e4c 100%)",
        }}
      >
        <div
          aria-hidden="true"
          style={{
            position: "absolute",
            inset: "0",
            pointerEvents: "none",
            background:
              "radial-gradient(circle at 8% 24%, rgba(220,245,255,.95) 0, rgba(140,215,255,.55) 4%, transparent 14%), radial-gradient(circle at 92% 24%, rgba(220,245,255,.95) 0, rgba(140,215,255,.55) 4%, transparent 14%), radial-gradient(circle at 20% 15%, rgba(200,240,255,.8) 0, transparent 7%), radial-gradient(circle at 80% 15%, rgba(200,240,255,.8) 0, transparent 7%), radial-gradient(ellipse at 50% 42%, rgba(150,220,255,.55) 0, transparent 45%)",
          }}
        ></div>
        <div
          aria-hidden="true"
          style={{
            position: "absolute",
            left: "0",
            right: "0",
            top: "50%",
            height: "11%",
            pointerEvents: "none",
            backgroundImage:
              "radial-gradient(rgba(255,255,255,.35) 1px, transparent 2px), radial-gradient(rgba(215,38,61,.35) 1px, transparent 2px)",
            backgroundSize: "9px 7px, 13px 9px",
            filter: "blur(1px)",
            opacity: ".7",
          }}
        ></div>
        <div
          aria-hidden="true"
          style={{
            position: "absolute",
            left: "-20%",
            right: "-20%",
            bottom: "0",
            height: "40%",
            pointerEvents: "none",
            transform: "perspective(500px) rotateX(55deg)",
            transformOrigin: "bottom",
            backgroundImage:
              "repeating-linear-gradient(90deg, transparent 0 9.6%, rgba(255,255,255,.55) 9.6% 10%), repeating-linear-gradient(90deg, rgba(0,0,0,.06) 0 5%, transparent 5% 10%)",
            filter: "blur(1.5px)",
          }}
        ></div>
        <div
          className="card"
          style={{
            position: "relative",
            zIndex: "1",
            width: "100%",
            maxWidth: "420px",
            padding: "32px",
            borderTop: "8px solid var(--main)",
            display: "flex",
            flexDirection: "column",
            gap: "14px",
            boxShadow: "0 20px 50px rgba(0,0,0,.35)",
          }}
        >
          <div style={{ display: "flex", justifyContent: "center", margin: "-110px 0 -6px" }}>
            <span
              className="cllogo"
              role="img"
              aria-label="CardLot"
              style={{ display: "block", width: "350px", height: "182px" }}
            ></span>
          </div>
          <div style={{ textAlign: "center", font: "700 12px Inter", letterSpacing: ".2em", color: "var(--accent)" }}>
            SPORTS CARDS · HQ
          </div>
          <div style={{ textAlign: "center", fontSize: "14px", color: "var(--muted)" }}>
            {token
              ? "Pick a new password"
              : invited
                ? "You are invited to CARDLOT"
                : newEmail
                  ? "Your new email address"
                  : (STEP_TITLE[v.loginStep] ?? "Sign in with your own account")}
          </div>
          {token ? (
            <NewPassword
              token={token}
              done={() => backToSignIn("Your password is changed. Sign in with the new one.")}
              cancel={() => backToSignIn()}
            />
          ) : invited ? (
            <AcceptInvitation
              token={invited}
              done={(username) => backToSignIn(`Your login is ready. Sign in as ${username}.`)}
              cancel={() => backToSignIn()}
            />
          ) : newEmail ? (
            <NewEmail
              token={newEmail}
              done={(email) => backToSignIn(`Your address is changed. Sign in as ${email}.`)}
              cancel={() => backToSignIn()}
            />
          ) : v.loginStep === "setUp" ? (
            <>
              <div style={{ fontSize: "14px" }}>
                Your login can see the bank or manage CARDLOT, so a password alone isn&apos;t enough.
              </div>
              <AuthenticatorSetup typedPassword={v.loginPassword} done={v.secondStepReady} />
              <button className="btn2" type="button" onClick={v.goLogin}>
                Log out
              </button>
            </>
          ) : v.loginStep === "pick" ? (
            <PickBusiness opened={v.businessPicked} logOut={v.goLogin} />
          ) : v.loginStep === "code" ? (
            <form onSubmit={v.submitSignIn} style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
              <CodeInput
                label="Code from your authenticator app, or a recovery code"
                value={v.loginCode ?? ""}
                change={v.setLoginCode}
              />
              {v.loginError ? (
                <div role="alert" style={{ color: "#d7263d", fontSize: "14px" }}>
                  {v.loginError}
                </div>
              ) : null}
              <button className="btn" type="submit" disabled={v.loginBusy || !v.loginCode}>
                {v.loginBusy ? "Signing in…" : "Sign in"}
              </button>
              <button className="btn2" type="button" onClick={v.backToPassword}>
                Back
              </button>
            </form>
          ) : (
            <>
              {news ? (
                <div role="status" style={{ textAlign: "center", fontSize: "14px" }}>
                  {news}
                </div>
              ) : null}
              <form onSubmit={v.submitSignIn} style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
                <label>
                  <span className="lbl">{byEmail ? "Email address" : "Username"}</span>
                  <input
                    className="in"
                    placeholder={byEmail ? "you@example.com" : "jesse"}
                    type={byEmail ? "email" : "text"}
                    autoComplete="username"
                    value={v.loginName ?? ""}
                    onChange={v.setLoginName}
                  />
                </label>
                <label>
                  <span className="lbl">Password</span>
                  <input
                    className="in"
                    type="password"
                    placeholder="••••••••"
                    autoComplete="current-password"
                    value={v.loginPassword ?? ""}
                    onChange={v.setLoginPassword}
                  />
                </label>
                {v.loginError ? (
                  <div role="alert" style={{ color: "#d7263d", fontSize: "14px" }}>
                    {v.loginError}
                  </div>
                ) : null}
                <button className="btn" type="submit" disabled={v.loginBusy}>
                  {v.loginBusy ? "Signing in…" : "Sign in"}
                </button>
              </form>
              <ForgotPassword />
            </>
          )}
          <div
            style={{
              fontSize: "12px",
              color: "var(--muted)",
              textAlign: "center",
              borderTop: "1px solid var(--track)",
              paddingTop: "12px",
            }}
          >
            One account per person. Every change in the app is logged under the account that made it.
          </div>
        </div>
      </main>
    </>
  );
}

/** On a server with several businesses someone has one login for all of them, with their email address (#443). */
function useSignInByEmail(): boolean {
  const [byEmail, setByEmail] = useState(false);
  useEffect(() => {
    getJson<{ sign_in_by_email?: boolean }>("/api/health").then(
      (health) => setByEmail(!!health.sign_in_by_email),
      () => undefined, // Without an answer nobody can sign in either.
    );
  }, []);
  return byEmail;
}
