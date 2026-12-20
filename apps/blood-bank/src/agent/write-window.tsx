import { formatGroup } from "@bb/blood-rules";
import {
  Button,
  Panel,
  SampleDataNotice,
  StatusBadge,
  formatDate,
  readThemeChoice,
  resolveTheme,
} from "@bb/ui";
import { Ban, CircleCheck, Hand, Hourglass, Warehouse } from "lucide-react";
import { StrictMode, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import type { ApiHold, ApiHoldCheck, BankApi, HoldRequestBody } from "../bank/api.js";
import { pressedByPerson } from "../activation.js";
import { BANK_CHANNEL } from "../bank/store.js";

/*
 * The window for request_hold, the one write this bank shares with Blood Bridge
 * (agentify-website, references/linking.md, "Share writes"; adapted from
 * templates/bridge/write-window.js).
 *
 * It runs on the bank's own origin, in a window the coordinator sees, and only there:
 * bridge-actions.js imports this chunk when the action runs, so the hidden read frames
 * never load it. The bank's server checks the hold first and refuses with its reason
 * before any form. The window then shows what will be held, with Confirm hold and
 * Cancel, and asks for no personal details. Confirm saves a pending hold; the calling
 * assistant gets only the hold reference and what was held.
 */

export interface HoldWindowResult {
  lines?: { group: string; units: number; reference: string; status: string }[];
  ok: true;
  reference: string;
  status: "pending";
  group: string;
  units: number;
  neededBy: string;
  requestRef: string;
  summary: string;
  note: string;
}

export interface HoldRefusal {
  ok: false;
  reason: string;
}

export interface WindowOptions {
  api: BankApi;
  siteName: string;
  shortName: string;
  accent?: string;
  /** Where to mount. Defaults to a new element in this window's body. */
  mount?: HTMLElement;
}

const cancelled = (shortName: string) =>
  `The coordinator cancelled in ${shortName}'s window. No hold was placed.`;

/** The calling site's host, such as "blood-bridge.example", for the window's text. */
export function hostOf(origin: unknown) {
  try {
    return new URL(String(origin)).host;
  } catch {
    return "another site";
  }
}

/** "Sat 19 Dec, 23:00", in this browser's time zone. */
function when(iso: string) {
  return new Date(iso).toLocaleString("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
}

const unitsText = (n: number) => `${n} ${n === 1 ? "unit" : "units"}`;

/** The result for the calling assistant: the reference and what was held, nothing typed. */
function resultOf(hold: ApiHold, shortName: string): HoldWindowResult {
  const lines = [hold, ...(hold.additional ?? [])].map(({ group, units, reference, status }) => ({
    group,
    units,
    reference,
    status,
  }));
  return {
    ok: true,
    reference: hold.reference,
    status: "pending",
    group: hold.group,
    units: lines.reduce((n, l) => n + l.units, 0),
    ...(hold.additional ? { lines } : {}),
    neededBy: hold.neededBy,
    requestRef: hold.requestRef,
    summary: hold.additional
      ? lines
          .map(
            (l) =>
              `${l.reference}: ${unitsText(l.units)} of ${formatGroup(l.group)} pending approval.`,
          )
          .join(" ")
      : `Hold ${hold.reference} for ${unitsText(hold.units)} of ${formatGroup(hold.group)} red cells, waiting for ${shortName} staff to approve it.`,
    note: `Saved as pending. ${shortName} staff approve it on their staff page before any units leave stock. The coordinator confirmed it in ${shortName}'s window, which has now closed.`,
  };
}

/** Add the bank page's own stylesheet, read from its index.html, to this window. */
async function addPageStyles(page: string) {
  try {
    const response = await fetch(page, { cache: "no-store" });
    const html = await response.text();
    for (const [, href] of html.matchAll(/<link[^>]+rel="stylesheet"[^>]+href="([^"]+)"/g)) {
      const link = document.createElement("link");
      link.rel = "stylesheet";
      link.href = new URL(href!, page).href;
      document.head.append(link);
    }
  } catch {
    /* Unstyled, the window still shows the hold and its two buttons. */
  }
}

/**
 * Check the hold with the bank's rules, then ask the coordinator in this window.
 * A refusal comes back at once, with no form.
 */
export async function startHoldWindow(
  args: HoldRequestBody,
  context: { callerOrigin?: string } | undefined,
  options: WindowOptions,
): Promise<HoldWindowResult | HoldRefusal> {
  const check = await options.api.checkHold(args);
  if (!check.ok) return { ok: false, reason: check.reason };
  const callerOrigin = context?.callerOrigin ?? "";
  if (!options.mount) {
    document.title = `${options.siteName} · Confirm hold`;
    if (options.accent) document.documentElement.style.setProperty("--bank-accent", options.accent);
    // The bank page's theme, by the same rule as its first paint.
    document.documentElement.dataset.theme = resolveTheme(
      readThemeChoice(),
      matchMedia("(prefers-color-scheme: dark)").matches,
    );
    await addPageStyles(new URL("../", import.meta.url).href);
  }
  const host = options.mount ?? document.body.appendChild(document.createElement("div"));
  return new Promise((resolve) => {
    createRoot(host).render(
      <StrictMode>
        <HoldWindow
          check={check}
          caller={hostOf(callerOrigin)}
          siteName={options.siteName}
          shortName={options.shortName}
          onConfirm={async () => {
            const saved = await options.api.createHold({ ...args, callerOrigin });
            if (!saved.ok) {
              // A lost POST response does not prove that the transaction failed.
              if (saved.uncertain) resolve({ ok: false, reason: saved.reason });
              return saved.reason;
            }
            try {
              const channel = new BroadcastChannel(BANK_CHANNEL);
              channel.postMessage({ type: "hold", reference: saved.hold.reference });
              channel.close();
            } catch {
              /* The staff page also refreshes on a timer. */
            }
            resolve(resultOf(saved.hold, options.shortName));
            return saved.hold;
          }}
          onCancel={() => resolve({ ok: false, reason: cancelled(options.shortName) })}
        />
      </StrictMode>,
    );
  });
}

type Phase =
  | { name: "review"; error?: string }
  | { name: "saving" }
  | { name: "done"; hold: ApiHold }
  | { name: "cancelled" };

export function HoldWindow({
  check,
  caller,
  siteName,
  shortName,
  onConfirm,
  onCancel,
}: {
  check: ApiHoldCheck;
  caller: string;
  siteName: string;
  shortName: string;
  onConfirm: () => Promise<ApiHold | string>;
  onCancel: () => void;
}) {
  const [phase, setPhase] = useState<Phase>({ name: "review" });
  const heading = useRef<HTMLHeadingElement>(null);
  const group = formatGroup(check.group);

  // Start on the heading: Enter on a stray key press confirms nothing.
  useEffect(() => heading.current?.focus(), [phase.name]);

  const confirm = async () => {
    setPhase({ name: "saving" });
    const saved = await onConfirm();
    setPhase(
      typeof saved === "string" ? { name: "review", error: saved } : { name: "done", hold: saved },
    );
  };

  return (
    <div className="flex min-h-dvh flex-col bg-canvas text-fg">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-line bg-surface px-4 py-2.5">
        <Warehouse className="size-4 text-muted" aria-hidden="true" />
        <span className="font-semibold">{siteName}</span>
        <SampleDataNotice />
      </header>
      <main className="mx-auto flex w-full max-w-xl flex-col gap-4 p-4">
        {phase.name === "done" ? (
          <Panel title="Hold placed" icon={CircleCheck}>
            <h1 ref={heading} tabIndex={-1} className="sr-only">
              Hold placed
            </h1>
            <p className="flex flex-wrap items-center gap-2">
              <span className="num font-semibold">{phase.hold.reference}</span>
              <StatusBadge status="pending" label={`Waiting for ${shortName} staff`} />
            </p>
            <p className="mt-2 text-sm text-muted">
              {phase.hold.additional ? (
                "All lines are pending approval."
              ) : (
                <>
                  {unitsText(phase.hold.units)} of {group} held.
                </>
              )}{" "}
              Nothing leaves stock until {shortName} staff approve the hold. This window closes now,
              and the chat on {caller} shows the reference.
            </p>
          </Panel>
        ) : phase.name === "cancelled" ? (
          <Panel title="Cancelled" icon={Ban}>
            <h1 ref={heading} tabIndex={-1} className="sr-only">
              Cancelled
            </h1>
            <p className="text-sm">
              No hold was placed. This window closes now, and the chat on {caller} carries on.
            </p>
          </Panel>
        ) : (
          <Panel title="Confirm this hold" icon={Hand}>
            <h1 ref={heading} tabIndex={-1} className="text-base font-semibold outline-none">
              {check.additional ? (
                "Confirm all red cell groups?"
              ) : (
                <>
                  Hold {unitsText(check.units)} of {group} red cells?
                </>
              )}
            </h1>
            <p className="mt-1 text-sm text-muted">
              The assistant on {caller} asked {shortName} to hold these units. No patient details
              were shared. Units stay in stock until {shortName} staff approve the hold.
            </p>
            <dl
              className="mt-3 grid grid-cols-[max-content_1fr] gap-x-6 gap-y-1.5 rounded-md border border-line bg-subtle px-4 py-3"
              aria-label="What you are confirming"
            >
              {check.additional ? (
                <>
                  <dt className="text-muted">Hold lines</dt>
                  <dd>
                    <ul>
                      {[check, ...check.additional].map((l) => (
                        <li key={l.group} className="num">
                          {unitsText(l.units)} of {formatGroup(l.group)} · {l.free} free · expiry{" "}
                          {l.earliestExpiry ? formatDate(l.earliestExpiry) : "None"}
                        </li>
                      ))}
                    </ul>
                    Staff approve each line separately.
                  </dd>
                </>
              ) : (
                <>
                  <dt className="text-muted">Group</dt>
                  <dd className="num text-lg font-semibold">{group}</dd>
                  <dt className="text-muted">Units</dt>
                  <dd className="num font-semibold">{check.units}</dd>
                </>
              )}
              <dt className="text-muted">Needed by</dt>
              <dd className="num">{when(check.neededBy)}</dd>
              <dt className="text-muted">Request</dt>
              <dd className="num">{check.requestRef}</dd>
              {!check.additional && (
                <>
                  <dt className="text-muted">Free now</dt>
                  <dd>
                    <span className="num">{check.free}</span> of{" "}
                    <span className="num">{check.inStock}</span> in stock
                    {check.held ? (
                      <span className="text-muted">
                        {" "}
                        (<span className="num">{check.held}</span> held for other requests)
                      </span>
                    ) : null}
                  </dd>
                  <dt className="text-muted">Earliest expiry</dt>
                  <dd className="num">
                    {check.earliestExpiry ? formatDate(check.earliestExpiry) : "None"}
                  </dd>
                </>
              )}
            </dl>
            {phase.name === "review" && phase.error ? (
              <p role="alert" className="mt-3 text-sm text-urgent">
                {phase.error}
              </p>
            ) : null}
            <p className="mt-4 text-sm text-muted">
              Asked because {siteName} saves a hold only when you confirm it here, on its own site.
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              <Button
                variant="primary"
                icon={phase.name === "saving" ? Hourglass : CircleCheck}
                disabled={phase.name === "saving"}
                onClick={(event) => {
                  // Only a person's own press saves the hold, never a script's click().
                  if (pressedByPerson(event)) void confirm();
                }}
              >
                {phase.name === "saving" ? "Saving…" : "Confirm hold"}
              </Button>
              <Button
                icon={Ban}
                disabled={phase.name === "saving"}
                onClick={() => {
                  setPhase({ name: "cancelled" });
                  onCancel();
                }}
              >
                Cancel
              </Button>
            </div>
          </Panel>
        )}
      </main>
    </div>
  );
}
