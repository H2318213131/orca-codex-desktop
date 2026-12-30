import { randomUUID } from "node:crypto";
import { watchPanel } from "./watch.mjs";

const cancelled = { error: "cancelled" };
const stale = { error: "stale" };

// Authority, opaque history cursors and the live reader belong to the requesting panel.
export function panelSession(orca, panel) {
  let projects = new Map();
  let threads = new Set();
  let scope;
  let listed = false;
  let view;
  let menu;
  let posting = false;
  let epoch = 0;
  let visit = 0;
  let opening;
  let invalidated = false;
  const requests = new Map();

  function leave() {
    menu = null;
    const old = view;
    view = undefined;
    old?.controller.abort();
    old?.watch?.stop();
  }
  function invalidate() {
    epoch++;
    invalidated = true;
    listed = false;
    leave();
    scope = undefined;
    projects.clear();
    threads.clear();
    requests.clear();
  }
  function revoke() {
    const token = view?.watch?.token;
    invalidate();
    if (panel && token) orca.panels.post("desktop.changed", { token, revoked: true }, { panel });
  }
  function control(action, signal) {
    if (action.kind === "leave") {
      if (
        Number.isSafeInteger(action.visit) &&
        action.visit === opening?.visit &&
        action.id === opening.id
      ) {
        visit++;
        opening = undefined;
        leave();
      } else if (action.token && view?.id === action.id && view.watch?.token === action.token)
        leave();
      return { live: "closed" };
    }
    if (invalidated) return { live: "identity" };
    if (!view?.watch || view.id !== action.id || view.watch.token !== action.token)
      return { live: "closed" };
    return view.watch.listen(signal);
  }

  async function read(service, action, enabled, signal) {
    const issued = epoch;
    const { id } = action;
    if (!threads.has(id)) return stale;
    const opening = action.kind === "read";
    const older = action.kind === "older";
    if (opening) {
      view = { id, controller: new AbortController(), previous: new Map() };
    }
    const current = view;
    if (!current || current.id !== id) return stale;
    const cursor = older ? current.previous.get(action.before) : undefined;
    if (older && !cursor) return stale;
    if (!opening && (!current.verified || current.watch?.token !== action.token)) return stale;
    const controller = current.controller;
    const abort = () => {
      if (opening && current === view) leave();
    };
    const combined = signal ? AbortSignal.any([signal, controller.signal]) : controller.signal;
    signal?.addEventListener("abort", abort, { once: true });
    try {
      const result = await service.read(id, {
        signal: combined,
        readingScope: scope,
        expectedCwd: current.cwd,
        cursor,
        refresh: !opening && !older,
        pending: requests.has(id),
        async onVerified(owner, observe) {
          if (owner !== scope) {
            revoke();
            return;
          }
          if (!opening || !owner || !panel || !observe || !orca.panels.post || combined.aborted)
            return;
          current.watch = watchPanel(orca, panel, observe, () => {
            if (view === current) revoke();
          });
          await current.watch.ready;
        },
      });
      if (issued !== epoch && !combined.aborted && view === current)
        enabled = (await orca.settings.get("allowSend")) === true;
      if (invalidated) return { error: "revoked" };
      if (combined.aborted || view !== current) return cancelled;
      const { nextCursor, readingScope, deliveries, verifiedCwd, ...page } = result;
      if (scope !== readingScope || (older && !readingScope)) {
        revoke();
        return { error: "revoked" };
      }
      scope = readingScope;
      if (opening) {
        for (const side of page.sides) threads.add(side.id);
        current.cwd = verifiedCwd;
        current.verified = true;
        current.token = current.watch?.attach();
        if (!current.token) current.watch = undefined;
      }
      // Retain the current history position across independent live-tail updates.
      if (!older && current.first) current.previous.delete(current.first);
      let before;
      if (nextCursor && readingScope) {
        before = randomUUID();
        current.previous.set(before, nextCursor);
      }
      if (!older) current.first = before;
      else {
        for (const key of current.previous.keys()) {
          if (key !== current.first && key !== action.before && key !== before)
            current.previous.delete(key);
        }
      }
      const request = !older && requests.get(id);
      const receipt = request && deliveries?.[request];
      return {
        ...page,
        enabled,
        ...(before ? { before } : {}),
        ...(current.token ? { token: current.token } : {}),
        ...(receipt ? { receipt: { request, state: receipt } } : {}),
      };
    } catch (error) {
      if (invalidated) return { error: "revoked" };
      if (combined.aborted || view !== current) return cancelled;
      if (error?.code === "forbidden") {
        if (error.reason === "unlisted") {
          leave();
          return { error: "unlisted" };
        }
        revoke();
        return { error: "revoked" };
      }
      if (opening) leave();
      throw error;
    } finally {
      signal?.removeEventListener("abort", abort);
    }
  }

  async function request(service, action, enabled, signal, authorized, link) {
    const { kind, id } = action;
    const issued = epoch;
    const active = () => issued === epoch && !signal?.aborted;
    if (kind === "list" || kind === "connect") {
      const status = await (kind === "connect" ? link?.check("connect") : link?.pending());
      if (!active()) return cancelled;
      if (status && status !== "ready") return { diagnostic: status };
      const result = await service.catalog(await orca.settings.get("recentRange"), signal);
      if (!active()) return cancelled;
      const changed = invalidated || (listed && result.readingScope !== scope);
      if (changed) invalidate();
      invalidated = false;
      listed = true;
      scope = result.readingScope;
      projects = new Map(result.projects.map((p) => [p.id, p]));
      threads = new Set(result.threads.map((t) => t.id));
      return {
        enabled,
        ...(changed ? { reset: true } : {}),
        recentLabel: result.recentLabel,
        projects: result.projects.map(({ id, name }) => ({ id, name })),
        threads: result.threads,
      };
    }
    if (invalidated) return { error: "revoked" };
    if (!listed) return stale;
    if (kind === "read" || kind === "older" || kind === "refresh")
      return read(service, action, enabled, signal);
    const selected = view;
    if (kind !== "create" && (!selected?.verified || selected.id !== id)) return stale;
    const current = () => active() && selected === view;
    if (kind === "inspect" || kind === "configure") {
      const allowed = async () => (await authorized("allowSessionChanges")) && current();
      if (kind === "inspect") {
        menu = null;
        if (!["options", "mcp", "status"].includes(action.section)) return { error: "invalid" };
        const result = await service.inspect(id, action.section, scope);
        const canManage = await allowed();
        if (!current()) return cancelled;
        menu = canManage ? result.menu?.revision : null;
        return { ...result, canManage };
      }
      if (!(await allowed())) return { error: "settingsLocked" };
      if (!menu || action.revision !== menu || action.confirmed !== true) return stale;
      menu = null;
      const result = await service.configure(action, allowed, scope).catch((error) => {
        if (error?.code === "forbidden") throw error;
        return null;
      });
      if (!current()) return cancelled;
      if (result?.status === "ok") return { updated: true };
      return {
        error: ["busy", "stale", "invalid", "unavailable", "cancelled"].includes(result?.status)
          ? result.status
          : "settingsUnknown",
      };
    }
    if (kind !== "send" && kind !== "create") return { error: "invalid" };
    const { text, request } = action;
    if (
      typeof text !== "string" ||
      !text.trim() ||
      text.includes("\0") ||
      text.length > 8000 ||
      text.trimStart().startsWith("/") ||
      typeof request !== "string" ||
      !/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(request)
    )
      return { error: "invalid" };
    const target = action.project === null ? null : projects.get(action.project);
    if (kind === "create" && target === undefined) return stale;
    const allowed = async () => (await authorized("allowSend")) && current();
    if (posting) return { error: "busy" };
    posting = true;
    try {
      if (!(await allowed())) return cancelled;
      menu = null;
      if (kind === "send") requests.set(id, request);
      const result =
        kind === "create"
          ? await service.start(target, text, allowed, request, scope)
          : await service.send(id, text, allowed, request, scope, selected.cwd);
      if (!current()) return { error: "unconfirmed" };
      if (["busy", "stale", "invalid", "offline", "unavailable"].includes(result.status)) {
        if (id) requests.delete(id);
        return { error: result.status };
      }
      if (result.status !== "ok" || !result.id || (kind === "send" && result.id !== id))
        return { error: "unconfirmed" };
      threads.add(result.id);
      requests.delete(id);
      return { id: result.id };
    } catch {
      return { error: "unconfirmed" };
    } finally {
      posting = false;
    }
  }

  return {
    request,
    control,
    invalidate,
    revoke,
    get visit() {
      return visit;
    },
    navigate(action) {
      // Fence late settings, catalog and conversation reads before the first await.
      visit++;
      epoch++;
      leave();
      opening = action.kind === "read" ? { id: action.id, visit: action.visit } : undefined;
    },
    settingsChanged() {
      epoch++;
      menu = null;
    },
  };
}
