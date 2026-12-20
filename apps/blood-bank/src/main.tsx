import { Toaster, TooltipProvider } from "@bb/ui";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.js";
import { BANK } from "./sites.js";
import "./index.css";

document.documentElement.style.setProperty("--bank-accent", BANK.accent);
document.title = `${BANK.name} · Stock and holds`;

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <TooltipProvider>
      <App />
      <Toaster />
    </TooltipProvider>
  </StrictMode>,
);
