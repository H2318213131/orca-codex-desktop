import { createHash } from "node:crypto";
import * as z from "zod";
import { localCodexModels, modelChange, nextTurnSettings, resolveModelChange } from "./model.ts";
import { codexQuotaLines, desktopCodexQuota } from "./quota.ts";
import { checkScope, DesktopScopeChanged, desktopSide, verify, verifyReader } from "./threads.ts";
import type { Call, DesktopPeer } from "./connection.ts";

const permission = z.strictObject({
  revision: z.string().regex(/^[a-f0-9]{64}$/),
  busy: z.boolean(),
  active: z.boolean().optional(),
  current: z.string().max(108),
  choices: z.array(z.string().min(1).max(108)).max(1000),
});
const request = z.strictObject({
  kind: z.literal("configure"),
  id: z.uuid(),
  confirmed: z.literal(true),
  revision: z.string().regex(/^[a-f0-9]{64}$/),
  option: z.enum([
    "permission",
    "model",
    "effort",
    "serviceTier",
    "personality",
    "interactionMode",
    "rename",
    "pin",
    "attach",
  ]),
  value: z.string().min(1).max(256),
});
const mcp = z.strictObject({
  status: z.literal("ok"),
  servers: z
    .array(
      z.strictObject({
        name: z.string().min(1).max(128),
        tools: z.number().int().nonnegative().nullable(),
        error: z.boolean(),
      }),
    )
    .max(1000),
});

type Config = { home: string; connect: () => Promise<DesktopPeer> };
type Choice = { value: string; label: string };
type Control = { key: string; label: string; current: string; choices: Choice[] };
const str = (s: unknown) => (typeof s === "string" ? s : "");
const row = (value: string, label = value) => ({ value, label });

async function readOptions(home: string, id: string, call: Call, scope?: string) {
  // The pin lookup can establish the owner before reading any settings.
  const [{ thread, status }, project] = await Promise.all([
    verify(home, id, call),
    call("projects", { readingScope: true }).catch(() => null),
  ]);
  if (scope !== undefined || project?.status === "ok") checkScope(scope, project);
  if (!thread || thread.ephemeral || typeof thread.cwd !== "string") throw Error("unavailable");
  const side = desktopSide(home, id);
  if (side && !side.persistent) throw Error("unavailable");
  const target = { threadId: id, cwd: thread.cwd, parent: side?.parent };
  const [access, options] = await Promise.all([
    call("permissionOptions", target).catch(() => null),
    call("modelOptions", {
      threadId: id,
      currentModel: thread.model,
      modelProvider: thread.modelProvider,
      attachedToThreadId: side?.parent,
      refresh: true,
    }).catch(() => null),
  ]);
  const priv = permission.safeParse(access?.permission).data;
  const attach = access?.status === "ok" && access.needsAttach === true;
  const models = localCodexModels.safeParse(options?.models).data ?? [];
  const settings = nextTurnSettings.safeParse(options?.settings).data;
  const model = str(thread.model),
    effort = str(thread.effort);
  const current = models.find((m) => m.model === model);
  const controls: Control[] = [];
  const add = (key: string, label: string, selected: string | undefined, choices: Choice[]) => {
    if (selected && choices.length) controls.push({ key, label, current: selected, choices });
  };
  add(
    "model",
    "模型",
    model,
    models.map((m) => row(m.model, m.label)),
  );
  add("effort", "推理强度", effort, current?.efforts.map((e) => row(e)) ?? []);
  if (current?.tiers?.length)
    add("serviceTier", "速度", settings?.serviceTier, [
      row("default", "标准"),
      ...current.tiers.filter((t) => t.value !== "default").map((t) => row(t.value, t.label)),
    ]);
  if (current?.modes?.length)
    add(
      "interactionMode",
      "协作模式",
      settings?.interactionMode,
      current.modes.map((m) => row(m, m === "plan" ? "计划" : "默认")),
    );
  if (current?.supportsPersonality)
    add("personality", "回复风格", settings?.personality, [
      row("none", "默认"),
      row("friendly", "友好"),
      row("pragmatic", "务实"),
    ]);
  const pins = side ? project?.pinnedSides : project?.pinnedThreadIds;
  const pinned = Array.isArray(pins)
    ? pins.some((p) => (side ? p?.id === id && p?.parent === side.parent : p === id))
    : null;
  const title = str(thread.name);
  const revision = createHash("sha256")
    .update(
      JSON.stringify(
        priv?.active
          ? [id, thread.cwd, thread.attachedToThreadId, priv]
          : [
              id,
              thread.cwd,
              thread.updatedAt,
              thread.attachedToThreadId,
              title,
              priv,
              attach,
              pinned,
              model,
              effort,
              settings,
              controls,
            ],
      ),
    )
    .digest("hex");
  const fresh = await verify(home, id, call);
  const active =
    status.type === "active" && fresh.status.type === "active" && priv?.active === true;
  if (fresh.thread?.cwd !== thread.cwd || (!active && fresh.thread.updatedAt !== thread.updatedAt))
    throw Error("stale");
  const busy = status.type === "active" || fresh.status.type === "active" || priv?.busy === true;
  return {
    target,
    models,
    model,
    effort,
    title,
    menu: {
      revision,
      busy,
      attach,
      pinned,
      controls,
      name: title.slice(0, 60),
      permission: priv
        ? {
            current: priv.current,
            choices: priv.choices,
            active,
            busy: priv.busy || (busy && !active),
          }
        : undefined,
    },
    priv,
  };
}

