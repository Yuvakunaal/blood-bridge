import { breakUntil, DEMO_KEY, DEMO_NOTE, DEMO_WINDOW } from "@bb/agent-kit";
import { useEffect, useState } from "react";
import { DESK, originOf } from "../sites.js";

export function BreakDemo() {
  const [until, setUntil] = useState(breakUntil);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(false);
  useEffect(() => {
    const update = () => setUntil(breakUntil());
    window.addEventListener("storage", update);
    const timer = until ? window.setTimeout(update, until - Date.now() + 1) : undefined;
    return () => {
      window.removeEventListener("storage", update);
      window.clearTimeout(timer);
    };
  }, [until]);

  function toggle() {
    const origin = originOf(DESK);
    const popup = window.open(origin + "/" + DEMO_WINDOW, "_blank", "popup,width=380,height=220");
    if (!popup) return setError(true);
    setPending(true);
    setError(false);
    const finish = (ok: boolean) => {
      clearTimeout(timer);
      window.removeEventListener("message", receive);
      popup.close();
      setPending(false);
      setError(!ok);
    };
    const receive = (event: MessageEvent) => {
      if (event.origin !== origin || event.source !== popup) return;
      if (event.data === "break-ready") {
        popup.postMessage(until ? "break-off" : DEMO_NOTE, origin);
        return;
      }
      const value = event.data?.breakUntil;
      if (!Number.isSafeInteger(value)) return finish(false);
      setUntil(value);
      try {
        localStorage.setItem(DEMO_KEY, String(value));
      } catch {
        // This tab can still show the acknowledged setting.
      }
      finish(true);
    };
    const timer = window.setTimeout(() => finish(false), 10000);
    window.addEventListener("message", receive);
  }

  return (
    <section className="rounded-md border border-line p-3 text-sm">
      <label className="flex min-h-10 items-center gap-2 font-semibold">
        <input
          type="checkbox"
          role="switch"
          checked={!!until}
          disabled={pending}
          onChange={toggle}
        />
        Break it · Injection demo
      </label>
      <p className="text-muted" role="status">
        {pending
          ? "Updating Blood Bridge…"
          : until
            ? "On for up to 15 minutes. Select Ask banks in Blood Bridge, then open Activity to see what was blocked."
            : "Add a fake instruction to Hillview’s stock reply in this browser. A Blood Bridge window opens briefly to save the setting."}
      </p>
      {error && <p role="alert">Could not sync. Allow pop-ups and site storage, then try again.</p>}
    </section>
  );
}
