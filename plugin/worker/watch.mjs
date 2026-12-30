import { randomUUID } from "node:crypto";

// Orca's 200 posts per 10 seconds are shared by all open panels of the plugin.
let readers = 0;

// A panel request's signal is the host's close notification. Renew that request
// before its 120s deadline without replacing the Desktop listener or rereading.
export function watchPanel(orca, panel, observe, onIdentity) {
  const token = randomUUID();
  const controller = new AbortController();
  const ready = Promise.withResolvers();
  let ended;
  let waiting;
  let expiry;
  let buffered;
  let flush;
  let lastPost = -Infinity;
  readers++;

  function stop(reason = "closed") {
    if (ended) return;
    ended = reason;
    readers--;
    clearTimeout(expiry);
    clearTimeout(flush);
    buffered = undefined;
    controller.abort();
    ready.resolve(false);
    waiting?.(reason);
    if (reason === "identity") onIdentity();
  }
  function arm() {
    clearTimeout(expiry);
    expiry = setTimeout(stop, 15000);
    expiry.unref?.();
  }
  function post(update) {
    if (ended) return;
    buffered = { ...update, dirty: !!(buffered?.dirty || update.dirty) };
    deliver();
  }
  function deliver() {
    if (!waiting || ended || !buffered || flush) return;
    const delay = lastPost + readers * 65 - performance.now();
    if (delay > 0) {
      flush = setTimeout(() => {
        flush = undefined;
        deliver();
      }, Math.ceil(delay));
      flush.unref?.();
      return;
    }
    // Posts are limited to 256 KiB. A large escaped frame falls back to a verified read.
    const payload = { token, ...buffered };
    buffered = undefined;
    lastPost = performance.now();
    const event =
      Buffer.byteLength(JSON.stringify(payload)) < 250 * 1024 ? payload : { token, dirty: true };
    orca.panels.post("desktop.changed", event, { panel });
  }
  function receive(change) {
    if (ended) return;
    if (change.kind === "ready") {
      ready.resolve(true);
      if (change.streams?.length) post({ streams: change.streams });
      return;
    }
    if (change.queueOnly) return;
    post({
      dirty: !change.incremental,
      ...(change.streams?.length ? { streams: change.streams } : {}),
    });
  }
  async function start() {
    try {
      stop(await observe(controller.signal, receive));
    } catch {
      stop("disconnected");
    }
  }
  function listen(signal) {
    if (ended) return { live: ended };
    if (waiting || signal?.aborted) return { live: "closed" };
    clearTimeout(expiry);
    return new Promise((resolve) => {
      const cancel = () => stop();
      const renew = setTimeout(() => {
        arm();
        waiting?.("renew");
      }, 100000);
      renew.unref?.();
      waiting = (live) => {
        clearTimeout(renew);
        signal?.removeEventListener("abort", cancel);
        waiting = undefined;
        resolve({ live });
      };
      signal?.addEventListener("abort", cancel, { once: true });
      deliver();
    });
  }

  void start();
  return {
    token,
    stop,
    listen,
    ready: ready.promise,
    attach() {
      if (ended) return;
      arm();
      return token;
    },
  };
}
