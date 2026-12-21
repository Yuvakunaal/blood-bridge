import { Toaster, TooltipProvider } from "@bb/ui";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { DEMO_WINDOW, receiveDemoSwitch } from "@bb/agent-kit";
import { BANKS, originOf } from "./sites.js";
import { App } from "./App.js";
import "./index.css";

const root = document.getElementById("root")!;
if (location.hash === DEMO_WINDOW && window.opener) {
  root.textContent = "Updating the Hillview injection demo…";
  receiveDemoSwitch(originOf(BANKS.find((bank) => bank.id === "hillview")!));
} else
  createRoot(root).render(
    <StrictMode>
      <TooltipProvider>
        <App />
        <Toaster />
      </TooltipProvider>
    </StrictMode>,
  );
