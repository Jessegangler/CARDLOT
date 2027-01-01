import { getJson, postJson, putJson } from "../../lib/apiClient";

export interface AlertEmails {
  /** False until whoever runs CARDLOT has set up email. */
  can_send: boolean;
  /** Your own address, from Settings › Account. */
  address: string;
  confirmed: boolean;
  /** Only the kinds that can come by email, and whether you want each. */
  kinds: Record<string, boolean>;
}

const URL = "/api/users/me/alert-emails";

export const loadAlertEmails = () => getJson<AlertEmails>(URL);
export const saveAlertEmails = (kinds: Record<string, boolean>) => putJson<AlertEmails>(URL, { kinds });
export const sendAlertCode = () => postJson<{ sent_to: string }>(`${URL}/code`, {});
export const confirmAlertCode = (code: string) => postJson<AlertEmails>(`${URL}/confirm`, { code });
