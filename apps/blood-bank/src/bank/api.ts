import type {
  ApiHold,
  ApiHoldCheck,
  ApiHoldList,
  ApiRefusal,
  ApiStock,
} from "../../server/types.js";

/*
 * The bank's own API, called same-origin from its page, its action bridge and its hold
 * window (docs/plan-m2.md, "API"). Every call answers {ok: true, ...} or
 * {ok: false, reason}; nothing here throws, so callers show the reason as it is.
 */

export type { ApiHold, ApiHoldCheck, ApiHoldList, ApiRefusal, ApiStock };
export type { ApiStockRow } from "../../server/types.js";

export type Answer<T> = T | ApiRefusal;

const unreachable = (shortName: string) =>
  `Couldn't reach ${shortName}'s stock service. Check the connection and try again.`;

export interface HoldRequestBody {
  additional?: { group: string; units: number }[];
  group: string;
  units: number;
  neededBy: string;
  requestRef: string;
}

export interface BankApiOptions {
  /** The API folder, such as "https://northgate.example/api/". Same origin as the page. */
  shortName: string;
  base: string | URL;
  fetch?: typeof fetch;
  /** Wait before retrying a failed read. */
  retryDelayMs?: number;
}

export function createBankApi({
  base,
  shortName,
  fetch: send = (...a) => fetch(...a),
  retryDelayMs = 400,
}: BankApiOptions) {
  const url = (path: string) => new URL(path, base).href;

  /**
   * A read is tried twice: a cold start or a dropped connection gets one retry. A write is
   * sent once, so it can never be made twice.
   */
  async function call<T extends { ok: true }>(
    method: string,
    path: string,
    body?: unknown,
  ): Promise<Answer<T>> {
    const first = await callOnce<T>(method, path, body);
    if (
      method === "POST" &&
      path === "holds" &&
      !first.answer.ok &&
      ("retry" in first || first.answer.reason.startsWith("Couldn't reach"))
    )
      return {
        ok: false as const,
        uncertain: true,
        reason: "Confirmation uncertain. Check hold status before trying again.",
      };
    if (method !== "GET" || !("retry" in first)) return first.answer;
    await new Promise((resolve) => setTimeout(resolve, retryDelayMs));
    return (await callOnce<T>(method, path, body)).answer;
  }

  async function callOnce<T>(
    method: string,
    path: string,
    body?: unknown,
  ): Promise<{ answer: Answer<T>; retry?: true }> {
    let response: Response;
    try {
      response = await send(url(path), {
        method,
        ...(method === "GET" ? {} : { signal: AbortSignal.timeout(20_000) }),
        cache: "no-store",
        credentials: "same-origin",
        headers: body === undefined ? {} : { "content-type": "application/json" },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
    } catch {
      return { answer: { ok: false, reason: unreachable(shortName) }, retry: true };
    }
    try {
      const value = (await response.json()) as { ok?: unknown; reason?: unknown };
      if (value && typeof value === "object" && typeof value.ok === "boolean") {
        if ((value.ok && response.ok) || (!value.ok && typeof value.reason === "string"))
          return {
            answer: value as Answer<T>,
            ...(response.status >= 500 ? { retry: true as const } : {}),
          };
      }
    } catch {
      /* Not JSON: an error page, or the API is not deployed here. */
    }
    return {
      answer: { ok: false, reason: `${unreachable(shortName)} (HTTP ${response.status})` },
      ...(response.status >= 500 ? { retry: true as const } : {}),
    };
  }

  return {
    refill: () => call<{ ok: true; groups: number }>("POST", "refill"),
    stock: () => call<ApiStock>("GET", "stock"),
    editStock: (
      group: string,
      body: { units: number; earliestExpiry: string | null; expectedVersion?: number },
    ) => call<ApiStock>("PUT", `stock/${encodeURIComponent(group)}`, body),
    checkHold: (body: HoldRequestBody) => call<ApiHoldCheck>("POST", "holds/check", body),
    createHold: (body: HoldRequestBody & { callerOrigin: string }) =>
      call<{ ok: true; hold: ApiHold; duplicate: boolean }>("POST", "holds", body),
    stockEdits: () =>
      call<{
        ok: true;
        edits: { at: string; bloodGroup: string; previousUnits: number | null; units: number }[];
      }>("GET", "stock-edits"),
    holdHistory: () => call<ApiHoldList>("GET", "holds?history=all"),
    holds: () => call<ApiHoldList>("GET", "holds"),
    hold: (reference: string) =>
      call<{ ok: true; hold: ApiHold }>("GET", `holds/${encodeURIComponent(reference)}`),
    approveHold: (reference: string) =>
      call<{ ok: true; hold: ApiHold; stock: ApiStock }>(
        "POST",
        `holds/${encodeURIComponent(reference)}/approve`,
      ),
    rejectHold: (reference: string, reason: string) =>
      call<{ ok: true; hold: ApiHold }>("POST", `holds/${encodeURIComponent(reference)}/reject`, {
        reason,
      }),
  };
}

export type BankApi = ReturnType<typeof createBankApi>;
