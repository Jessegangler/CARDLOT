// What the sign-in page shows of the business (#494): backend/cardlot/services/sign_in_page.py.

import { fetchBlob, getJson, putJson } from "./apiClient";

export interface SignInPage {
  shows_business: boolean;
  /** "" while it isn't shown. */
  name: string;
  has_logo: boolean;
}

const SIGN_IN_PAGE = "/api/business/sign-in-page";

export const loadSignInPage = () => getJson<SignInPage>(SIGN_IN_PAGE);

export const loadSignInLogo = () => fetchBlob(`${SIGN_IN_PAGE}/logo`);

export const saveSignInPage = (shows_business: boolean) => putJson<SignInPage>(SIGN_IN_PAGE, { shows_business });
