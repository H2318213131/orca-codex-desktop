import { set } from "orca";
import { defineCheck } from "orca/testing";
import { catalog, selection, transcript } from "./panel";
import { draft, skydiveOpen, state } from "./Skydive";
import type { Catalog, Chat, Page } from "./protocol";

const project = { id: "notes", name: "微光笔记" };
const now = Date.now();
const thread = (id: string, title: string, minutes: number): Chat => ({
  id,
  title,
  project: project.name,
  group: project.id,
  updated: now - minutes * 60000,
  recent: true,
});
const weekly = { ...thread("weekly", "周报导出为 Markdown", 12), pinned: true };
const side = { id: "images", title: "导出时图片放在哪里？" };
const directory: Catalog = {
  enabled: false,
  projects: [project],
  threads: [
    weekly,
    { ...thread("theme", "调整夜间模式的文字对比度", 2), active: true, state: "working" },
    { ...thread("sync", "离线编辑冲突时保留哪一版？", 6), active: true, state: "waiting" },
    thread(side.id, "/btw · " + side.title, 18),
  ],
};
const conversation: Page = {
  enabled: false,
  active: false,
  partial: false,
  messages: [
    { user: true, text: "把周报导出成 Markdown，保留标题层级和待办的勾选状态。" },
    {
      user: false,
      text: "在周报右上角选择 **更多 → 导出 Markdown**。\n\n- 标题保留原有层级\n- 已完成的待办标为 `- [x]`\n\n6 项导出测试全部通过。",
    },
  ],
  sides: [side],
  usage: {
    model: "gpt-5.4",
    used: 28160,
    limit: 128000,
    input: 3240,
    output: 780,
    cached: 2048,
    reasoning: 320,
    spent: 46310,
  },
};

// Scenario shots cannot replay clicks. Seed only the mounted panel's in-memory atoms,
// during its first mock settings read. No request reaches a desktop app or helper.
function preview(seed: () => void) {
  return {
    requests: { desktop: directory },
    results: {
      "settings.get": () => {
        seed();
        return { settings: { allowSkydive: true } };
      },
    },
  };
}

export default defineCheck({
  welcome: { requests: { desktop: { diagnostic: "normal" } } },
  catalog: preview(() => set(catalog, directory)),
  chat: preview(() => {
    set(catalog, directory);
    set(selection, weekly);
    set(transcript, conversation);
  }),
  skydive: preview(() => {
    set(skydiveOpen, true);
    set(state, "ready");
    set(draft, "打开导出的周报，核对标题和待办列表。");
  }),
});
