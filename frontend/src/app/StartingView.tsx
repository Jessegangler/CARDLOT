/** Shown while the app waits for the server to say whether to show the sign-in screen. */
export function StartingView() {
  return (
    <main role="status" style={{ margin: "auto", color: "var(--muted)" }}>
      Starting CARDLOT…
    </main>
  );
}