export function sessionTools({ home, connect }: Config) {
  return {
    async inspect(id: string, section: string, scope?: string) {
      const peer = await connect();
      try {
        if (section === "options") {
          // The first turn can start before the chat appears in the current account index.
          const options = await readOptions(home, id, peer.call, scope).catch(async (error) => {
            if (!(error instanceof DesktopScopeChanged && error.reason === "unlisted")) throw error;
            await verifyReader(peer.call, scope);
            await new Promise((resolve) => setTimeout(resolve, 750));
            return readOptions(home, id, peer.call, scope);
          });
          await verifyReader(peer.call, scope);
          return { menu: options.menu };
        }
        const [before] = await Promise.all([
          verify(home, id, peer.call),
          verifyReader(peer.call, scope),
        ]);
        let lines: string[];
        if (section === "status") {
          const quota = await peer.call("desktopQuota", {});
          lines = codexQuotaLines(desktopCodexQuota.parse(quota), "zh-CN");
        } else if (section === "mcp") {
          const result = mcp.parse(await peer.call("mcpStatus", { threadId: id }));
          lines = result.servers.map(
            (s) =>
              s.name +
              " · " +
              (s.error ? "工具加载失败" : s.tools === null ? "工具状态未知" : s.tools + " 个工具"),
          );
        } else throw Error("invalid");
        const after = await verify(home, id, peer.call);
        await verifyReader(peer.call, scope);
        if (!before.thread || before.thread.cwd !== after.thread?.cwd) throw Error("stale");
        return { lines };
      } finally {
        peer.close();
      }
    },
    async configure(raw: unknown, allowed: () => Promise<boolean>, scope?: string) {
      const action = request.safeParse(raw).data;
      if (!action) return { status: "invalid" };
      const { id, option, value } = action;
      const peer = await connect();
      let attempted = false;
      try {
        const { menu, target, model, effort, title, priv, models } = await readOptions(
          home,
          id,
          peer.call,
          scope,
        );
        if (menu.revision !== action.revision) return { status: "stale" };
        if (menu.busy && (option !== "permission" || menu.permission?.busy !== false))
          return { status: "busy" };
        const write: Call = async (method, params) => {
          await verifyReader(peer.call, scope);
          if (!(await allowed())) return { status: "cancelled" };
          attempted = true;
          const result = await peer.call(method, params);
          await verifyReader(peer.call, scope);
          return (await allowed()) ? result : { status: "unknown" };
        };
        let result;
        if (option === "permission") {
          if (!priv || !priv.choices.includes(value) || priv.current === value)
            return { status: "stale" };
          result = await write("changePermission", {
            ...target,
            change: { value, revision: priv.revision, confirmed: true },
          });
        } else if (option === "attach") {
          if (!menu.attach || value !== "view") return { status: "invalid" };
          result = await write("permissionOptions", { ...target, attach: true });
          if (result.status === "ok" && !permission.safeParse(result.permission).success)
            return { status: "unavailable" };
        } else if (option === "pin") {
          if (menu.pinned === null || value !== String(!menu.pinned)) return { status: "stale" };
          result = await write("pin", {
            threadId: id,
            parent: target.parent,
            pinned: !menu.pinned,
            title: title || "Side chat",
          });
        } else if (option === "rename") {
          if (!value.trim() || value.trim().length > 60 || /[\0\r\n]/.test(value))
            return { status: "invalid" };
          result = await write("rename", { threadId: id, previous: title, title: value.trim() });
        } else {
          const control = menu.controls.find((c) => c.key === option);
          if (
            !control ||
            control.current === value ||
            !control.choices.some((c) => c.value === value)
          )
            return { status: "invalid" };
          const input = modelChange.safeParse({
            id,
            option,
            value,
            previousModel: model || null,
            previousEffort: effort || null,
            previousValue: control.current,
          }).data;
          const next = input && resolveModelChange(models, input);
          if (!next) return { status: "invalid" };
          result = await write("setModel", {
            threadId: id,
            previousModel: model || null,
            previousEffort: effort || null,
            previousValue: control.current,
            ...next,
          });
          if (result.ok === true) return { status: "ok" };
        }
        return { status: typeof result.status === "string" ? result.status : "unknown" };
      } catch (error) {
        if (error instanceof DesktopScopeChanged) throw error;
        return { status: attempted ? "unknown" : "unavailable" };
      } finally {
        peer.close();
      }
    },
  };
}
