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
  let busy = false;
  let closed = false;
  let epoch = 0;
  const change = orca.settings.onDidChange?.(({ key }) => {
    if (key === "autoStartCodex" || key === "codexHome") link?.changed(key);
    if (key === "allowSend" || key === "codexHome") epoch++;
    if (key === "codexHome") {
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
        projects.clear();
        threads.clear();
        service = undefined;
        currentHome = requestedHome;
      }
      service ??= await create(requestedHome);
      if (action?.kind === "diagnose")
        return { diagnostic: await (link?.check() ?? service.diagnose()) };
      if (action?.kind === "list" || action?.kind === "connect") {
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
        const result = await service.read(action.id);
        if (closed || signal?.aborted || issued !== epoch) return { error: "cancelled" };
        for (const side of result.sides) threads.add(side.id);
        return { ...result, enabled };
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
      return { error: dispatched ? "unconfirmed" : "offline" };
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
