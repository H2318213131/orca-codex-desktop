import type { Call } from "./connection.ts";
import {
  checkedThread,
  directory,
  rememberDesktopSide,
  trackedDesktopSides,
  uuid,
  verify,
  nativeActivity,
  type LocalCodexThread,
} from "./threads.ts";
import { asRecord } from "./files.ts";
import { desktopCatalog } from "./catalog.ts";

export async function readBounded<T, R>(
  items: readonly T[],
  limit: number,
  deadline: number,
  read: (item: T, remainingMs: number) => Promise<R>,
  signal?: AbortSignal,
): Promise<(R | undefined)[]> {
  const results: (R | undefined)[] = Array.from({ length: items.length }, () => undefined);
  let next = 0;
  const worker = async (): Promise<void> => {
    for (let at = next++; at < items.length; at = next++) {
      const remainingMs = deadline - Date.now();
      if (signal?.aborted || remainingMs <= 0) {
        return;
      }
      results[at] = await read(items[at]!, remainingMs);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

type Candidate = { id: string; parent: string; persistent: boolean; title?: string };

export async function appendDesktopSides(
  home: string,
  call: Call,
  threads: LocalCodexThread[],
  pins: { id: string; parent: string; title: string }[],
) {
  const catalog = new Map(threads.map((t) => [t.id, t]));
  const candidates = new Map<string, Candidate>();
  for (const pin of pins) {
    candidates.set(pin.id, { ...pin, persistent: true });
  }
  // Orca's loaded-thread pagination, restricted to the active local host.
  let cursor: string | null = null;
  let remaining = 512;
  do {
    const page: Record<string, unknown> | null = await call("thread/loaded/list", {
      cursor,
      limit: remaining,
    }).catch(() => null);
    if (!page || !Array.isArray(page.data) || !page.data.length) break;
    for (const entry of Array.isArray(page.sides) ? page.sides : []) {
      const { id, parent } = asRecord(entry) ?? {};
      if (typeof id === "string" && typeof parent === "string" && !candidates.has(id))
        candidates.set(id, { id, parent, persistent: true });
    }
    remaining -= page.data.length;
    cursor = typeof page.nextCursor === "string" ? page.nextCursor : null;
  } while (cursor && remaining > 0);
  for (const side of trackedDesktopSides(home)) {
    if (!candidates.has(side.id)) {
      candidates.set(side.id, side);
    }
  }
  const owners = new Map<string, ReturnType<typeof verify>>();
  const rows = await readBounded(
    [...candidates.values()],
    4,
    Date.now() + 5000,
    async ({ id, parent, title, persistent }) => {
      const owner = catalog.get(parent);
      if (!owner || owner.archived || owner.sideParent || catalog.has(id) || !uuid.test(id)) {
        return undefined;
      }
      try {
        const check = owners.get(parent) ?? verify(home, parent, call);
        owners.set(parent, check);
        const { thread } = await check;
        const cwd = directory(thread?.cwd);
        const raw = asRecord(
          (await call("thread/read", { threadId: id, includeTurns: false })).thread,
        );
        if (
          !cwd ||
          !raw ||
          raw.forkedFromId !== parent ||
          (persistent ? raw.ephemeral || raw.attachedToThreadId !== parent : raw.ephemeral !== true)
        ) {
          return undefined;
        }
        const { status, updated } = checkedThread(
          { id, project: cwd, updated: owner.updated },
          raw,
        );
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
          activity: nativeActivity(status, null, updated),
        };
      } catch {
        return undefined;
      }
    },
  );
  for (const row of rows) {
    if (row) {
      threads.push(row);
    }
  }
}

export async function listSideChats(home: string, call: Call, id: string, cwd: string) {
  const catalog = await desktopCatalog(home);
  const source = catalog?.rows.find((row) => row.id === id);
  if (!catalog || !source || directory(source.project) !== directory(cwd)) {
    return null;
  }
  const layout = catalog.withProjects(await call("projects", {}));
  const group = layout?.place(source, source.native).group;
  if (!layout || !group || group === "other") {
    return null;
  }
  const path = directory(cwd);
  if (!path) {
    return null;
  }
  const list = await call("thread/list", {
    currentAccountOnly: true,
    attachedToThreadId: id,
    modelProviders: [],
    archived: false,
    limit: 50,
  });
  const pins = new Set(layout.pinnedSides.filter((t) => t.parent === id).map((t) => t.id));
  const sideChats: { id: string; title: string; pinned: boolean }[] = [];
  for (const item of Array.isArray(list.data) ? list.data : []) {
    const row = asRecord(item);
    if (
      !row ||
      typeof row.id !== "string" ||
      row.id === id ||
      row.ephemeral ||
      row.parentThreadId ||
      row.attachedToThreadId !== id ||
      (row.forkedFromId != null && row.forkedFromId !== id) ||
      directory(row.cwd) !== path ||
      row.archived ||
      asRecord(row.source)?.subAgent
    ) {
      continue;
    }
    rememberDesktopSide(row.id, {
      home: home,
      parent: id,
      cwd: path,
      persistent: true,
      tracked: true,
    });
    sideChats.push({
      id: row.id,
      pinned: pins.has(row.id),
      title: typeof row.name === "string" ? row.name : "",
    });
  }
  return sideChats;
}
