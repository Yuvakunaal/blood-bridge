import { Button, Popover, PopoverContent, PopoverTrigger, cn } from "@bb/ui";

import { useId, useState, useSyncExternalStore } from "react";
import { useStore } from "zustand";
import { chatActivity } from "./chat.js";
import { onTick } from "./ticker.js";
import { setLimits, usageStore, usageView, type UsageView } from "./usage.js";

/*
 * "12/15 · 140/500" next to Activity, and a popover with the detail.
 * Amber from 80 % of a limit, red at 100 %. When the minute is full, "Next call free in
 * 23 s" counts down on the page's one clock (the retry countdown uses the same).
 */

const n = (x: number) => x.toLocaleString("en-GB");

/** Re-read the usage every second, on the shared clock, while something shows it. */
function useUsage(): UsageView {
  useStore(usageStore);
  const now = useSyncExternalStore(
    (notify) => onTick(notify),
    () => Math.floor(Date.now() / 1000),
  );
  return usageView(undefined, now * 1000);
}

function localTime(ms: number) {
  return new Date(ms).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
}

const TONE = {
  ok: "",
  warn: "border-low-line bg-low-bg text-low",
  full: "border-urgent-line bg-urgent-bg text-urgent",
} as const;

export function UsagePill({ onEditLimits }: { onEditLimits: () => void }) {
  const demo = useStore(chatActivity, (s) => s.demo);
  const u = useUsage();
  const minuteLimit = (u.reported === "minute" ? "" : "~") + n(u.perMinute);
  const dayLimit = (u.reported === "day" ? "" : "~") + n(u.perDay);
  const label = demo
    ? "Demo: no AI calls"
    : `${n(u.minute)}/${minuteLimit} per min · ${n(u.today)}/${dayLimit} today`;
  const wait = u.nextFreeInMs === null ? null : Math.ceil(u.nextFreeInMs / 1000);
  const titleId = useId();

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          size="sm"
          variant="ghost"
          data-level={demo ? "ok" : u.level}
          aria-label={`API usage: ${label}${!demo && u.level === "full" ? ", limit reached" : !demo && u.level === "warn" ? ", near the limit" : ""}`}
          className={cn(
            "border border-transparent px-1 text-xs tabular-nums",
            !demo && TONE[u.level],
          )}
        >
          <span className="hidden min-[480px]:inline">
            {demo ? "Demo" : `${n(u.minute)}/${minuteLimit} · ${n(u.today)}/${dayLimit}`}
          </span>
          <span className="min-[480px]:hidden">
            {demo ? "Demo" : `${n(u.minute)}/${minuteLimit}`}
          </span>
        </Button>
      </PopoverTrigger>
      <PopoverContent aria-labelledby={titleId}>
        <h3 id={titleId} className="font-semibold">
          API usage
        </h3>
        {demo ? (
          <p className="mt-2 text-muted">
            Demo: no AI calls. The guided demo runs on a script in this browser.
          </p>
        ) : (
          <>
            <p className="num mt-0.5 text-xs text-muted">{u.key}</p>
            <dl className="mt-3 grid grid-cols-[1fr_auto] gap-x-4 gap-y-1.5">
              <dt className="text-muted">Last 60 seconds</dt>
              <dd className="num text-right">
                {n(u.minute)} of {minuteLimit}
              </dd>
              <dt className="text-muted">Today</dt>
              <dd className="num text-right">
                {n(u.today)} of {dayLimit}
              </dd>
              <dt className="text-muted">Busy answers (429) today</dt>
              <dd className="num text-right">{n(u.rateLimited)}</dd>
              <dt className="text-muted">Daily count resets</dt>
              <dd className="num text-right">{localTime(u.resetAt)}</dd>
            </dl>
            {wait !== null ? (
              <p role="status" className="mt-3 font-medium text-urgent">
                Next call free in {wait} s
              </p>
            ) : u.level === "full" ? (
              <p role="status" className="mt-3 font-medium text-urgent">
                Daily limit reached. It resets at {localTime(u.resetAt)}.
              </p>
            ) : null}
            <p className="mt-3 text-xs text-muted">
              {u.source === "provider"
                ? "The provider reports one limit. ~ marks a local estimate."
                : "Estimated from this browser. Google does not publish free-tier limits per model; check your AI Studio dashboard."}{" "}
              The daily count resets at midnight Pacific time, shown in your time.
            </p>
            <Button size="sm" className="mt-3" onClick={onEditLimits}>
              Edit limits
            </Button>
          </>
        )}
      </PopoverContent>
    </Popover>
  );
}

/** The limits for the model in use, in AI model settings. Numbers only. */
export function UsageLimitsFields() {
  useStore(usageStore);
  const u = usageView();
  // Another model starts the form again from its limits.
  return <LimitsForm key={u.key} usage={u} />;
}

function LimitsForm({ usage: u }: { usage: UsageView }) {
  const [perMinute, setPerMinute] = useState(String(u.perMinute));
  const [perDay, setPerDay] = useState(String(u.perDay));
  const [saved, setSaved] = useState(false);
  const valid = Number(perMinute) >= 1 && Number(perDay) >= 1;
  return (
    <fieldset className="bb-usage-limits">
      <legend>Usage limits ({u.model})</legend>
      <div className="bb-usage-row">
        <label>
          Requests per minute
          <input
            id="bb-limit-minute"
            type="number"
            min={1}
            inputMode="numeric"
            value={perMinute}
            onChange={(e) => {
              setPerMinute(e.target.value);
              setSaved(false);
            }}
          />
        </label>
        <label>
          Requests per day
          <input
            id="bb-limit-day"
            type="number"
            min={1}
            inputMode="numeric"
            value={perDay}
            onChange={(e) => {
              setPerDay(e.target.value);
              setSaved(false);
            }}
          />
        </label>
      </div>
      <div className="bb-usage-row">
        <button
          type="button"
          disabled={!valid}
          onClick={() => {
            setLimits(u.key, { perMinute: Number(perMinute), perDay: Number(perDay) });
            setSaved(true);
          }}
        >
          Save limits
        </button>
        <span role="status" className="bb-usage-saved">
          {saved ? "Saved." : ""}
        </span>
      </div>
    </fieldset>
  );
}
