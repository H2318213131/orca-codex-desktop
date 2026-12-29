import { isAbsolute, resolve } from "node:path";
import { desktopReadingScope, type Call } from "./connection.ts";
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
  unread?: boolean;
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
    thread.access ||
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
const sides = new Map<string, Side & { id: string }>();
const sideKey = (home: string, id: string) => JSON.stringify([home, id]);
export function trackedDesktopSides(home: string) {
  return Array.from(sides.values()).filter((side) => side.home === home && side.tracked);
}
export function desktopSide(home: string, id: string) {
  return sides.get(sideKey(home, id));
}
export function rememberDesktopSide(id: string, side: Side) {
  if (
    !uuid.test(id) ||
    !uuid.test(side.parent) ||
    side.parent === id ||
    desktopSide(side.home, side.parent)
  ) {
    throw unavailable();
  }
  const old = desktopSide(side.home, id);
  if (
    old &&
    (old.parent !== side.parent || old.cwd !== side.cwd || old.persistent !== side.persistent)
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
  sides.set(sideKey(side.home, id), { ...side, id });
}

export class DesktopScopeChanged extends Error {
  readonly code = "forbidden";
  readonly reason?: "unlisted";
  constructor(reason?: "unlisted") {
    super(unavailable().message);
    this.reason = reason;
  }
}

export const scopeOnly = { readingScope: true, readingScopeOnly: true };

export function checkScope(expected: string | undefined, result: Row | null) {
  if (result?.status !== "ok") throw unavailable();
  if (desktopReadingScope(result) !== expected) throw new DesktopScopeChanged();
}

// Older Desktop builds rely on verify() for each request and cannot authorize a live cursor.
export async function verifyReader(call: Call, scope?: string) {
  if (scope !== undefined) checkScope(scope, await call("projects", scopeOnly));
}

export function attached(row: Record<string, unknown>, parent: string, cwd: string) {
  return (
    typeof row.id === "string" &&
    uuid.test(row.id) &&
    row.id !== parent &&
    row.attachedToThreadId === parent &&
    (row.forkedFromId == null || row.forkedFromId === parent) &&
    !row.ephemeral &&
    !row.archived &&
    !row.access &&
    !row.parentThreadId &&
    !asRecord(row.source)?.subAgent &&
    directory(row.cwd) === cwd
  );
}

// A previous registration cannot grant access after an attachment has been removed.
export async function verifyAttachedSide(call: Call, id: string, parent: string, cwd: string) {
  const list = await call("thread/list", {
    currentAccountOnly: true,
    attachedToThreadId: parent,
    includedThreadIds: [id],
    modelProviders: [],
    archived: false,
    limit: 1,
  });
  if (!Array.isArray(list.data)) throw unavailable();
  const child = list.data.length === 1 ? asRecord(list.data[0]) : null;
  if (child?.id !== id || !attached(child, parent, cwd)) throw new DesktopScopeChanged();
}

// As in Orca's verified reader, a missing row differs from a failed lookup.
export async function verify(home: string, id: string, call: Call) {
  if (!uuid.test(id)) {
    throw unavailable();
  }
  const side = desktopSide(home, id);
  const owner = side?.parent ?? id;
  const [listed, catalog] = await Promise.all([
    call("thread/list", {
      currentAccountOnly: true,
      includedThreadIds: [owner],
      modelProviders: [],
      archived: false,
      limit: 1,
    }),
    desktopCatalog(home),
  ]);
  if (Array.isArray(listed.data) && !listed.data.length) throw new DesktopScopeChanged("unlisted");
  const row = Array.isArray(listed.data) ? asRecord(listed.data[0]) : null;
  if (!row || row.id !== owner || !catalog) {
    throw unavailable();
  }
  const current = catalog.rows.find((item) => item.id === owner);
  const cwd = directory(current?.project);
  if (
    !current ||
    !cwd ||
    row.access ||
    directory(row.cwd) !== cwd ||
    row.parentThreadId ||
    row.archived ||
    row.attachedToThreadId ||
    row.ephemeral ||
    asRecord(row.source)?.subAgent
  ) {
    throw new DesktopScopeChanged();
  }
  const check = (value: unknown) => {
    const thread = asRecord(value);
    if (!thread || thread.id !== id) throw unavailable();
    if (
      thread.access ||
      (!side && (thread.attachedToThreadId || thread.ephemeral)) ||
      (side &&
        (desktopSide(home, id) !== side ||
          side.cwd !== cwd ||
          thread.forkedFromId !== owner ||
          (side.persistent
            ? thread.attachedToThreadId !== owner || thread.ephemeral
            : thread.ephemeral !== true))) ||
      thread.parentThreadId ||
      thread.archived === true ||
      asRecord(thread.source)?.subAgent ||
      directory(thread.cwd) !== cwd
    ) {
      throw new DesktopScopeChanged();
    }
    const status = asRecord(thread.status);
    if (!status) {
      throw unavailable();
    }
    return status;
  };
  const [result] = await Promise.all([
    call("thread/read", { threadId: id, includeTurns: false }),
    side?.persistent ? verifyAttachedSide(call, id, owner, cwd) : undefined,
  ]);
  const thread = asRecord(result.thread);
  const status = check(thread);
  return { status, check, thread, indexed: current, withProjects: catalog.withProjects };
}

export function officialUnread(thread: unknown) {
  const read = asRecord(asRecord(thread)?.officialRead);
  return typeof read?.unread === "boolean" &&
    typeof read.revision === "string" &&
    uuid.test(read.revision)
    ? read.unread
    : undefined;
}

export async function lastTurn(call: Call, threadId: string) {
  const result = await call("thread/turns/list", {
    threadId,
    sortDirection: "desc",
    itemsView: "summary",
    limit: 1,
  });
  return Array.isArray(result.data) ? asRecord(result.data[0]) : null;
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

// The list keeps an unanswered question visible even after work resumes.
// Inside a chat use Orca's visibleCodexState semantics and keep live progress.
export function visibleActivity(status: Row, turn: Row | null, updated: number, list: boolean) {
  const activity = nativeActivity(status, turn, updated);
  const question = asRecord(turn?.question);
  if (
    activity.lifecycle &&
    (activity.state === "working" || activity.state === "done") &&
    typeof question?.id === "string" &&
    question.id &&
    (list || question.continued !== true)
  ) {
    activity.state = "waiting";
  }
  return activity;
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
