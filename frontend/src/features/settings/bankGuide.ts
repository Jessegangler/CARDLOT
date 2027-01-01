// The steps to connect a bank, for someone who has never done it (#440). From the guide of #460 and Plaid's own pages:
// https://plaid.com/docs/quickstart/ and https://support.plaid.com/hc/en-us/articles/39994173227159

import { BankArriving } from "./BankArriving";
import { BankSignInStep } from "./BankSignInStep";
import type { Guide } from "./ConnectionGuide";
import { savePlaidClientId, savePlaidSecret } from "./connectionsApi";

const KEYS_PAGE = { label: "Open Plaid's “Keys”", url: "https://dashboard.plaid.com/developers/keys" };

/** CARDLOT's own keys, once. Only for whoever runs this CARDLOT. */
export const BANK_KEYS_GUIDE: Guide = {
  id: "bank_keys",
  service: "bank",
  name: "your bank",
  title: "CARDLOT's own keys for banks",
  doneTitle: "Plaid knows CARDLOT now",
  can: "CARDLOT reads banks through Plaid, a company that many money apps use. Here you sign CARDLOT up with Plaid, once. After that you sign in to your bank.",
  need: ["Your business's name and address.", "An email address and a phone."],
  time: "It takes about 10 minutes. Plaid looks at your form before it lets you use real banks.",
  done: () => "The keys work. One thing is left: signing in to your own bank.",
  next: { label: "Go on: sign in to your bank", guide: () => BANK_GUIDE },
  steps: [
    {
      title: "Sign up with Plaid",
      text: "Fill in the form and confirm your email address. Do you have an account already? Then sign in there and go on.",
      open: { label: "Open Plaid's sign-up", url: "https://dashboard.plaid.com/signup" },
      picture: { page: "Create your account", rows: ["Email", "Company name"], button: "Create account" },
      stuck: ["No email from Plaid? Look in the folder for spam."],
    },
    {
      title: "Ask for real banks",
      text: "Plaid starts with pretend banks. Ask for the free “Trial” plan, which gives 10 connections to real ones. Each sign-in at a bank counts as one, and taking one away doesn't give it back.",
      open: { label: "Open Plaid's dashboard", url: "https://dashboard.plaid.com" },
      picture: { page: "Plaid Dashboard", rows: ["Sandbox", "Production"], button: "Trial" },
      stuck: ["Read what Plaid asks you to agree to. Not sure your use is allowed? Ask Plaid before you go on."],
    },
    {
      title: "Wait for Plaid's email",
      text: "Plaid looks at your form and sends an email. Until then there is nothing to do: close this, and it opens here again. Did the email come? Then go on.",
      waitingFor: "Plaid",
      stuck: ["No email after a few days? Sign in on Plaid's page: it shows there how far it is."],
    },
    {
      title: "Bring the “client_id” here",
      text: "It's at the top of the page with the keys. Paste it here.",
      open: KEYS_PAGE,
      picture: { page: "Keys", rows: ["Production secret", "Sandbox secret"], button: "client_id" },
      box: {
        label: "client_id",
        example: "24 letters and digits",
        button: "Save",
        works: "That looks like a client_id.",
        send: savePlaidClientId,
      },
      stuck: ["No keys on the page? Only an admin of the Plaid account sees them."],
    },
    {
      title: "Bring the “Production” secret here",
      text: "It's on the same page. Paste it here, and CARDLOT tries both at Plaid. That connects nothing yet, and costs nothing.",
      open: KEYS_PAGE,
      picture: { page: "Keys", rows: ["client_id", "Sandbox secret"], button: "Production secret" },
      box: {
        label: "Production secret",
        example: "30 letters and digits",
        button: "Check the keys",
        works: "Plaid knows these keys.",
        send: savePlaidSecret,
      },
      stuck: [
        "“Sandbox” is for pretend banks, and doesn't work here.",
        "No “Production” secret yet? Then Plaid hasn't approved you. Go one step back.",
        "Keep the secret to yourself. CARDLOT never shows it again once it's saved.",
      ],
    },
  ],
};

export const BANK_GUIDE: Guide = {
  id: "bank",
  service: "bank",
  name: "your bank",
  can: "New transactions come in by themselves, ready to reconcile. CARDLOT can only read them. It can't move money, and it never sees your password.",
  need: ["Your sign-in for the bank.", "Your phone, if the bank sends you codes."],
  time: "It takes about 3 minutes. Nobody has to approve you.",
  done: () => "The bank answered. New transactions come in by themselves, and wait under Reconcile.",
  arriving: BankArriving,
  after: { label: "Open Reconcile", link: { screen: "bookkeeping", books: { tab: "reconcile", focus: null } } },
  steps: [
    {
      title: "Sign in to your bank",
      text: "Pick the account in CARDLOT. Then a page of Plaid opens: search for your bank, sign in, and share only that one account.",
      picture: { page: "Select your institution", rows: ["Search"], button: "Your bank" },
      own: BankSignInStep,
      stuck: [
        "Your bank isn't in the list? Search for the name on its own sign-in page. Still nothing? Then bring in a statement file, under Bookkeeping, Imports and exports.",
        "Something you bought is missing later? It comes in once the bank has settled it, which can take a few days.",
      ],
    },
  ],
};
