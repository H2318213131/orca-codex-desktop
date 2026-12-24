import { createHash } from "node:crypto";
import { appendFile, mkdir, readFile, realpath, stat, writeFile } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import * as z from "zod";
import type { Call, DesktopPeer } from "./connection.ts";
import { asRecord, unhandledCodexCommand } from "./files.ts";
import { directory, uuid, verify } from "./threads.ts";

type Config = { home: string; receipts: string; connect: () => Promise<DesktopPeer> };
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

// Preserve the original request receipt before dispatch. A lost reply is never retried.
async function recordOnce(
  file: string,
  payload: unknown,
  run: () => Promise<Result>,
): Promise<Result> {
  const digest = createHash("sha256").update(JSON.stringify(payload)).digest("hex");
  try {
    await writeFile(file, digest, { flag: "wx", mode: 0o600, flush: true });
  } catch (e) {
    if ((e as NodeJS.ErrnoException)?.code !== "EEXIST") throw e;
    const [prior, result] = (await readFile(file, "utf8")).split("\n");
    if (prior !== digest) return { status: "stale" };
    return result ? resultSchema.parse(JSON.parse(result)) : { status: "unknown" };
  }
  try {
    const result = await run();
    if (result.status === "ok" && !result.threadId) return { status: "unknown" };
    await appendFile(file, "\n" + JSON.stringify(result));
    return result;
  } catch {
    return { status: "unknown" };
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
      return await perform(peer.call);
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
  if (!uuid.test(action.request) || !validInput(action.text)) return { status: "invalid" };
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
    return recordOnce(join(cfg.receipts, "create-" + action.request), action, async () =>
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
  if (!uuid.test(id) || !uuid.test(request) || !validInput(text)) return { status: "invalid" };
  return withTarget(cfg, "thread:" + id, async (call) => {
    const verified = await verify(cfg.home, id, call);
    if (!cwd || directory(verified.thread?.cwd) !== cwd) return { status: "stale" };
    let status = verified.status;
    if (status.type === "notLoaded") {
      status = verified.check(
        (await call("thread/resume", { threadId: id, excludeTurns: true })).thread,
      );
    }
    if (status.type !== "idle") return { status: "busy" };
    return recordOnce(join(cfg.receipts, request), [id, text], async () => {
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
}
