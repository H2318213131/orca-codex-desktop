import { randomUUID } from "node:crypto";
import * as z from "zod";
import { uuid } from "./threads.ts";

const stream = z.strictObject({
  turnId: z.uuid(),
  itemId: z.string().min(1).max(256),
  text: z.string().max(32768),
});
const streams = z
  .array(stream)
  .max(8)
  .refine((rows) => rows.reduce((sum, row) => sum + row.text.length, 0) <= 48000);
export type DesktopChange = {
  kind: "ready" | "change";
  incremental?: boolean;
  streams?: z.infer<typeof stream>[];
  queueOnly?: boolean;
};
export type Watch = (
  threadId: string,
  signal: AbortSignal,
  publish: (event: DesktopChange) => void | Promise<void>,
) => Promise<"closed" | "unsupported" | "disconnected" | "identity">;

type Cursor = { threadId: string; owner: string; version?: string; stop?: boolean };

// The caller verifies the selected thread before opening and before publishing to a panel.
// No Desktop notification, command, user input or unverified receipt crosses this boundary.
export function desktopWatcher(
  request: (cursor: Cursor, signal?: AbortSignal) => Promise<Record<string, unknown>>,
): Watch {
  return async (threadId, signal, publish) => {
    if (signal.aborted) return "closed";
    if (!uuid.test(threadId)) return "unsupported";
    const target = { threadId, owner: randomUUID() };
    let watching = true;
    const stop = () => {
      if (!watching) return;
      watching = false;
      void request({ ...target, stop: true }).catch(() => undefined);
    };
    signal.addEventListener("abort", stop, { once: true });
    try {
      let version: string | undefined;
      while (!signal.aborted) {
        const value = await request({ ...target, version }, signal).catch(() => null);
        if (signal.aborted) return "closed";
        if (!value) return version ? "disconnected" : "unsupported";
        if (value.status === "identity") return "identity";
        if (
          value.status !== "ok" ||
          typeof value.version !== "string" ||
          !value.version ||
          value.version.length > 96
        ) {
          return version ? "disconnected" : "unsupported";
        }
        if (value.version === version) continue; // Idle lease acknowledgement.
        const rows = streams.safeParse(value.streams);
        const event: DesktopChange = { kind: version ? "change" : "ready" };
        if (rows.success && rows.data.length) {
          event.streams = rows.data;
          if (version && value.incremental === true) event.incremental = true;
        }
        if (version && value.queueBase === version) event.queueOnly = true;
        // Do not advance this cursor past an in-flight authorization check.
        await publish(event);
        version = value.version;
      }
      return "closed";
    } finally {
      signal.removeEventListener("abort", stop);
      stop();
    }
  };
}
