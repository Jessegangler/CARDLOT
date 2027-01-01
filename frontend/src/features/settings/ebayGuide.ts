// The steps to connect eBay, for someone who has never done it (#440). From the guide of #460 and eBay's own pages:
// https://developer.ebay.com/develop/guides/sell/authorization and
// https://developer.ebay.com/develop/guides/sell/marketplace-user-account-deletion

import type { Guide } from "./ConnectionGuide";
import { saveEbayAppId, saveEbayCertId, saveEbayRedirectName } from "./connectionsApi";
import { AddressesAfterSignIn, EbaySignIn, NoticesToCopy, PickPolicies, WhereNoticesWait } from "./EbaySteps";

const KEYS_PAGE = { label: "Open “Application Keys”", url: "https://developer.ebay.com/my/keys" };
const PRODUCTION = "Use the keys under “Production”, for real sales. “Sandbox” is eBay's pretend site.";

/** CARDLOT's own keys, once. Only for whoever runs this CARDLOT. */
export const EBAY_KEYS_GUIDE: Guide = {
  id: "ebay_keys",
  service: "ebay",
  name: "eBay",
  title: "CARDLOT's own eBay keys",
  doneTitle: "eBay knows CARDLOT now",
  can: "eBay only lets a program in that it knows. Here you sign CARDLOT up with eBay, once. After that you sign in to your shop.",
  need: [
    "Your name, address and email, for eBay's form.",
    "The address of a privacy page on your website.",
    "The address and password of CARDLOT's mailbox for eBay's notices.",
  ],
  time: "It takes about 20 minutes. eBay has to approve your sign-up first, which can take a day or more.",
  done: () => "The keys work. One thing is left: signing in to your own shop.",
  next: { label: "Go on: sign in to your shop", guide: () => EBAY_GUIDE },
  steps: [
    {
      title: "Sign up with eBay's developer program",
      text: "Press “Register” and fill in the form. It's free, and it's apart from your selling account. Signed up before? Then go on.",
      open: { label: "Open eBay's developer site", url: "https://developer.ebay.com/signin" },
      picture: { page: "eBay Developers Program", rows: ["Username", "Email"], button: "Register" },
      stuck: ["Use an email address you look at: eBay answers there."],
    },
    {
      title: "Wait for eBay's email",
      text: "eBay looks at your sign-up and sends an email. Until then there is nothing to do: close this, and it opens here again. Did the email come? Then go on.",
      waitingFor: "eBay",
      stuck: [
        "No email after two days? Look in the folder for spam, or sign in on eBay's developer site: it may just work.",
      ],
    },
    {
      title: "Make the keys for real sales",
      text: "Type a name under “Application Title”, such as “CARDLOT”, and press Enter. Then press “Create a keyset” under “Production”.",
      open: KEYS_PAGE,
      picture: { page: "Application Keys", rows: ["Application Title", "Production"], button: "Create a keyset" },
      stuck: [PRODUCTION, "Is there an App ID under “Production” already? Then go on."],
    },
    {
      title: "Where eBay's notices wait",
      text: "eBay tells CARDLOT when a buyer closes their account, so CARDLOT can forget them. It needs a mailbox that is always online. Whoever set it up has its address and password.",
      own: WhereNoticesWait,
      stuck: [
        "No mailbox yet? Whoever set up this CARDLOT makes it once. The steps are in “receiver/README.md”, next to CARDLOT's code.",
      ],
    },
    {
      title: "Tell eBay about the mailbox",
      text: "Press “Notifications” beside the App ID under “Production”, and choose “Marketplace Account Deletion”. Save your email address there. Then paste these two, and press “Save”.",
      open: KEYS_PAGE,
      extra: NoticesToCopy,
      picture: {
        page: "Event Notification Delivery Method",
        rows: ["Marketplace Account Deletion", "Notification Endpoint URL", "Verification token"],
        button: "Save",
      },
      stuck: [
        "Don't ask eBay for the exemption. It is only for programs that keep nothing from eBay, and CARDLOT keeps order numbers.",
        "eBay doesn't accept the address? Copy both again, with nothing before or after them.",
      ],
    },
    {
      title: "Check what the keys may do",
      text: "Press “OAuth Scopes” beside the App ID. These should be in the list: sell.inventory, sell.account.readonly, sell.analytics.readonly, sell.fulfillment, sell.finances, commerce.message, sell.cancellation, sell.inquiry.read and sell.listing.read.",
      open: KEYS_PAGE,
      picture: { page: "Application Keys", rows: ["App ID (Client ID)"], button: "OAuth Scopes" },
      stuck: ["Is one missing? Go on all the same. When you sign in, you can leave out what the keys may not do."],
    },
    {
      title: "Bring the App ID here",
      text: "Copy the “App ID (Client ID)” under “Production”, and paste it here.",
      open: KEYS_PAGE,
      picture: { page: "Production", rows: ["Dev ID", "Cert ID (Client Secret)"], button: "App ID (Client ID)" },
      box: {
        label: "App ID (Client ID)",
        example: "ExampleS-CARDLOT-PRD-…",
        button: "Save",
        works: "That looks like an App ID.",
        send: saveEbayAppId,
      },
      stuck: [PRODUCTION],
    },
    {
      title: "Bring the Cert ID here",
      text: "It's two lines below the App ID. Paste it here, and CARDLOT tries both at eBay.",
      open: KEYS_PAGE,
      picture: { page: "Production", rows: ["App ID (Client ID)", "Dev ID"], button: "Cert ID (Client Secret)" },
      box: {
        label: "Cert ID (Client Secret)",
        example: "PRD-…",
        button: "Check the keys",
        works: "eBay knows these keys.",
        send: saveEbayCertId,
      },
      stuck: [
        "The Dev ID between them isn't needed.",
        "Keep the Cert ID to yourself. CARDLOT never shows it again once it's saved.",
      ],
    },
    {
      title: "Make the name for signing in",
      text: "Press “User Tokens” beside the App ID, open “Get a Token from eBay via Your Application”, and add a Redirect URL. eBay then shows a “RuName”. Fill in the form under it, save it, and paste the RuName here.",
      open: KEYS_PAGE,
      extra: AddressesAfterSignIn,
      picture: {
        page: "User Tokens",
        rows: ["Get a Token from eBay via Your Application", "Display Title", "Your privacy policy URL"],
        button: "RuName (eBay Redirect URL name)",
      },
      box: {
        label: "RuName",
        example: "Example_Shop-ExampleS-CARDLO-abcdefg",
        button: "Save",
        works: "Saved.",
        send: saveEbayRedirectName,
      },
      stuck: [
        "The RuName is a name with dashes, not an address.",
        "eBay may ask for your address first. Press “Continue to create RuName” under it.",
      ],
    },
  ],
};

