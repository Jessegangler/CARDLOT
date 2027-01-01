import { getJson, postJson, putJson } from "../../lib/apiClient";

/** Hours from 0 to 23 on the business's clock. */
export interface EmailTimes {
  /** The same as ``quiet_to``: no quiet hours. */
  quiet_from: number;
  quiet_to: number;
  summary: boolean;
  summary_at: number;
}

export interface AlertEmails {
  /** False until whoever runs CARDLOT has set up email. */
  can_send: boolean;
  /** Your own address, from Settings › Account. */
  address: string;
  confirmed: boolean;
  /** Only the kinds that can come by email, and whether you want each. */
  kinds: Record<string, boolean>;
  times: EmailTimes;
}

const URL = "/api/users/me/alert-emails";

export const loadAlertEmails = () => getJson<AlertEmails>(URL);
export const saveAlertEmails = (kinds: Record<string, boolean>) => putJson<AlertEmails>(URL, { kinds });
export const saveEmailTimes = (times: EmailTimes) => putJson<AlertEmails>(`${URL}/times`, times);
export const sendAlertCode = () => postJson<{ sent_to: string }>(`${URL}/code`, {});
export const confirmAlertCode = (code: string) => postJson<AlertEmails>(`${URL}/confirm`, { code });
