/*
 * The parts of the agentic-web runtime's engine (runtime/engine.js, runtime/index.js)
 * that the sites use. The runtime is plain JavaScript, copied unchanged.
 */

/** One action waiting for the visitor's confirmation. */
export interface ReviewItem {
  action: string;
  description?: string;
  /** The origin that owns the action. This page's own actions have the page's origin. */
  origin: string;
  effect: "read" | "write" | "irreversible";
  arguments: Record<string, unknown>;
}

/** What the runtime's consent card shows before a partner site is contacted. */
export interface ConsentInfo {
  kind: string;
  peerLabel?: string;
  peerOrigin?: string;
  requestText?: string;
}

export type ConsentAnswer = "allow" | "always" | "decline";

export interface RuntimeEngine {
  history?: { role: string; content: string }[];
  /** The visitor's saved key, if any. "demo" means none. */
  byokKey?: string | undefined;
  mockLLM?: boolean;
  /** Resolves true when the visitor confirms. Throwing runs nothing and tells the agent why. */
  onActionConfirm: (items: ReviewItem[]) => Promise<boolean>;
  onConsent: (info: ConsentInfo) => Promise<ConsentAnswer>;
  streamTurn: (...args: unknown[]) => unknown;
  runTurn: (...args: unknown[]) => Promise<unknown>;
  submitActions: (...args: unknown[]) => Promise<unknown>;
}

export interface BootResult {
  trace?: import("./ActivityDrawer.js").ActivityTrace;
  engine: RuntimeEngine;
}
