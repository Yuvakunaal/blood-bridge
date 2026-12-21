import type { ReactNode } from "react";
import { SampleDataNotice } from "./SampleDataNotice.js";
import { ThemeSwitch } from "./ThemeSwitch.js";

export interface TopBarProps {
  siteName: string;
  /** Who runs this site, such as the hospital or the bank's address. */
  context?: string;
  /** Extra controls, such as the guided demo button. */
  actions?: ReactNode;
}

/**
 * The top bar every page has: site name, who runs it, sample-data notice and theme. Each
 * site has one role (the hospital desk, the bank's staff page).
 */
export function TopBar({ siteName, context, actions }: TopBarProps) {
  return (
    <header className="border-b border-line bg-surface">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2">
          <img
            src="/favicon.svg"
            alt=""
            width={24}
            height={24}
            className="dark:rounded-sm dark:bg-white"
          />
          <span className="text-lg font-semibold">{siteName}</span>
          {context ? <span className="w-full text-sm text-muted sm:w-auto">{context}</span> : null}
        </div>
        <SampleDataNotice />
        <div className="ml-auto flex flex-wrap items-center gap-3">
          {actions}
          <ThemeSwitch />
        </div>
      </div>
    </header>
  );
}
