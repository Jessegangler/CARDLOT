/**
 * What a way to be paid usually keeps (#493), such as 2.6% + $0.10 on a card reader. The sale forms fill it in and a
 * person can change it. Set with the business's details, before any page opens.
 */

export interface UsualFee {
  /** Of everything the buyer pays: "2.6". */
  percent: string;
  fixed_cents: number;
}

let fees: Record<string, UsualFee> = {};

export function setUsualFees(all: Record<string, UsualFee> | undefined): void {
  fees = all ?? {};
}

export const usualFees = (): Record<string, UsualFee> => fees;

export const hasUsualFee = (payment: string): boolean => payment in fees;

/** The usual fee on this sale in whole cents, or null when the way to pay has none. */
export function usualFeeCents(payment: string, paidCents: number): number | null {
  const fee = fees[payment];
  if (!fee) return null;
  if (paidCents <= 0) return 0;
  // A percentage has up to three decimals: whole thousandths keep the half cents right.
  const thousandths = Math.round(Number(fee.percent) * 1000);
  return Math.min(paidCents, Math.floor((paidCents * thousandths + 50_000) / 100_000) + fee.fixed_cents);
}
