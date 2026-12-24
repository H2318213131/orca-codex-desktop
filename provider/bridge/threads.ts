import { isAbsolute, resolve } from "node:path";
import type { Call } from "./connection.ts";
import { asRecord, unavailable } from "./files.ts";
import { desktopCatalog } from "./catalog.ts";

export type LocalCodexProject = { id: string; name: string; root: string; merged?: boolean };
type Row = Record<string, unknown>;
export type LocalCodexActivity = {
  state:
    | "working"
    | "waiting"
    | "permission"
    | "idle"
    | "failed"
    | "done"
    | "interrupted"
    | "unconfirmed";
  at: number;
  lifecycle?: { state: string; turnId: string; timestamp: number };
};
export type LocalCodexThread = {
  id: string;
  title: string;
  project: string;
  updated: number;
  archived: boolean;
  group?: string;
  pinned?: boolean;
  sideParent?: string;
  order?: number;
  activity?: LocalCodexActivity;
};

export const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
export function directory(value: unknown) {
  if (typeof value !== "string" || !isAbsolute(value)) {
    return null;
  }
  const path = resolve(value.replace(/^\\\\\?\\/, ""));
  return process.platform === "win32" ? path.toLowerCase() : path;
}
type Thread = { id: string; project: string; updated: number };
export function checkedThread(row: Thread, value: unknown) {
  const thread = asRecord(value),
    status = asRecord(thread?.status);
  const cwd = directory(row.project);
  if (
    !cwd ||
    thread?.id !== row.id ||
    directory(thread.cwd) !== cwd ||
    thread.parentThreadId ||
    asRecord(thread.source)?.subAgent ||
    thread.archived === true ||
    !status
  ) {
    throw unavailable();
  }
  return {
    status,
    updated: typeof thread.updatedAt === "number" ? thread.updatedAt * 1000 : row.updated,
  };
}

type Side = { home: string; parent: string; cwd: string; persistent: boolean; tracked?: boolean };
const sides = new Map<string, Side>();
export function trackedDesktopSides(home: string) {
  return Array.from(sides, ([id, side]) => ({ id, ...side })).filter(
    (side) => side.home === home && side.tracked,
  );
}
export function desktopSide(home: string, id: string) {
  const side = sides.get(id);
  return side?.home === home ? side : undefined;
}
export function rememberDesktopSide(id: string, side: Side) {
  if (!uuid.test(id) || !uuid.test(side.parent) || side.parent === id || sides.has(side.parent)) {
    throw unavailable();
  }
  const old = sides.get(id);
  if (
    old &&
    (old.parent !== side.parent ||
      old.home !== side.home ||
      old.cwd !== side.cwd ||
      old.persistent !== side.persistent)
  ) {
    throw unavailable();
  }
  if (old) {
    if (side.tracked) {
      old.tracked = true;
    }
    return;
  }
  if (sides.size >= 256) {
    sides.delete(sides.keys().next().value!);
  }
  sides.set(id, side);
}
export async function verify(home: string, id: string, call: Call) {
  if (!uuid.test(id)) {
    throw unavailable();
  }
  const side = desktopSide(home, id);
  const owner = side?.parent ?? id;
  const listed = await call("thread/list", {
    currentAccountOnly: true,
    includedThreadIds: [owner],
    modelProviders: [],
    archived: false,
    limit: 1,
  });
  const row = Array.isArray(listed.data) ? asRecord(listed.data[0]) : null;
  if (!row || row.id !== owner || row.parentThreadId || asRecord(row.source)?.subAgent) {
    throw unavailable();
  }
  const current = (await desktopCatalog(home))?.rows.find((item) => item.id === owner);
  const cwd = directory(current?.project);
  if (!cwd || directory(row.cwd) !== cwd) {
    throw unavailable();
  }
  const check = (value: unknown) => {
    const thread = asRecord(value);
    if (
      !thread ||
      thread.id !== id ||
      (side &&
        (desktopSide(home, id) !== side ||
          side.cwd !== cwd ||
          thread.forkedFromId !== owner ||
          (side.persistent ? thread.attachedToThreadId !== owner : thread.ephemeral !== true))) ||
      thread.parentThreadId ||
      thread.archived === true ||
      asRecord(thread.source)?.subAgent ||
      directory(thread.cwd) !== cwd
    ) {
      throw unavailable();
    }
    const status = asRecord(thread.status);
    if (!status) {
      throw unavailable();
    }
    return status;
  };
  const thread = asRecord(
    (await call("thread/read", { threadId: id, includeTurns: false })).thread,
  );
  const status = check(thread);
  return { status, check, thread };
}

export function nativeActivity(status: Row, turn: Row | null, updated: number): LocalCodexActivity {
  const active = status.type === "active";
  const flags = Array.isArray(status.activeFlags) ? status.activeFlags : [];
  const turnId = typeof turn?.id === "string" ? turn.id : "";
  const timestamp = active ? turn?.startedAt : turn?.completedAt;
  const at = typeof timestamp === "number" ? timestamp * 1000 : updated;
  if (active) {
    const state = flags.includes("waitingOnApproval")
      ? "permission"
      : flags.includes("waitingOnUserInput")
        ? "waiting"
        : "working";
    return {
      state,
      at: state === "working" ? at : updated,
      ...(turnId && turn?.status === "inProgress"
        ? { lifecycle: { state: "working", turnId, timestamp: at } }
        : {}),
    };
  }
  if (status.type === "systemError" || turn?.status === "failed") {
    return { state: "failed", at };
  }
  if (turnId && (turn?.status === "completed" || turn?.status === "interrupted")) {
    const state = turn.status;
    return {
      state: state === "completed" ? "done" : "interrupted",
      at,
      lifecycle: { state, turnId, timestamp: at },
    };
  }
  return { state: status.type === "idle" ? "idle" : "unconfirmed", at: updated };
}

export const recentRanges = ["5", "10", "20", "50", "24h", "3d", "7d", "30d"] as const;
export type RecentRange = (typeof recentRanges)[number];
export const defaultRecentRange: RecentRange = "10";

export function recentRangeLabel(range: RecentRange, zh: boolean) {
  if (range === "24h") {
    return zh ? "最近 24 小时" : "Last 24 hours";
  }
  if (range.endsWith("d")) {
    const days = Number.parseInt(range, 10);
    return zh ? `最近 ${days} 天` : `Last ${days} days`;
  }
  return zh ? `最近 ${range} 条` : `Latest ${range} chats`;
}

function lastActivity(thread: LocalCodexThread) {
  return Math.max(thread.updated, thread.activity?.at ?? 0);
}

export function recentCodexThreads(
  threads: readonly LocalCodexThread[],
  range: RecentRange = defaultRecentRange,
  now = Date.now(),
) {
  const days = range === "24h" ? 1 : range.endsWith("d") ? Number.parseInt(range, 10) : 0;
  const cutoff = days ? now - days * 86400000 : -Infinity;
  const rows = threads
    .filter((row) => !row.pinned && !row.archived && lastActivity(row) >= cutoff)
    .sort((a, b) => lastActivity(b) - lastActivity(a) || a.id.localeCompare(b.id));
  return days ? rows : rows.slice(0, Number(range));
}

export function codexAgentTitle(row: { sideParent?: string; title: string }) {
  return row.sideParent ? `/btw · ${row.title}` : row.title;
}
