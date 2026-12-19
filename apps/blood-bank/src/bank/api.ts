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

export const UNREACHABLE =
  "Couldn't reach Northgate's stock service. Check the connection and try again.";

export interface HoldRequestBody {
  group: string;
  units: number;
  neededBy: string;
  requestRef: string;
}

export interface BankApiOptions {
  /** The API folder, such as "https://northgate.example/api/". Same origin as the page. */
  base: string | URL;
  fetch?: typeof fetch;
}

export function createBankApi({ base, fetch: send = (...a) => fetch(...a) }: BankApiOptions) {
  const url = (path: string) => new URL(path, base).href;

  async function call<T>(method: string, path: string, body?: unknown): Promise<Answer<T>> {
    let response: Response;
    try {
      response = await send(url(path), {
        method,
        cache: "no-store",
        credentials: "same-origin",
        headers: body === undefined ? {} : { "content-type": "application/json" },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
    } catch {
      return { ok: false, reason: UNREACHABLE };
    }
    try {
      const value = (await response.json()) as { ok?: unknown; reason?: unknown };
      if (value && typeof value === "object" && typeof value.ok === "boolean") {
        if (value.ok || typeof value.reason === "string") return value as Answer<T>;
      }
    } catch {
      /* Not JSON: an error page, or the API is not deployed here. */
    }
    return { ok: false, reason: `${UNREACHABLE} (HTTP ${response.status})` };
  }

  return {
    stock: () => call<ApiStock>("GET", "stock"),
    editStock: (
      group: string,
      body: { units: number; earliestExpiry: string | null; expectedVersion?: number },
    ) => call<ApiStock>("PUT", `stock/${encodeURIComponent(group)}`, body),
    checkHold: (body: HoldRequestBody) => call<ApiHoldCheck>("POST", "holds/check", body),
    createHold: (body: HoldRequestBody & { callerOrigin: string }) =>
      call<{ ok: true; hold: ApiHold; duplicate: boolean }>("POST", "holds", body),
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
