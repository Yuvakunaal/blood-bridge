import { BLOOD_GROUPS, MAX_UNITS } from "@bb/blood-rules";
import { z } from "zod";

// Zod probes Function() on first parse unless JIT is disabled. Use the
// interpreted validators in browsers so a strict page CSP stays quiet.
if (typeof window !== "undefined") z.config({ jitless: true });

/*
 * Runtime checks for data that crosses a boundary: what an agent sends to a site action,
 * what a bank answers, and the site config files in sites/. Blood rules themselves live
 * in @bb/blood-rules; these schemas only check shape.
 */

export const BloodGroupSchema = z.enum(BLOOD_GROUPS);

export const URGENCIES = ["routine", "urgent", "emergency"] as const;
export const UrgencySchema = z.enum(URGENCIES);
export type Urgency = z.infer<typeof UrgencySchema>;

/** ISO 8601 date-time with a time zone, such as "2026-12-18T14:30:00+05:30". */
export const IsoDateTimeSchema = z.iso.datetime({ offset: true });
/** ISO 8601 date, such as "2026-12-21". */
export const IsoDateSchema = z.iso.date();

/** A signed-off or draft request, as the desk stores it. Never holds patient details. */
export const DeskRequestSchema = z.strictObject({
  recipient: BloodGroupSchema,
  component: z.literal("red_cells"),
  units: z.int().min(1).max(MAX_UNITS),
  neededBy: IsoDateTimeSchema,
  urgency: UrgencySchema,
});
export type DeskRequest = z.infer<typeof DeskRequestSchema>;

export const BankIdSchema = z.string().regex(/^[a-z][a-z0-9-]{1,40}$/, "Use a lower-case bank id.");

/** One bank's answer for one donor group, as recorded on the results board. */
export const OfferSchema = z.strictObject({
  bankId: BankIdSchema,
  bankName: z.string().trim().min(1).max(80),
  group: BloodGroupSchema,
  unitsAvailable: z.int().min(0).max(999),
  earliestExpiry: z.union([IsoDateSchema, IsoDateTimeSchema]),
  travelMinutes: z
    .int()
    .min(0)
    .max(24 * 60),
  updatedAt: IsoDateTimeSchema,
});
export type OfferInput = z.infer<typeof OfferSchema>;

/** One row of a bank's stock board. */
export const StockRowSchema = z.strictObject({
  group: BloodGroupSchema,
  units: z.int().min(0).max(999),
  /** Null when there are no units. */
  earliestExpiry: IsoDateSchema.nullable(),
  updatedAt: IsoDateTimeSchema,
  unitIds: z.array(z.string().regex(/^[A-Z]{2,4}-[A-Z]{2,3}-\d{4,}$/)).max(999),
  /** When staff last edited this row, or null when no edit is recorded. */
  editedAt: IsoDateTimeSchema.nullable().optional(),
});
export type StockRow = z.infer<typeof StockRowSchema>;

/** Seed stock in sites/<bank>.json, relative to the moment the demo starts. */
export const StockSeedRowSchema = z.strictObject({
  group: BloodGroupSchema,
  units: z.int().min(0).max(999),
  expiresInDays: z.int().min(1).max(60),
  updatedMinutesAgo: z
    .int()
    .min(0)
    .max(7 * 24 * 60),
});
export type StockSeedRow = z.infer<typeof StockSeedRowSchema>;

/** A bare origin such as "https://northgate-blood.pages.dev", no path. */
const OriginSchema = z.string().refine((value) => {
  try {
    const url = new URL(value);
    return (url.protocol === "http:" || url.protocol === "https:") && url.origin === value;
  } catch {
    return false;
  }
}, "Use a bare origin such as https://example.pages.dev, with no path or trailing slash.");

const OriginsSchema = z.strictObject({
  /** Origin when served on this computer for checks. */
  local: OriginSchema,
  /** Live https origin, or null until the site is deployed. */
  prod: OriginSchema.refine(
    (value) => value.startsWith("https://"),
    "Production must use https.",
  ).nullable(),
});

const NetworkNameSchema = z
  .string()
  .regex(/^[a-z][a-z0-9_]{2,60}$/, "Use letters, digits and _ only.");

const SiteBase = {
  id: BankIdSchema,
  name: z.string().min(1).max(80),
  shortName: z.string().min(1).max(30),
  networkName: NetworkNameSchema,
  origins: OriginsSchema,
};

export const DeskSiteSchema = z.strictObject({
  ...SiteBase,
  kind: z.literal("desk"),
  /** The fictional hospital the desk belongs to. */
  hospital: z.string().min(1).max(80),
});
export type DeskSite = z.infer<typeof DeskSiteSchema>;

export const BankSiteSchema = z.strictObject({
  ...SiteBase,
  kind: z.literal("bank"),
  address: z.string().min(1).max(120),
  /** Sample travel time from the hospital desk, in minutes. */
  travelMinutes: z
    .int()
    .min(0)
    .max(24 * 60),
  agentName: z.string().regex(/^[a-z][a-z0-9_]{0,63}$/),
  logo: z.enum(["gate", "waves", "peaks"]),
  accent: z.string().regex(/^#[0-9a-f]{6}$/i),
  database: z.strictObject({
    name: z.string().regex(/^[a-z0-9][a-z0-9-]*$/),
    binding: z.string().regex(/^[A-Z][A-Z0-9_]*_DB$/),
  }),
  holdPrefix: z.string().regex(/^[A-Z]{2,4}H$/),
  /** Prefix of the bank's sample unit IDs, such as "NGB". */
  unitPrefix: z.string().regex(/^[A-Z]{2,4}$/),
  seed: z.strictObject({
    stock: z
      .array(StockSeedRowSchema)
      .length(BLOOD_GROUPS.length)
      .refine(
        (rows) => new Set(rows.map((row) => row.group)).size === BLOOD_GROUPS.length,
        "List each of the 8 groups exactly once.",
      ),
  }),
});
export type BankSite = z.infer<typeof BankSiteSchema>;

export const SiteConfigSchema = z.discriminatedUnion("kind", [DeskSiteSchema, BankSiteSchema]);
export type SiteConfig = z.infer<typeof SiteConfigSchema>;

/** Plain sentences for each problem, for refusals the agent and the page show. */
export function describeIssues(error: z.ZodError): string {
  return error.issues
    .map((issue) =>
      issue.path.length ? `${issue.path.join(".")}: ${issue.message}` : issue.message,
    )
    .join("; ");
}
