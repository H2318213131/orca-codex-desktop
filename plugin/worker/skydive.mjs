import { fileURLToPath } from "node:url";

const operations = new Set(["status", "connect", "open", "mute", "stop", "continue", "disable", "send"]);
function validCommand(value) {
  if (!value || typeof value !== "object" || Array.isArray(value) || !operations.has(value.op)) return false;
  const keys = Object.keys(value);
  if (value.op === "status") return keys.length === 1;
  if (typeof value.request !== "string" || !/^[a-zA-Z0-9-]{8,100}$/.test(value.request)) return false;
  if (value.op !== "send") return keys.length === 2;
  return keys.length === 3 && typeof value.text === "string" && value.text.trim().length > 0 &&
    value.text.length <= 4000 && !/[\0-\x09\x0b\x0c\x0e-\x1f\x7f]/.test(value.text);
}

async function createChannel() {
  const { default: api } = await import("../runtime/provider.cjs");
  const script = (file) => fileURLToPath(new URL("../scripts/native-codex/" + file, import.meta.url));
  return api.skydive(script("Connect-Skydive.ps1"), script("verify.ps1"));
}

// Worker lifetime, permission and panel cancellation are independent of Codex chat writes.
export function skydiveRequests(orca, create = createChannel) {
  let channel, loading, epoch = 0, closed = false;
  function revoke() {
    epoch++;
    channel?.revoke();
    loading = channel = undefined;
  }
  const subscription = orca.settings.onDidChange?.(({key}) => {
    if (key === "allowSkydive") revoke();
  });
  async function request(action, signal) {
    const start = epoch;
    const valid = () => !closed && !signal?.aborted && start === epoch;
    if (!valid()) return { error: "cancelled" };
    if (Object.keys(action).length !== 2 || !validCommand(action.command)) return { error: "invalid" };
    try {
      if ((await orca.settings.get("allowSkydive")) !== true || !valid()) return { error: "readOnly" };
      if (process.env.ORCA_CODEX_DESKTOP_ROOT) return { skydive: "native" };
      if (process.platform !== "win32" && create === createChannel) return { skydive: "unsupported" };
      if (!channel) {
        if (action.command.op !== "connect") return { skydive: "disconnected" };
        loading ??= create();
        const fresh = await loading;
        if (!valid()) return { error: "cancelled" };
        channel = fresh;
      }
      if (!valid() || (await orca.settings.get("allowSkydive")) !== true || !valid())
        return { error: "cancelled" };
      const text = await channel.call(action.command, valid);
      return valid() ? { skydive: text === "unknown" ? "unconfirmed" : text } : { error: "cancelled" };
    } catch {
      return { error: action.command.op === "status" ? "unsupported" : "unconfirmed" };
    }
  }
  return {
    request,
    dispose() {
      closed = true;
      revoke();
      if (typeof subscription === "function") subscription();
      else subscription?.dispose?.();
    }
  };
}
