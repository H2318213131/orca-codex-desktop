import { atom, read, set, Stack, Row, Card, Text, Button, Select, Input, Collapsible } from "orca";
import type { Action, Configure, Section, SessionMenu, Chat } from "./protocol";

type View = {
  id: string;
  canManage: boolean;
  menu?: SessionMenu;
  section?: Section;
  lines?: string[];
};
type Picked = { option: Configure["option"]; value: string; label: string; warning?: string };
const view = atom<View | null>(null);
const pick = atom<Picked | null>(null);
const rename = atom("");
export function showSessionView(detail: View | null) {
  set(pick, null);
  set(rename, detail?.menu?.name ?? "");
  set(view, detail);
}
function label(value: string) {
  if (value.startsWith("profile:")) return "配置 · " + value.slice(8);
  return (
    (
      {
        "read-only": "只读",
        workspace: "默认权限",
        review: "自动审查",
        "full-access": "完全访问",
        custom: "自定义",
      } as Record<string, string>
    )[value] ?? "未识别"
  );
}
function warning(value: string) {
  switch (value) {
    case "full-access":
      return "Codex 可以读写电脑上的文件、运行命令并联网，无需逐次询问。";
    case "review":
      return "Codex 将代你审查操作请求，部分操作可能无需你确认。";
    case "read-only":
      return "修改文件或越出只读范围前需申请。";
    case "workspace":
      return "允许编辑工作区文件。外部文件和网络访问遵循项目策略。";
    default:
      return "采用官方的自定义权限，请先在 Codex 中核对该配置的文件、命令和网络权限。";
  }
}
type Props = { chat: Chat; busy: boolean; run: (action: Action) => Promise<void> };
export function SessionControls({ chat, busy, run }: Props) {
  const selected = read(view);
  const detail = selected?.id === chat.id ? selected : null;
  const menu = detail?.menu;
  const name = read(rename),
    pending = read(pick);
  const readSection = (section: Section) => run({ kind: "inspect", id: chat.id, section });
  const locked = busy || !detail?.canManage || !!menu?.busy;
  const perm = menu?.permission;
  const permissionLocked = busy || !detail?.canManage || !perm || !!perm.busy || (!!menu?.busy && !perm.active);
  const choose = (input: Picked) => {
    if (input.option === "permission" ? !permissionLocked : !locked) set(pick, input);
  };
  return (
    <Stack gap="sm">
      <Row wrap gap="xs">
        <Button
          size="sm"
          variant="outline"
          disabled={busy}
          onPress={() => void readSection("options")}
        >
          会话设置
        </Button>
        <Button
          size="sm"
          variant="outline"
          disabled={busy}
          onPress={() => void readSection("status")}
        >
          状态与额度
        </Button>
        <Button size="sm" variant="outline" disabled={busy} onPress={() => void readSection("mcp")}>
          MCP
        </Button>
        {detail ? (
          <Button size="sm" variant="ghost" disabled={busy} onPress={() => showSessionView(null)}>
            收起
          </Button>
        ) : null}
      </Row>
      {detail?.lines ? (
        <Card title={detail.section === "mcp" ? "MCP 服务器" : "会话状态"}>
          <Stack gap="xs">
            {detail.section === "status" ? (
              <Text size="xs" muted>
                {"会话编号 · " + chat.id}
              </Text>
            ) : null}
            {detail.lines.length ? (
              detail.lines.map((s, i) => (
                <Text key={String(i)} size="sm">
                  {s}
                </Text>
              ))
            ) : (
              <Text muted>{detail.section === "mcp" ? "未列出 MCP 服务器" : "未返回额度窗口"}</Text>
            )}
          </Stack>
        </Card>
      ) : null}
      {menu ? (
        <Card title="当前会话">
          <Stack gap="sm">
            {!detail?.canManage ? (
              <Text size="sm" muted>
                在插件设置中打开「允许手动更改会话设置」，再重新读取。
              </Text>
            ) : menu.busy ? (
              <Text muted size="sm">
                {perm?.active && !permissionLocked ? "本轮可能只更新审查方式，文件和命令权限从下一轮生效。" : "会话有待处理的请求，稍后请重新读取。"}
              </Text>
            ) : null}
            {pending && !(pending.option === "permission" ? permissionLocked : locked) ? (
              <Stack gap="sm">
                <Text>{pending.label}</Text>
                <Text size="sm" tone={pending.warning ? "warning" : "neutral"}>
                  {pending.warning ?? "更改只对当前会话生效，并同步到 Codex Desktop。"}
                </Text>
                <Row gap="sm" wrap>
                  <Button variant="ghost" onPress={() => set(pick, null)}>
                    取消
                  </Button>
                  <Button
                    tone={pending.warning ? "danger" : "accent"}
                    onPress={() =>
                      void run({
                        kind: "configure",
                        id: chat.id,
                        revision: menu.revision,
                        confirmed: true,
                        option: pending.option,
                        value: pending.value,
                      })
                    }
                  >
                    确认更改
                  </Button>
                </Row>
              </Stack>
            ) : (
              <Stack gap="sm">
                {perm ? (
                  <Stack gap="xs">
                    <Text tone={perm.current === "full-access" ? "warning" : "neutral"}>
                      {"当前权限 · " + label(perm.current)}
                    </Text>
                    {perm.choices.length ? (
                      <Select
                        label="权限"
                        value={perm.current}
                        disabled={permissionLocked}
                        options={[...new Set([perm.current, ...perm.choices])].map((v) => ({
                          value: v,
                          label: label(v),
                        }))}
                        onChange={(v) => {
                          if (v !== perm.current && perm.choices.includes(v))
                            choose({
                              option: "permission",
                              value: v,
                              label: "切换至「" + label(v) + "」？",
                              warning: warning(v),
                            });
                        }}
                      />
                    ) : null}
                  </Stack>
                ) : menu.attach ? (
                  <Button
                    variant="outline"
                    disabled={locked}
                    onPress={() =>
                      choose({
                        option: "attach",
                        value: "view",
                        label: "重新连接此会话并载入权限？",
                      })
                    }
                  >
                    载入权限
                  </Button>
                ) : (
                  <Text muted>暂时无法核实会话权限。</Text>
                )}
                {menu.controls.map((c) => (
                  <Select
                    key={c.key}
                    label={c.label}
                    value={c.current}
                    disabled={locked || !c.choices.some((v) => v.value !== c.current)}
                    options={
                      c.choices.some((v) => v.value === c.current)
                        ? c.choices
                        : [{ value: c.current, label: c.current }, ...c.choices]
                    }
                    onChange={(v) => {
                      const next = c.choices.find((choice) => choice.value === v);
                      if (next && next.value !== c.current)
                        choose({
                          option: c.key,
                          value: v,
                          label: c.label + " · " + next.label,
                          ...(c.key === "serviceTier" && v !== "default"
                            ? { warning: "更快的速度可能消耗更多额度。" }
                            : {}),
                        });
                    }}
                  />
                ))}
                <Row wrap gap="xs">
                  {menu.pinned !== null ? (
                    <Button
                      variant="outline"
                      disabled={locked}
                      onPress={() =>
                        choose({
                          option: "pin",
                          value: String(!menu.pinned),
                          label: menu.pinned ? "取消置顶此会话？" : "将此会话置顶？",
                        })
                      }
                    >
                      {menu.pinned ? "取消置顶" : "置顶"}
                    </Button>
                  ) : null}
                  <Button
                    variant="ghost"
                    disabled={busy}
                    onPress={() => void readSection("options")}
                  >
                    重新读取
                  </Button>
                </Row>
                <Collapsible title="重命名">
                  <Input
                    label="会话标题"
                    value={name}
                    disabled={locked}
                    maxLength={60}
                    onChange={(v) => set(rename, v)}
                  />
                  <Button
                    variant="outline"
                    disabled={locked || !name.trim() || name.trim() === menu.name}
                    onPress={() =>
                      choose({
                        option: "rename",
                        value: name.trim(),
                        label: "更名为「" + name.trim() + "」？",
                      })
                    }
                  >
                    更改标题
                  </Button>
                </Collapsible>
              </Stack>
            )}
          </Stack>
        </Card>
      ) : null}
    </Stack>
  );
}
