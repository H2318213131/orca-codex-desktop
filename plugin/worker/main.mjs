import { fileURLToPath } from "node:url";
import { skydiveRequests } from "./skydive.mjs";
import { connectionController } from "./connection.mjs";
import { panelSession } from "./session.mjs";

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
  const sessions = new Map();
  const readHome = async () => {
    const home = await orca.settings.get("codexHome");
    return typeof home === "string" ? home.trim() : "";
  };
  let service;
  let currentHome;
  let closed = false;
  let epoch = 0;

  function reset() {
    for (const session of sessions.values()) session.invalidate();
    sessions.clear();
    service?.then(
      (client) => client.dispose?.(),
      () => {},
    );
    service = undefined;
    currentHome = undefined;
  }
  function getService(home) {
    if (currentHome !== home) {
      if (currentHome !== undefined) reset();
      currentHome = home;
    }
    if (!service) {
      const opening = Promise.resolve(create(home));
      service = opening;
      void opening.catch(() => {
        if (service === opening) service = undefined;
      });
    }
    return service;
  }
  function sessionFor(key) {
    if (!sessions.has(key)) {
      // Orca can close an idle list without a pending panel request.
      if (sessions.size >= 32) {
        const first = sessions.keys().next().value;
        sessions.get(first).invalidate();
        sessions.delete(first);
      }
      sessions.set(key, panelSession(orca, key));
    }
    return sessions.get(key);
  }
  const link = startup?.(orca, async () => {
    const home = await readHome();
    if (closed) return "cancelled";
    return (await getService(home)).diagnose();
  });
  const change = orca.settings.onDidChange?.(({ key }) => {
    if (key === "autoStartCodex" || key === "codexHome") link?.changed(key);
    if (key === "allowSend" || key === "allowSessionChanges" || key === "codexHome") {
      epoch++;
      for (const session of sessions.values()) session.settingsChanged();
    }
    if (key === "codexHome") reset();
  });

  const handler = orca.panels.handle("desktop", async (action, { panel, signal } = {}) => {
    if (closed || signal?.aborted) return { error: "cancelled" };
    const kind = action?.kind;
    if (kind === "skydive") return sky.request(action, signal);
    if (!kind || (kind === "connect" && Object.keys(action).length !== 1))
      return { error: "invalid" };
    const key = panel?.id;
    if (kind === "follow" || kind === "leave")
      return sessions.get(key)?.control(action, signal) ?? { live: "closed" };
    const listing = kind === "list" || kind === "connect";
    const session = sessionFor(key);
    if (listing || kind === "read") session.navigate(action);
    const issued = epoch;
    const visit = session.visit;
    const current = () =>
      !closed && !signal?.aborted && issued === epoch && session.visit === visit;
    try {
      const [home, permission] = await Promise.all([readHome(), orca.settings.get("allowSend")]);
      if (!current()) return { error: "cancelled" };
      const enabled = permission === true;
      if ((kind === "send" || kind === "create") && !enabled) return { error: "readOnly" };
      const client = await getService(home);
      if (!current() || currentHome !== home) return { error: "cancelled" };
      if (kind === "diagnose") return { diagnostic: await (link?.check() ?? client.diagnose()) };
      if (sessions.get(key) !== session) return { error: "stale" };
      const authorized = async (setting) =>
        (await readHome()) === home &&
        (await orca.settings.get(setting)) === true &&
        sessions.get(key) === session &&
        current();
      const result = await session.request(client, action, enabled, signal, authorized, link);
      // Advanced IPC preserves undefined fields, but the panel bridge accepts JSON only.
      return JSON.parse(JSON.stringify(result));
    } catch (error) {
      if (!current()) return { error: "cancelled" };
      if (error?.code === "forbidden") {
        sessions.get(key)?.revoke();
        return { error: "revoked" };
      }
      if (["badHome", "unsupported"].includes(error?.message)) return { error: error.message };
      if (link && listing) {
        const diagnostic = await link.check().catch(() => "unverified");
        return { diagnostic: diagnostic === "ready" ? "incompatible" : diagnostic };
      }
      return { error: "offline" };
    }
  });
  if (link) void link.check("startup").catch(() => {});
  return () => {
    closed = true;
    link?.dispose();
    handler?.dispose?.();
    if (typeof change === "function") change();
    else change?.dispose?.();
    sky.dispose();
    reset();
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
