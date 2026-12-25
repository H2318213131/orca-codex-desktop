import { fileURLToPath } from "node:url";
import { skydiveRequests } from "./skydive.mjs";
import { connectionController } from "./connection.mjs";

async function provider(home) {
  if (process.platform !== "win32") throw Error("unsupported");
  const { default: api } = await import("../runtime/provider.cjs");
  return api.desktop(
    fileURLToPath(new URL("../scripts/native-codex/verify.ps1", import.meta.url)),
    home,
  );
}

export function register(orca, create, helper, startup) {
  const sky = skydiveRequests(orca, helper);
  const link = startup?.(orca, async () => {
    const value = await orca.settings.get("codexHome");
    return (await create(typeof value === "string" ? value.trim() : "")).diagnose();
  });
  let service;
  let currentHome;
  let projects = new Map();
  let threads = new Set();
  let selected = null;
  let menuRevision = null;
  let busy = false;
  let closed = false;
  let epoch = 0;
  const change = orca.settings.onDidChange?.(({ key }) => {
    if (key === "autoStartCodex" || key === "codexHome") link?.changed(key);
    if (key === "allowSend" || key === "allowSessionChanges" || key === "codexHome") {
      epoch++;
      menuRevision = null;
    }
    if (key === "codexHome") {
      selected = null;
      projects.clear();
      threads.clear();
      service = undefined;
    }
  });
  orca.panels.handle("desktop", async (action, { signal } = {}) => {
    if (action?.kind === "skydive") return sky.request(action, signal);
    if (closed || busy || signal?.aborted) return { error: "busy" };
    if (action?.kind === "connect" && Object.keys(action).length !== 1) return { error: "invalid" };
    busy = true;
    const write = action?.kind === "send" || action?.kind === "create";
    const issued = epoch;
    let dispatched = false;
    try {
      const enabled = (await orca.settings.get("allowSend")) === true;
      if (write && !enabled) return { error: "readOnly" };
      if (closed || signal?.aborted) return { error: "cancelled" };
      const home = await orca.settings.get("codexHome");
      const requestedHome = typeof home === "string" ? home.trim() : "";
      if (currentHome !== requestedHome) {
        selected = menuRevision = null;
        projects.clear();
        threads.clear();
        service = undefined;
        currentHome = requestedHome;
      }
      service ??= await create(requestedHome);
      if (action?.kind === "diagnose")
        return { diagnostic: await (link?.check() ?? service.diagnose()) };
      if (action?.kind === "list" || action?.kind === "connect") {
        selected = menuRevision = null;
        const state = await (action.kind === "connect" ? link?.check("connect") : link?.pending());
        if (closed || signal?.aborted || issued !== epoch) return { error: "cancelled" };
        if (state && state !== "ready") return { diagnostic: state };
        const result = await service.catalog(await orca.settings.get("recentRange"));
        if (closed || signal?.aborted || issued !== epoch) return { error: "cancelled" };
        projects = new Map(result.projects.map((p) => [p.id, p]));
        threads = new Set(result.threads.map((t) => t.id));
        return {
          enabled,
          recentLabel: result.recentLabel,
          projects: result.projects.map(({ id, name }) => ({ id, name })),
          threads: result.threads,
        };
      }
      if (action?.kind !== "create" && !threads.has(action?.id)) return { error: "stale" };
      if (action.kind === "read") {
        selected = menuRevision = null;
        const result = await service.read(action.id);
        if (closed || signal?.aborted || issued !== epoch) return { error: "cancelled" };
        for (const side of result.sides) threads.add(side.id);
        selected = action.id;
        return { ...result, enabled };
      }
      if (action.kind === "inspect" || action.kind === "configure") {
        if (selected !== action.id || issued !== epoch) return { error: "stale" };
        const active = () =>
          !closed && !signal?.aborted && issued === epoch && selected === action.id;
        const allowed = async () => {
          const live = await orca.settings.get("codexHome");
          return (
            (typeof live === "string" ? live.trim() : "") === requestedHome &&
            (await orca.settings.get("allowSessionChanges")) === true &&
            active()
          );
        };
        if (action.kind === "inspect") {
          menuRevision = null;
          if (!["options", "mcp", "status"].includes(action.section)) return { error: "invalid" };
          const result = await service.inspect(selected, action.section);
          const canManage = await allowed();
          if (!active()) return { error: "cancelled" };
          menuRevision = canManage ? (result.menu?.revision ?? null) : null;
          return { ...result, canManage };
        }
        if (!(await allowed())) return { error: "settingsLocked" };
        if (!menuRevision || action.revision !== menuRevision || action.confirmed !== true)
          return { error: "stale" };
        menuRevision = null;
        dispatched = true;
        const result = await service.configure(action, allowed);
        if (!active()) return { error: "cancelled" };
        if (result.status !== "ok")
          return {
            error: ["busy", "stale", "invalid", "unavailable", "cancelled"].includes(result.status)
              ? result.status
              : "settingsUnknown",
          };
        return { updated: true };
      }
      if (
        !write ||
        typeof action.text !== "string" ||
        !action.text.trim() ||
        action.text.includes("\0") ||
        action.text.length > 8000 ||
        action.text.trimStart().startsWith("/")
      )
        return { error: "invalid" };
      const target = action.project === null ? null : projects.get(action.project);
      if (action.kind === "create" && target === undefined) return { error: "stale" };
      const allowed = async () => {
        const home = await orca.settings.get("codexHome");
        return (
          (typeof home === "string" ? home.trim() : "") === requestedHome &&
          (await orca.settings.get("allowSend")) === true &&
          !closed &&
          !signal?.aborted &&
          epoch === issued
        );
      };
      if (!(await allowed())) return { error: "cancelled" };
      menuRevision = null;
      dispatched = true;
      const result =
        action.kind === "create"
          ? await service.start(target, action.text, allowed)
          : await service.send(action.id, action.text, allowed);
      if (["busy", "stale", "invalid", "offline", "unavailable"].includes(result.status))
        return { error: result.status };
      if (result.status !== "ok" || !result.id) return { error: "unconfirmed" };
      if (!closed && issued === epoch) threads.add(result.id);
      return { id: result.id };
    } catch (error) {
      if (closed || signal?.aborted) return { error: "cancelled" };
      if (!dispatched && ["badHome", "unsupported"].includes(error?.message))
        return { error: error.message };
      if (link && !dispatched && ["list", "connect"].includes(action?.kind)) {
        const diagnostic = await link.check().catch(() => "unverified");
        return { diagnostic: diagnostic === "ready" ? "incompatible" : diagnostic };
      }
      return {
        error: dispatched
          ? action?.kind === "configure"
            ? "settingsUnknown"
            : "unconfirmed"
          : "offline",
      };
    } finally {
      busy = false;
    }
  });
  if (link) void link.check("startup").catch(() => {});
  return () => {
    closed = true;
    link?.dispose();
    if (typeof change === "function") change();
    else change?.dispose?.();
    sky.dispose();
    selected = menuRevision = null;
    threads.clear();
    projects.clear();
  };
}

let stop;
export default function activate(orca) {
  stop = register(orca, provider, undefined, connectionController);
}
export function deactivate() {
  stop?.();
  stop = undefined;
}
