import { createBankStore } from "./bank/store.js";
import { BANK } from "./sites.js";

/** This page's one stock board. The page and, from step 5, the bank's actions share it. */
export const bank = createBankStore({ site: BANK });
