import { createBankApi } from "./bank/api.js";
import { createBankStore } from "./bank/store.js";
import { BANK, originOf } from "./sites.js";

/**
 * This page's one stock board and holds inbox, read from the bank's own API on this
 * origin. The page and the bank's site actions share it.
 */
export const bank = createBankStore({
  site: BANK,
  // Same origin as the page. Tests in Node have no location, so they use the bank's own.
  api: createBankApi({
    shortName: BANK.shortName,
    base: new URL("/api/", typeof location === "undefined" ? originOf(BANK) : location.href),
  }),
});
