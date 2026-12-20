import { BankSiteSchema, DeskSiteSchema, type BankSite, type DeskSite } from "@bb/schemas";
import riversideJson from "../../../sites/riverside.json";
import hillviewJson from "../../../sites/hillview.json";
import deskJson from "../../../sites/blood-bridge.json";
import northgateJson from "../../../sites/northgate.json";

/** This site and the banks it works with, checked against the site schema at load. */
export const DESK: DeskSite = DeskSiteSchema.parse(deskJson);
export const NORTHGATE: BankSite = BankSiteSchema.parse(northgateJson);

/** The banks this desk may ask, in the order the agent asks them. */
export const BANKS: readonly BankSite[] = [
  NORTHGATE,
  BankSiteSchema.parse(riversideJson),
  BankSiteSchema.parse(hillviewJson),
];

/** The live origin in a production build once one is set, otherwise the local one. */
export function originOf(site: DeskSite | BankSite): string {
  return import.meta.env.PROD && site.origins.prod ? site.origins.prod : site.origins.local;
}

/** A site's network URL: the folder that holds its agent-manifest.json, then the network name. */
export function networkUrlOf(site: DeskSite | BankSite): string {
  return `${originOf(site)}/${site.networkName}`;
}
