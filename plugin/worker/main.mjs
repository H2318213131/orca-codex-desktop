import { fileURLToPath } from "node:url";

async function provider(home) {
  if (process.platform !== "win32") throw Error("unsupported");
  const { default: api } = await import("../runtime/provider.cjs");
  return api.desktop(
    fileURLToPath(new URL("../scripts/native-codex/verify.ps1", import.meta.url)),
    home,
  );
}

export function register(orca, create) {
  let service;
  let currentHome;
  let projects = new Map();
  let threads = new Set();
  let busy = false;
  let closed = false;
  orca.panels.handle("desktop", async (action, { signal } = {}) => {
    if (closed || busy || signal?.aborted) return { error: "busy" };
    busy = true;
    const write = action?.kind === "send" || action?.kind === "create";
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
      if (action?.kind === "diagnose") return { diagnostic: await service.diagnose() };
      if (action?.kind === "list") {
        const result = await service.catalog(await orca.settings.get("recentRange"));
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
        for (const side of result.sides) threads.add(side.id);
        return { ...result, enabled };
      }
      if (
        !write ||
        typeof action.text !== "string" ||
        !action.text.trim() ||
        action.text.length > 8000 ||
        action.text.trimStart().startsWith("/")
      )
        return { error: "invalid" };
      const target = action.project === null ? null : projects.get(action.project);
      if (action.kind === "create" && target === undefined) return { error: "stale" };
      if (closed || signal?.aborted) return { error: "cancelled" };
      dispatched = true;
      const result =
        action.kind === "create"
          ? await service.start(target, action.text)
          : await service.send(action.id, action.text);
      if (result.status !== "ok" || !result.id)
        return { error: result.status === "busy" ? "busy" : "unconfirmed" };
      threads.add(result.id);
      return { id: result.id };
    } catch (error) {
      if (!dispatched && ["badHome", "unsupported"].includes(error?.message))
        return { error: error.message };
      return { error: dispatched ? "unconfirmed" : "offline" };
    } finally {
      busy = false;
    }
  });
  return () => {
    closed = true;
    threads.clear();
    projects.clear();
  };
}

let stop;
export default function activate(orca) {
  stop = register(orca, provider);
}
export function deactivate() {
  stop?.();
  stop = undefined;
}
