import { createHash } from "node:crypto";
import { appendFile, mkdir, readFile, realpath, stat, writeFile } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import * as z from "zod";
import { desktopReadingScope, type Call, type DesktopPeer } from "./connection.ts";
import { asRecord, unhandledCodexCommand } from "./files.ts";
import { directory, uuid, verify } from "./threads.ts";

type Config = {
  home: string;
  receipts: string;
  connect: () => Promise<DesktopPeer & { confirmReceipt?: () => Promise<boolean> }>;
  scope?: string;
};
type Create = { text: string; request: string } & (
  | { kind: "createProjectlessChat" }
  | { kind: "createChat"; id: string; revision: string }
);
const resultSchema = z.object({
  status: z.enum(["ok", "stale", "unavailable", "unknown", "busy", "invalid", "offline"]),
  threadId: z.uuid().optional(),
});
type Result = z.infer<typeof resultSchema>;
const projects = z.object({
  status: z.literal("ok"),
  rows: z.array(
    z.object({ id: z.string(), rootPaths: z.array(z.string()), revision: z.string().optional() }),
  ),
});
const pending = new Set<string>();
class DispatchDenied extends Error {}

export function writable(cfg: Config, allowed: () => Promise<boolean>, scope?: string): Config {
  return {
    ...cfg,
    scope,
    async connect() {
      const peer = await cfg.connect();
      let dispatched = false;
      async function current() {
        if (scope !== undefined) {
          const owner = await peer.call("projects", { readingScope: true, readingScopeOnly: true });
          if (desktopReadingScope(owner) !== scope) return false;
        }
        // A panel may have closed or lost permission while checking the current owner.
        return allowed();
      }
      return {
        close: peer.close,
        // A cached success bypasses the guarded write. Verify it on this connection too.
        confirmReceipt: async () => dispatched || current(),
        async call(method, params) {
          if (method === "thread/resume" || method === "turn/start" || method === "createChat") {
            if (!(await current())) throw new DispatchDenied();
            dispatched = method !== "thread/resume";
          }
          return peer.call(method, params);
        },
      };
    },
  };
}

function validInput(text: string) {
  return (
    typeof text === "string" &&
    !!text.trim() &&
    !text.includes("\0") &&
    text.length <= 8000 &&
    !text.trimStart().startsWith("/") &&
    !unhandledCodexCommand(text)
  );
}

// As in Orca's savedDelivery, missing and incomplete receipts have different meanings.
async function savedDelivery(file: string, digest: string): Promise<Result | null> {
  try {
    const [prior, result] = (await readFile(file, "utf8")).split("\n");
    if (!/^[a-f0-9]{64}$/.test(prior)) return { status: "unknown" };
    if (prior !== digest) return { status: "stale" };
    if (!result) return { status: "unknown" };
    const parsed = resultSchema.parse(JSON.parse(result));
    return parsed.status === "ok" && !parsed.threadId ? { status: "unknown" } : parsed;
  } catch (error) {
    return (error as NodeJS.ErrnoException)?.code === "ENOENT" ? null : { status: "unknown" };
  }
}

function deliveryDigest(cfg: Config, payload: unknown) {
  return createHash("sha256")
    .update(JSON.stringify([cfg.home, cfg.scope, payload]))
    .digest("hex");
}

async function recordOnce(
  file: string,
  digest: string,
  run: () => Promise<Result>,
): Promise<Result> {
  try {
    await writeFile(file, digest, { flag: "wx", mode: 0o600, flush: true });
  } catch (e) {
    if ((e as NodeJS.ErrnoException)?.code !== "EEXIST") throw e;
    return (await savedDelivery(file, digest)) ?? { status: "unknown" };
  }
  try {
    const result = await run();
    if (result.status === "ok" && !result.threadId) return { status: "unknown" };
    await appendFile(file, "\n" + JSON.stringify(result));
    return result;
  } catch (error) {
    return { status: error instanceof DispatchDenied ? "unavailable" : "unknown" };
  }
}

async function withTarget(
  cfg: Config,
  key: string,
  perform: (call: Call) => Promise<Result>,
): Promise<Result> {
  if (pending.has(key)) return { status: "busy" };
  pending.add(key);
  try {
    const peer = await cfg.connect();
    try {
      await mkdir(cfg.receipts, { recursive: true, mode: 0o700 });
      const result = await perform(peer.call);
      if (result.status === "ok" && peer.confirmReceipt && !(await peer.confirmReceipt()))
        return { status: "unknown" };
      return result;
    } finally {
      peer.close();
    }
  } catch {
    return { status: "unavailable" };
  } finally {
    pending.delete(key);
  }
}

export async function startChat(cfg: Config, action: Create): Promise<Result> {
  if (typeof action.request !== "string" || !uuid.test(action.request) || !validInput(action.text))
    return { status: "invalid" };
  const key = action.kind === "createChat" ? "project:" + action.id : "projectless";
  return withTarget(cfg, key, async (call) => {
    let root: string | undefined;
    if (action.kind === "createChat") {
      const { rows } = projects.parse(await call("projects", {}));
      const target = rows.find((row) => row.id === action.id);
      const path = target?.rootPaths[0];
      if (!path || !target?.revision || target.revision !== action.revision)
        return { status: "stale" };
      if (!isAbsolute(path) || !directory(path) || !(await stat(path)).isDirectory())
        return { status: "unavailable" };
      root = await realpath(path);
    }
    const file = join(cfg.receipts, "create-" + action.request.toLowerCase());
    return recordOnce(file, deliveryDigest(cfg, action), async () =>
      resultSchema.parse(await call("createChat", { ...action, root })),
    );
  });
}

export async function sendToIdle(
  cfg: Config,
  id: string,
  request: string,
  text: string,
  cwd: string,
): Promise<Result> {
  if (!uuid.test(id) || typeof request !== "string" || !uuid.test(request) || !validInput(text))
    return { status: "invalid" };
  const result = await withTarget(cfg, "thread:" + id, async (call) => {
    const verified = await verify(cfg.home, id, call);
    if (!cwd || directory(verified.thread?.cwd) !== cwd) return { status: "stale" };
    const file = join(cfg.receipts, request.toLowerCase());
    const digest = deliveryDigest(cfg, [id, cwd, text]);
    // Consult the receipt before a duplicate request can resume a suspended thread.
    const prior = await savedDelivery(file, digest);
    if (prior) return prior;
    let status = verified.status;
    if (status.type === "notLoaded") {
      status = verified.check(
        (await call("thread/resume", { threadId: id, excludeTurns: true })).thread,
      );
    }
    if (status.type !== "idle") return { status: "busy" };
    return recordOnce(file, digest, async () => {
      const turn = asRecord(
        (
          await call("turn/start", {
            threadId: id,
            clientUserMessageId: request,
            input: [{ type: "text", text, text_elements: [] }],
          })
        ).turn,
      );
      return typeof turn?.id === "string" && uuid.test(turn.id)
        ? { status: "ok", threadId: id }
        : { status: "unknown" };
    });
  });
  return result.status === "ok" && result.threadId !== id ? { status: "unknown" } : result;
}
