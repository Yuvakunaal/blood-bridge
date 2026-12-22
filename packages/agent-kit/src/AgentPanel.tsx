import { Badge, Button, Icon, Panel, StatusBadge, cn } from "@bb/ui";
import { ActivityDrawer, FlowContext, TraceContext, type ActivityTrace } from "./ActivityDrawer.js";
import {
  Activity,
  KeyRound,
  MessagesSquare,
  Play,
  LogOut,
  ListOrdered,
  Check,
  ClipboardList,
  Signature,
  Warehouse,
} from "lucide-react";
import { memo, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { attachChat, chatActivity, resetChatContext } from "./chat.js";
import { installChatFeel } from "./chat-input.js";
import { startWorker, removeDemo } from "./demo-model/lifecycle.js";
import { steps, offScript, prefix } from "./demo-model/protocol.js";
import { toHinglish } from "./hinglish.js";
import { ReplyLanguage } from "./ReplyLanguage.js";
import { installPlainActivity } from "./plain-activity.js";
import { installProgress } from "./progress.js";
import { installTurnGuard, type TurnGuardOptions } from "./turn-guard.js";
import { bootRuntime } from "./boot-runtime.js";
import { installKeyGate, type KeyGate } from "./key-gate.js";
import { installConsentFocus, installWindowWhy } from "./review.js";
import type { Receipt } from "./outcomes.js";
import type { RuntimeEngine } from "./runtime-types.js";

/*
 * The assistant panel: the agentic-web runtime's own chat, settings and agents views,
 * mounted in #agent-app with the four slots the runtime fills (agentify-website,
 * bundle_and_hosting.md, "Mounting"), and styled through runtime-skin.css.
 *
 * React renders the mount once and never again, so it never touches the runtime's DOM.
 * The page keeps working when the assistant fails to load.
 */

/** What the locked panel asks for, in place of the chat input. */
export const KEY_PROMPT = "Add your AI provider key to use the assistant";

export interface AgentPanelProps {
  /** The folder that holds agent-manifest.json. Defaults to this page's folder. */
  siteBase?: string;
  /** Origins of the partner sites this assistant may contact. None by default. */
  partners?: readonly string[];
  /** The first chat message: what the assistant can do here. */
  greeting: string;
  /** Install the site's own hooks, such as its confirmation dialogs. Runs once. */
  onBoot?: (engine: RuntimeEngine, gate: KeyGate) => void;
  demo?: { launcher?: HTMLElement | null; start: () => void; step: number; showResult: () => void };
  /** The site's own chat controls, such as answer choices, shown just above the input. */
  chatExtras?: React.ReactNode;
  activityFlow?: React.ReactNode;
  /** One line on the consent card: what this site never sends to a partner. */
  consentNotSent?: string;
  /** One more line under the key notice, such as why another site's key isn't used. */
  keyNote?: string;
  /** Enables staff-only read tools. Called only after a failed model turn. */
  beforeHold?: TurnGuardOptions["beforeHold"];
  beginSearch?: TurnGuardOptions["beginSearch"];
  staffBank?: { shortName: string; agentName: string };
  staffReport?: TurnGuardOptions["staffReport"];
  staffReply?: (message: string, hinglish: boolean) => Promise<string | undefined>;
  onTurn?: (text: string) => void;
  deskState?: () => { status: string; signedOffAt: string | null; request: unknown };
  /** The desk's next step, written by code ("**Next:** …"), offered after a refusal. */
  nextStep?: () => string;
  /** Takes patient details out of a message before the model sees it. */
  redact?: (text: string) => string;
  /** Told every completed action receipt, the partner's included. */
  onReceipts?: (receipts: Receipt[]) => void | boolean;
  /** The coordinator pressed New chat: the runtime has cleared its history. */
  onNewChat?: () => void;
  className?: string;
}

type Status = "loading" | "ready" | "failed";

/** The mount the runtime fills. Memoized with no props, so React never re-renders it. */
const RuntimeMount = memo(function RuntimeMount({
  mountRef,
}: {
  mountRef: React.RefObject<HTMLDivElement | null>;
}) {
  return (
    <div id="agent-app" ref={mountRef}>
      <div data-ns-slot="settings" />
      <div data-ns-slot="chat" />
      <ActivityDrawer />
    </div>
  );
});

const NO_GATE = { locked: true, subscribe: () => () => {} };

/** Each mount's key gate. The boot is cached per mount, so its gate is too. */
const gates = new WeakMap<HTMLElement, KeyGate>();
const extrasHosts = new WeakMap<HTMLElement, HTMLElement>();

export function AgentPanel({
  siteBase,
  partners,
  greeting,
  onBoot,
  demo,
  chatExtras,
  activityFlow,
  consentNotSent,
  keyNote,
  staffBank,
  beforeHold,
  beginSearch,
  staffReport,
  staffReply,
  onTurn,
  deskState,
  nextStep,
  onNewChat,
  redact,
  onReceipts,
  className,
}: AgentPanelProps) {
  const mountRef = useRef<HTMLDivElement>(null);
  const [extrasHost, setExtrasHost] = useState<HTMLElement | null>(null);
  const [trace, setTrace] = useState<ActivityTrace>();
  const [status, setStatus] = useState<Status>("loading");
  const [gate, setGate] = useState<KeyGate | null>(null);
  const [mode, setMode] = useState<"idle" | "starting" | "active" | "failed">("idle");
  const demoRouter = useRef(false);
  const currentStep = useRef<number | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const running = mode === "active";
  const source = gate ?? NO_GATE;
  const locked = useSyncExternalStore(source.subscribe, () => source.locked);

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;
    let active = true;
    const base = siteBase ?? new URL("./", location.href).href;
    bootRuntime(mount, {
      siteBase: base,
      ...(partners ? { partners } : {}),
      onBoot: ({ engine, trace }) => {
        installPlainActivity(mount);
        const countdown = installProgress(mount, trace, staffBank);
        // The runtime has its own Google preset. Replace only that autofill,
        // leaving saved profiles and manually selected models alone.
        const model = mount.querySelector<HTMLInputElement>("#ns-model");
        const router = mount.querySelector<HTMLInputElement>("#ns-router");
        let previousModel = model?.value;
        model?.addEventListener("input", () => {
          previousModel = model.value;
        });
        mount.querySelector("#ns-key")?.addEventListener("input", () => {
          if (
            model &&
            model.value !== previousModel &&
            model.value === "models/gemini-3.8-flash" &&
            router?.value === "https://generativelanguage.googleapis.com/v1beta/openai"
          ) {
            model.value = "gemini-3.5-flash-lite";
          }
          previousModel = model?.value;
        });
        installTurnGuard(engine, countdown, mount, {
          ...(beforeHold ? { beforeHold } : {}),
          ...(beginSearch ? { beginSearch } : {}),
          ...(staffReport ? { staffReport } : {}),
          ...(staffReply ? { staffReply } : {}),
          ...(deskState ? { deskState } : {}),
          ...(nextStep ? { nextStep } : {}),
          ...(onTurn ? { onTurn } : {}),
          ...(redact ? { redact } : {}),
          ...(onReceipts ? { onReceipts } : {}),
        });
        mount.querySelector("#ns-newchat")?.addEventListener("click", () => {
          resetChatContext();
          onNewChat?.();
        });
        attachChat(engine);
        installChatFeel(mount);
        // A slot we own, just above the input bar: the runtime never renders into it.
        const host = document.createElement("div");
        host.className = "bb-chat-extras";
        mount.querySelector(".ns-inputbar")?.before(host);
        extrasHosts.set(mount, host);
        if (demo && navigator.serviceWorker?.controller) void removeDemo().catch(() => {});
        if (demo && engine.mockLLM) {
          demoRouter.current = true;
          const run = engine.runTurn.bind(engine);
          engine.runTurn = async (...args) => {
            const step = currentStep.current;
            if (step === undefined) return run(...args);
            if (!steps[step] || args[0] !== steps[step]) return { text: offScript };
            setBusy(true);
            const inputbar = mount.querySelector<HTMLElement>(".ns-inputbar");
            if (inputbar) inputbar.inert = true;
            try {
              const result = (await run(...args)) as { text: string };
              // Ask banks (the last step) is answered by code from the banks' own replies,
              // as live: label it as part of the demo rather than treat it as a failure.
              if (
                step === steps.length - 1 &&
                result.text.trim() &&
                !result.text.startsWith(prefix)
              )
                return { ...result, text: prefix + result.text };
              if (!result.text.startsWith(prefix))
                return { text: prefix + "This step failed. Try again or exit the demo." };
              return result;
            } finally {
              if (inputbar) inputbar.inert = false;
              setBusy(false);
            }
          };
        }
        const keyGate = installKeyGate(engine, !!staffReply);
        // Save and start reloads the document. Override restored disclosure state once.
        const settings = mount.querySelector<HTMLDetailsElement>(".ns-settings");
        if (!keyGate.locked && settings) settings.open = false;
        // Keep the original inputs and listeners, with the same visual and Tab order.
        const fields = settings?.querySelector<HTMLDetailsElement>(".ns-settings-advanced");
        const actions = settings?.querySelector(".ns-start-actions");
        if (fields && actions) {
          fields.open = true;
          actions.before(fields);
        }
        installConsentFocus(engine, consentNotSent);
        installWindowWhy(mount);
        onBoot?.(engine, keyGate);
        gates.set(mount, keyGate);
      },
    })
      .then((result) => {
        if (!active) return;
        setTrace(result.trace);
        setGate(gates.get(mount) ?? null);
        setExtrasHost(extrasHosts.get(mount) ?? null);
        setStatus("ready");
      })
      .catch((error: unknown) => {
        console.error("Assistant startup failed", error);
        if (active) setStatus("failed");
      });
    return () => {
      active = false;
    };
    // Boot once: the runtime owns the mount from here on.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // While locked, nothing can be typed or sent: the input bar is hidden and inert, and a
  // key press or click that still reaches it (from a script) stops here, before the
  // runtime's own handlers.
  useEffect(() => {
    if (status !== "ready") return;
    const mount = mountRef.current!;
    const inputbar = mount.querySelector<HTMLElement>(".ns-inputbar");
    if (inputbar) inputbar.inert = locked;
    const stop = (event: Event) => {
      if (!locked) return;
      event.preventDefault();
      event.stopImmediatePropagation();
    };
    inputbar?.addEventListener("keydown", stop, true);
    inputbar?.addEventListener("click", stop, true);
    // The site's greeting replaces the runtime's generic first message.
    const first = mount.querySelector<HTMLElement>("#ns-msgs .ns-msg.bot");
    if (first)
      first.textContent = running
        ? prefix + "Follow the three steps below. You decide whether to sign and contact the banks."
        : chatActivity.getState().hinglish
          ? toHinglish(greeting)
          : greeting;
    // The Provider URL field shows the scripted demo router until a key brings its own;
    // the runtime then uses byok_router or the key's provider. Clear it, so the field
    // shows its neutral placeholder. This changes a value, not the runtime.
    const router = mount.querySelector<HTMLInputElement>("#ns-router");
    if (router && /\/demo-llm\/v1\/?$/.test(router.value)) router.value = "";
    return () => {
      inputbar?.removeEventListener("keydown", stop, true);
      inputbar?.removeEventListener("click", stop, true);
    };
  }, [status, locked, greeting, running]);

  useEffect(() => {
    if (running && demo) currentStep.current = demo.step;
  }, [running, demo]);
  useEffect(() => {
    chatActivity.setState({ demo: running });
  }, [running]);

  const demoControls = useRef<HTMLDivElement>(null);
  const startDemo = async () => {
    if (!gate?.locked || !demo || mode === "starting") return;
    if (!demoRouter.current) {
      setMode("failed");
      return;
    }
    setMode("starting");
    try {
      await startWorker();
      const settings = mountRef.current?.querySelector<HTMLDetailsElement>(".ns-settings");
      if (settings) settings.open = false;
      currentStep.current = 0;
      demo.start();
      gate.unlockForDemo();
      setMode("active");
      requestAnimationFrame(() =>
        demoControls.current?.querySelector<HTMLButtonElement>("[data-demo-step]")?.focus(),
      );
    } catch {
      setMode("failed");
    }
  };
  // During a scripted turn the launch button is disabled and the runtime
  // can move focus to the chat input. Return to the next available action.
  const stepFocus = useRef(false);
  useEffect(() => {
    if (busy || !running || !stepFocus.current) return;
    const frame = requestAnimationFrame(() => {
      stepFocus.current = false;
      const active = document.activeElement;
      if (active === document.body || active === mountRef.current?.querySelector("#ns-input"))
        demoControls.current
          ?.querySelector<HTMLButtonElement>("[data-demo-step], [data-demo-result]")
          ?.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [busy, running, demo?.step]);
  const sendStep = () => {
    const input = mountRef.current?.querySelector<HTMLInputElement>("#ns-input");
    const prompt = demo && steps[demo.step];
    if (!input || !prompt || busy) return;
    stepFocus.current = true;
    input.value = prompt;
    mountRef.current?.querySelector<HTMLButtonElement>("#ns-send")?.click();
  };
  const exitDemo = async () => {
    try {
      await removeDemo();
    } finally {
      location.reload();
    }
  };
  const openSettings = () => {
    const settings = mountRef.current?.querySelector<HTMLDetailsElement>(".ns-settings");
    if (!settings) return;
    settings.open = true;
    settings.scrollIntoView({ block: "nearest" });
    mountRef.current?.querySelector<HTMLInputElement>("#ns-key")?.focus();
  };

  return (
    <Panel
      title="Assistant"
      icon={MessagesSquare}
      actions={
        status === "ready" && (
          <>
            <Button
              size="sm"
              variant="ghost"
              icon={Activity}
              className="px-1"
              aria-label="Activity"
              title="Activity"
              aria-haspopup="dialog"
              aria-controls="assistant-activity"
              onClick={() =>
                mountRef.current
                  ?.querySelector<HTMLDialogElement>("#assistant-activity")
                  ?.showModal()
              }
            >
              <span className="max-[479px]:sr-only">Activity</span>
            </Button>
          </>
        )
      }
      badges={
        <>
          {" "}
          <ReplyLanguage />
          <span className="@max-[450px]:sr-only">
            {running ? (
              <Badge icon={Play} tone="info">
                Guided demo
              </Badge>
            ) : status === "ready" ? (
              <StatusBadge status={locked ? "needs_key" : "ready"} />
            ) : status === "failed" ? (
              <StatusBadge status="not_loaded" />
            ) : null}
          </span>
        </>
      }
      className={cn(
        "bb-assistant [&>header]:@container [&>header]:gap-x-1 [&>header]:px-3 [&>header>div]:gap-1",
        className,
      )}
      bodyClassName="p-0"
      busy={status === "loading"}
    >
      {running || (status === "ready" && locked) ? null : (
        <p
          id="assistant-status"
          role="status"
          className="border-b border-line px-4 py-3 text-sm text-muted"
        >
          {status === "loading"
            ? "Loading the assistant…"
            : status === "failed"
              ? "The assistant could not load. You can still use the page directly."
              : "Connected to this page. It asks before anything that cannot be undone, and before contacting a blood bank."}
        </p>
      )}
      <div
        className={cn("bb-agent", status === "failed" && "hidden")}
        data-key-gate={locked ? "locked" : "open"}
      >
        <TraceContext.Provider value={trace}>
          <FlowContext.Provider value={activityFlow}>
            <RuntimeMount mountRef={mountRef} />
          </FlowContext.Provider>
        </TraceContext.Provider>
      </div>
      {extrasHost && chatExtras && !locked ? createPortal(chatExtras, extrasHost) : null}
      {running && demo && (
        <div
          ref={demoControls}
          className="flex flex-col gap-2 border-t border-line bg-subtle px-4 py-3"
        >
          <ol aria-label="Guided demo progress" className="grid grid-cols-3 gap-2 text-xs">
            {["Draft", "Sign-off", "Bank replies"].map((label, i) => (
              <li
                key={label}
                aria-current={i === demo.step ? "step" : undefined}
                className={cn(
                  "flex items-center gap-1 border-t-2 pt-1",
                  i < demo.step
                    ? "border-available text-available"
                    : i === demo.step
                      ? "border-primary font-semibold"
                      : "border-line-strong text-muted",
                )}
              >
                {i < demo.step ? (
                  <>
                    <Icon icon={Check} />
                    <span className="sr-only">Completed </span>
                  </>
                ) : (
                  <span className="num">{i + 1}</span>
                )}
                {label}
              </li>
            ))}
          </ol>
          <p role="status" className="min-h-10 text-sm text-muted">
            {demo.step === 3
              ? "Demo complete. Compare the ranked replies. No hold was placed."
              : busy
                ? [
                    "Check the request in the assistant above.",
                    "Review the sign-off prompt before deciding.",
                    "Review each bank’s consent prompt above.",
                  ][demo.step]
                : [
                    steps[0],
                    "Review the draft before signing. You can still choose Keep editing.",
                    "Choose which banks to contact. You’ll see a consent prompt for each bank.",
                  ][demo.step]}
          </p>
          <div className="flex flex-wrap items-center justify-between gap-2">
            {demo.step < 3 && (
              <Button
                disabled={busy}
                variant="primary"
                size="sm"
                data-demo-step=""
                icon={demo.step === 0 ? ClipboardList : demo.step === 1 ? Signature : Warehouse}
                onClick={sendStep}
              >
                {["Draft request", "Sign off", "Ask banks"][demo.step]}
              </Button>
            )}
            {demo.step === 3 && !busy && (
              <Button
                variant="primary"
                size="sm"
                icon={ListOrdered}
                data-demo-result=""
                onClick={demo.showResult}
              >
                View comparison
              </Button>
            )}
            <Button variant="ghost" size="sm" icon={LogOut} onClick={exitDemo}>
              Exit demo
            </Button>
          </div>
        </div>
      )}
      {status === "ready" && locked ? (
        <div role="note" className="flex items-start gap-3 border-t border-line px-4 py-3">
          {/* The icon box is one text line tall, so the icon centres on the first line. */}
          <span className="flex h-5 items-center">
            <Icon icon={KeyRound} className="text-low" />
          </span>
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <p className="text-base font-medium">{KEY_PROMPT}</p>
            <p className="text-sm text-muted">
              It runs in this browser, and your key goes only to your AI provider.
            </p>
            {keyNote ? <p className="text-sm text-muted">{keyNote}</p> : null}
            <div className="mt-2 flex flex-wrap gap-2">
              <Button
                size="sm"
                variant={demo ? "secondary" : "primary"}
                icon={KeyRound}
                onClick={openSettings}
              >
                Add key
              </Button>
              {demo?.launcher &&
                createPortal(
                  <Button
                    variant="primary"
                    icon={Play}
                    className="min-h-10"
                    onClick={startDemo}
                    disabled={mode === "starting"}
                  >
                    {mode === "starting" ? "Starting…" : "Try the guided demo (no key needed)"}
                  </Button>,
                  demo.launcher,
                )}
            </div>
            {demo && (
              <p className="text-sm text-muted">
                The scripted demo uses a temporary desk. Exit reloads your saved request.
              </p>
            )}
            {mode === "failed" && (
              <p role="alert" className="text-sm text-urgent">
                The demo could not start. Enable service workers and try again.
              </p>
            )}
          </div>
        </div>
      ) : null}
    </Panel>
  );
}
