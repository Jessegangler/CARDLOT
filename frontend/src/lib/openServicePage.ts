// Opens another service's page in a new tab, such as a bank's sign-in page, when its address still has to come from the
// server.

/** `ask` gets the address. It calls what it is given when it is about to ask for the password again. */
export async function openServicePage<Answer extends { url: string }>(
  ask: (beforeAsking: () => void) => Promise<Answer>,
): Promise<Answer> {
  // Opened during the click, before the server answers, so the browser does not block it as a pop-up.
  let page = window.open("", "_blank");
  // The empty page would cover "Type your password again". Pressing "Go on" there lets a new one open.
  const putAway = () => {
    page?.close();
    page = null;
  };
  let asked = false;
  try {
    const answer = await ask(() => {
      putAway();
      asked = true;
    });
    if (asked) page = window.open("", "_blank");
    if (page) {
      page.opener = null;
      page.location.href = answer.url;
    }
    return answer;
  } catch (reason) {
    putAway();
    throw reason;
  }
}
