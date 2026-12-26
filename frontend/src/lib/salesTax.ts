/**
 * Sales tax on the screens (#431). A business that collects none never sees a word about it. Set with the business's
 * details, before any page opens. The rates and answers are the server's (backend/cardlot/services/sales_tax.py).
 */

let collects = true;

export function setCollectsSalesTax(does: boolean | undefined): void {
  collects = does ?? true;
}

export const collectsSalesTax = (): boolean => collects;