export const POLICIES_STEP = 2;

export const EBAY_GUIDE: Guide = {
  id: "ebay",
  service: "ebay",
  name: "eBay",
  can: "CARDLOT lists the cards you approve, and reads your orders and payouts. It can't buy or bid, and it lists nothing without your click.",
  need: ["The sign-in of your eBay selling account.", "Your shipping, return and payment policy on eBay."],
  time: "It takes about 3 minutes. Nobody has to approve you.",
  done: () => "eBay answered, and your policies are saved. Cards you have on eBay already can be matched now.",
  after: { label: "Match your eBay listings", link: { screen: "sabo", tab: "ops" } },
  change: "Sign in again",
  ending: {
    stops:
      "CARDLOT stops listing on eBay, and forgets the sign-in. Your listings stay on eBay, but CARDLOT no longer hears about eBay sales, and can't end a listing when its card sells somewhere else. End those by hand",
    there: "To end it at eBay too, go to Account settings, “Sign in and security”, “Third-party app access” on",
    page: "eBay",
    url: "https://www.ebay.com",
  },
  steps: [
    {
      title: "Sign in to your shop",
      text: "Sign in on eBay's page with your selling account, and press “I Agree”. CARDLOT never sees your password.",
      picture: { page: "Grant application access", rows: ["Your eBay account"], button: "I Agree" },
      own: EbaySignIn,
      stuck: [
        "Did you land on a page that looks wrong or empty? That's fine. Its address is what CARDLOT needs: copy all of it from the top of the browser.",
        "Signed in with the wrong account? Sign out at eBay, and start this step again.",
        "The address works only once, and for a few minutes. Press “Sign in on eBay” again for a new one.",
      ],
    },
    {
      title: "Which policies should every listing use?",
      text: "These are the ones saved in your eBay account. You can pick another shipping policy for a single card later.",
      open: { label: "Open “Business policies” on eBay", url: "https://www.ebay.com/bp/manage" },
      own: PickPolicies,
      stuck: [
        "eBay doesn't have “Business policies” for you yet? Open www.ebay.com/bp/policyoptin and turn them on.",
        "Made a new one just now? Press “Look again”, or open this step again.",
      ],
    },
  ],
};
