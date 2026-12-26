export type Project = { id: string; name: string };
export type Section = "options" | "status" | "mcp";
export type SettingKey = "model" | "effort" | "interactionMode" | "serviceTier" | "personality";
export type SessionMenu = {
  revision: string;
  name: string;
  busy: boolean;
  attach: boolean;
  pinned: boolean | null;
  permission?: { current: string; choices: string[]; active?: boolean; busy?: boolean };
  controls: {
    key: SettingKey;
    label: string;
    current: string;
    choices: { value: string; label: string }[];
  }[];
};
export type Configure = {
  kind: "configure";
  id: string;
  revision: string;
  confirmed: true;
  option: SettingKey | "permission" | "attach" | "pin" | "rename";
  value: string;
};
export type Chat = {
  id: string;
  title: string;
  project?: string;
  group?: string;
  active?: boolean;
  state?: string;
  recent?: boolean;
  pinned?: boolean;
  updated?: number;
};
export type Usage = {
  model: string;
  used: number | null;
  limit: number | null;
  spent: number | null;
  input: number | null;
  output: number | null;
  cached: number | null;
  reasoning: number | null;
};
export type Page = {
  messages: { user: boolean; text: string }[];
  active: boolean;
  state?: string;
  usage?: Usage;
  partial: boolean;
  sides: Chat[];
  enabled: boolean;
};
export type Catalog = {
  projects: Project[];
  threads: Chat[];
  enabled: boolean;
  recentLabel?: string;
};
export type SkydiveCommand =
  | { op: "status" }
  | { op: "connect" | "open" | "mute" | "stop" | "continue" | "disable"; request: string }
  | { op: "send"; text: string; request: string };
export type Action =
  | { kind: "inspect"; id: string; section: Section }
  | Configure
  | { kind: "skydive"; command: SkydiveCommand }
  | { kind: "diagnose" }
  | { kind: "connect" }
  | { kind: "list" }
  | { kind: "read"; id: string }
  | { kind: "create"; project: string | null; text: string }
  | { kind: "send"; id: string; text: string };
export type Result =
  | { menu: SessionMenu; canManage: boolean }
  | { lines: string[]; canManage: boolean }
  | { updated: true }
  | Catalog
  | Page
  | { id: string }
  | { error: string }
  | { diagnostic: string }
  | { skydive: string };
declare module "orca" {
  interface PluginRequests {
    desktop: { input: Action; output: Result };
  }
}
