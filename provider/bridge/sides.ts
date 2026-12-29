import type { Call } from "./connection.ts";
import {
  attached,
  checkedThread,
  directory,
  rememberDesktopSide,
  trackedDesktopSides,
  uuid,
  verify,
  verifyAttachedSide,
  lastTurn,
  visibleActivity,
  type LocalCodexThread,
} from "./threads.ts";
import { asRecord } from "./files.ts";

export async function readBounded<T, R>(
  items: readonly T[],
  limit: number,
  deadline: number,
  read: (item: T, remainingMs: number) => Promise<R>,
  signal?: AbortSignal,
): Promise<(R | undefined)[]> {
  const results: (R | undefined)[] = Array.from({ length: items.length }, () => undefined);
  const failures: unknown[] = [];
  let next = 0;
  const worker = async (): Promise<void> => {
    for (let at = next++; at < items.length; at = next++) {
      const remainingMs = deadline - Date.now();
      if (signal?.aborted || failures.length || remainingMs <= 0) {
        return;
      }
      try {
        results[at] = await read(items[at]!, remainingMs);
      } catch (error) {
        failures.push(error);
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  if (failures.length) throw failures[0];
  return results;
}

type Candidate = { id: string; parent?: string; persistent: boolean; title?: string };

export async function appendDesktopSides(
  home: string,
  call: Call,
  threads: LocalCodexThread[],
  pins: { id: string; parent: string; title: string }[],
  indexed: ReadonlySet<string>,
  signal?: AbortSignal,
) {
  const catalog = new Map(threads.map((t) => [t.id, t]));
  const candidates = new Map<string, Candidate>();
  for (const pin of pins) {
    candidates.set(pin.id, { ...pin, persistent: true });
  }
  for (const side of trackedDesktopSides(home)) {
    if (!candidates.has(side.id)) candidates.set(side.id, side);
  }
  // Orca's loaded-thread pagination, restricted to the active local host.
  const loaded = new Set<string>();
  const cursors = new Set<string | null>();
  let cursor: string | null = null;
  let remaining = 512;
  do {
    if (signal?.aborted || cursors.has(cursor)) break;
    cursors.add(cursor);
    const page: Record<string, unknown> | null = await call("thread/loaded/list", {
      cursor,
      limit: remaining,
    }).catch(() => null);
    if (!page || !Array.isArray(page.data) || !page.data.length || page.data.length > remaining)
      break;
    for (const id of page.data) {
      if (typeof id !== "string" || !uuid.test(id)) continue;
      loaded.add(id);
      if (!indexed.has(id) && !candidates.has(id)) candidates.set(id, { id, persistent: true });
    }
    remaining -= page.data.length;
    cursor = typeof page.nextCursor === "string" ? page.nextCursor : null;
  } while (cursor && remaining > 0);
  const read = async (threadId: string) =>
    asRecord((await call("thread/read", { threadId, includeTurns: false })).thread);
  const owners = new Map<string, ReturnType<typeof verify>>();
  const rows = await readBounded(
    [...candidates.values()],
    4,
    Date.now() + 5000,
    async ({ id, parent: known, title, persistent }) => {
      if (catalog.has(id) || !uuid.test(id)) return undefined;
      try {
        const candidate = known ? undefined : await read(id);
        const parent = known ?? candidate?.attachedToThreadId;
        if (
          typeof parent !== "string" ||
          (candidate &&
            (candidate.threadSource !== "user" ||
              candidate.forkedFromId !== parent ||
              candidate.id !== id ||
              candidate.access ||
              candidate.ephemeral))
        )
          return undefined;
        const owner = catalog.get(parent);
        if (!owner || owner.archived || owner.sideParent) return undefined;
        const check = owners.get(parent) ?? verify(home, parent, call);
        owners.set(parent, check);
        const { thread } = await check;
        const cwd = directory(thread?.cwd);
        if (!cwd || thread?.access || thread?.attachedToThreadId || thread?.ephemeral)
          return undefined;
        const raw = candidate ?? (await read(id));
        if (
          !raw ||
          raw.access ||
          raw.forkedFromId !== parent ||
          (persistent ? raw.ephemeral || raw.attachedToThreadId !== parent : raw.ephemeral !== true)
        ) {
          return undefined;
        }
        const { status, updated } = checkedThread(
          { id, project: cwd, updated: owner.updated },
          raw,
        );
        if (persistent) await verifyAttachedSide(call, id, parent, cwd);
        const turn = await lastTurn(call, id).catch(() => null);
        signal?.throwIfAborted();
        rememberDesktopSide(id, { home, parent, cwd, persistent, tracked: true });
        return {
          id,
          sideParent: parent,
          group: owner.group,
          project: owner.project,
          updated,
          title: title || (typeof raw.name === "string" && raw.name) || owner.title || "Side chat",
          pinned: title !== undefined,
          archived: false,
          activity: visibleActivity(status, turn, updated, true),
        };
      } catch {
        return undefined;
      }
    },
    signal,
  );
  // Verify known sides first but retain Desktop order independently of completion order.
  const byId = new Map(rows.map((row) => [row?.id, row]));
  for (const id of new Set([...pins.map((pin) => pin.id), ...loaded, ...candidates.keys()])) {
    const row = byId.get(id);
    if (row) {
      threads.push(row);
    }
  }
}

export function sideGroup(
  { indexed: source, withProjects }: Awaited<ReturnType<typeof verify>>,
  projects: unknown,
) {
  return withProjects(projects)?.place(source, source.native).group;
}

export async function listSideChats(
  call: Call,
  verified: Awaited<ReturnType<typeof verify>>,
  projects: unknown,
) {
  const { id, project } = verified.indexed;
  const path = directory(project);
  const group = sideGroup(verified, projects);
  if (!path || !group || group === "other") return null;
  const list = await call("thread/list", {
    currentAccountOnly: true,
    attachedToThreadId: id,
    modelProviders: [],
    archived: false,
    limit: 50,
  });
  const sideChats: { id: string; title: string }[] = [];
  for (const item of Array.isArray(list.data) ? list.data : []) {
    const row = asRecord(item);
    if (!row || typeof row.id !== "string" || !attached(row, id, path)) continue;
    sideChats.push({
      id: row.id,
      title: typeof row.name === "string" ? row.name : "",
    });
  }
  return sideChats.length ? { group, sideChats } : null;
}
