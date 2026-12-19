import { script } from "./bridge-script.js";
import { isDemoRequest, streamReply } from "./sse.js";
import { offScript } from "./protocol.js";

// The shared package compiles with DOM types, so declare only the worker APIs used.
interface WorkerScope {
  clients: { claim(): Promise<void> };
  skipWaiting(): Promise<void>;
  addEventListener(
    type: "activate" | "install",
    handler: (e: { waitUntil(p: Promise<void>): void }) => void,
  ): void;
  addEventListener(
    type: "fetch",
    handler: (e: { request: Request; respondWith(response: Promise<Response>): void }) => void,
  ): void;
}
const worker = globalThis as unknown as WorkerScope;
worker.addEventListener("install", (e) => e.waitUntil(worker.skipWaiting()));
worker.addEventListener("activate", (e) => e.waitUntil(worker.clients.claim()));
worker.addEventListener("fetch", (e) => {
  if (!isDemoRequest(e.request, location.origin)) return;
  e.respondWith(
    e.request
      .json()
      .then((body) => streamReply(script(body), body.messages.length))
      .catch(() => streamReply(offScript, 0)),
  );
});
