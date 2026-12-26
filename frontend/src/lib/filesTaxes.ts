/** Whether the business files its federal taxes as a corporation today (#514). Set with the business's details. */

let corporation = false;

export function setFilesAsCorporation(does: boolean | undefined): void {
  corporation = does ?? false;
}

export const filesAsCorporation = (): boolean => corporation;
