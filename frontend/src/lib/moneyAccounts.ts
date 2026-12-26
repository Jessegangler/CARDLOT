/**
 * The business's other money accounts (#432): a second bank, a credit card, a cash box or another payment app. A form
 * offers them after the ways to pay that every business has. Set with the business's details, before any page opens.
 */

/** As the server saves it in the same field as "paypal" or "bank": "account:" and the account's id. */
export type AccountPayment = `account:${number}`;

export interface PaymentAccount {
  payment: AccountPayment;
  name: string;
  is_credit_card: boolean;
  active: boolean;
}

let accounts: readonly PaymentAccount[] = [];

export function setPaymentAccounts(all: readonly PaymentAccount[] | undefined): void {
  accounts = all ?? [];
}

const active = () => accounts.filter((account) => account.active);

/** What can pay for something: every one of them. */
export const accountsToPayWith = (): AccountPayment[] => active().map((account) => account.payment);

/** What a buyer can pay into: a credit card only pays. */
export const accountsToBePaidInto = (): AccountPayment[] =>
  active()
    .filter((account) => !account.is_credit_card)
    .map((account) => account.payment);

/** Whether the way to pay is a credit card of the business. */
export const isCreditCard = (payment: string): boolean =>
  accounts.some((account) => account.payment === payment && account.is_credit_card);

const isAccount = (payment: string): payment is AccountPayment => payment.startsWith("account:");

/** The words for a way to pay: those of the form, or the account's own name. */
export function paymentName<Named extends string>(
  payment: Named | AccountPayment,
  names: Record<Named, string>,
): string {
  if (!isAccount(payment)) return names[payment];
  return accounts.find((account) => account.payment === payment)?.name ?? "Another money account";
}
