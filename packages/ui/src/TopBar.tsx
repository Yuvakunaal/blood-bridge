import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { PersonaSwitch, type PersonaOption } from "./PersonaSwitch.js";
import { SampleDataNotice } from "./SampleDataNotice.js";
import { ThemeSwitch } from "./ThemeSwitch.js";
import { Icon } from "./lib/icon.js";

export interface TopBarProps {
  siteName: string;
  siteIcon: LucideIcon;
  /** Who runs this site, such as the hospital or the bank's address. */
  context?: string;
  persona: string;
  personas: readonly PersonaOption[];
  onPersonaChange?: (value: string) => void;
  /** Extra controls, such as the guided demo button. */
  actions?: ReactNode;
}

/** The top bar every page has: site name, sample-data notice, theme, persona and switch. */
export function TopBar({
  siteName,
  siteIcon,
  context,
  persona,
  personas,
  onPersonaChange,
  actions,
}: TopBarProps) {
  return (
    <header className="border-b border-line bg-surface">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2">
          <Icon icon={siteIcon} className="text-urgent" />
          <span className="text-lg font-semibold">{siteName}</span>
          {context ? <span className="w-full text-sm text-muted sm:w-auto">{context}</span> : null}
        </div>
        <SampleDataNotice />
        <div className="ml-auto flex flex-wrap items-center gap-3">
          {actions}
          <ThemeSwitch />
          <PersonaSwitch
            value={persona}
            options={personas}
            {...(onPersonaChange ? { onChange: onPersonaChange } : {})}
          />
        </div>
      </div>
    </header>
  );
}
