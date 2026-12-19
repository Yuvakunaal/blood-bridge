const path = "/demo-sw.js";
function isDemo(worker: ServiceWorker | null) {
  return worker?.scriptURL === new URL(path, location.origin).href;
}

// Save and start reloads the page. Remove only our own registration when a
// previous demo document has gone away, including on a saved-key boot.
export async function removeDemo() {
  const workers = navigator.serviceWorker;
  if (!workers) return;
  const registration = await workers.getRegistration("/");
  if (
    registration &&
    isDemo(registration.active ?? registration.waiting ?? registration.installing)
  ) {
    await registration.unregister();
  }
}

export async function startWorker() {
  const workers = navigator.serviceWorker;
  if (!workers) throw new Error("This browser does not support service workers.");
  const registration = await workers.register(path, { scope: "/" });
  const stop = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const controlled = new Promise<void>((resolve) => {
      const check = () => {
        if (isDemo(workers.controller)) resolve();
      };
      workers.addEventListener("controllerchange", check, { signal: stop.signal });
      check();
    });
    await Promise.race([
      Promise.all([workers.ready, controlled]),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("The demo could not take control.")), 10000);
      }),
    ]);
  } catch (error) {
    await registration.unregister();
    throw error;
  } finally {
    stop.abort();
    clearTimeout(timer);
  }
}
