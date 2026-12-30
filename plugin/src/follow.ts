import { plugin } from "orca";
import type { Change, Page, Reply } from "./protocol";

type End = "offline" | "revoked" | "unlisted" | "closed";

// A post can arrive during a read. Keep one trailing invalidation, never a queue of reads.
export function followChat(
  id: string,
  token: string,
  signal: AbortSignal,
  visible: () => boolean,
  onPage: (page: Page) => void,
  onReplies: (rows: Reply[]) => void,
  onEnd: (reason: End) => void,
) {
  const target = { id, token };
  let active = true;
  let dirty = false;
  let reading = false;
  function stop() {
    if (!active) return;
    active = false;
    subscription.dispose();
    if (!signal.aborted) {
      void plugin.request("desktop", { kind: "leave", ...target }).catch(() => {});
    }
  }
  function end(reason: End) {
    if (!active) return;
    stop();
    if (!signal.aborted) onEnd(reason);
  }
  async function refresh() {
    if (!active || !visible()) return;
    dirty = true;
    if (reading) return;
    reading = true;
    try {
      while (active && dirty && visible()) {
        dirty = false;
        const response = await plugin.request(
          "desktop",
          { kind: "refresh", ...target },
          {
            signal,
            timeoutMs: 60000,
          },
        );
        if (!active || !visible()) return;
        if ("messages" in response && response.token === token) onPage(response);
        else if ("error" in response && response.error === "revoked") end("revoked");
        else if ("error" in response && response.error === "unlisted") end("unlisted");
        else end("offline");
      }
    } catch {
      end("offline");
    } finally {
      reading = false;
    }
  }
  const subscription = plugin.on("desktop.changed", (change: Change) => {
    if (!active || change.token !== token || signal.aborted) return;
    if (change.revoked) return end("revoked");
    if (!visible()) return end("closed");
    if (change.streams?.length) onReplies(change.streams);
    if (change.dirty) void refresh();
  });
  async function follow() {
    try {
      while (active && visible()) {
        const response = await plugin.request(
          "desktop",
          { kind: "follow", ...target },
          {
            signal,
            timeoutMs: 120000,
          },
        );
        if (!active || signal.aborted) return;
        if ("live" in response) {
          if (response.live === "renew") continue;
          if (response.live === "identity") return end("revoked");
          if (response.live === "closed") return end(visible() ? "offline" : "closed");
        }
        return end("offline");
      }
    } catch {
      end("offline");
    }
  }
  void follow();
  return { stop, refresh };
}
