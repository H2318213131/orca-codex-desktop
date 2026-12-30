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
  unread?: boolean;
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
export type Message = { user: boolean; text: string; id?: string; turnId?: string };
export type Reply = { itemId: string; turnId: string; text: string };
export type Change = { token: string; dirty?: boolean; streams?: Reply[]; revoked?: boolean };
export type Page = {
  messages: Message[];
  token?: string;
  before?: string;
  latestTurnId?: string;
  unread?: boolean;
  receipt?: { request: string; state: "received" | "completed" | "failed" | "interrupted" };
  active: boolean;
  state?: string;
  usage?: Usage;
  partial: boolean;
  sides: Chat[];
  enabled: boolean;
};
export type Catalog = {
  reset?: boolean;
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
  | { kind: "read"; id: string; visit: number }
  | { kind: "refresh" | "follow"; id: string; token: string }
  | { kind: "leave"; id: string; token?: string; visit?: number }
  | { kind: "older"; id: string; token?: string; before: string }
  | { kind: "create"; project: string | null; text: string; request: string }
  | { kind: "send"; id: string; text: string; request: string };
export type Result =
  | { menu: SessionMenu; canManage: boolean }
  | { lines: string[]; canManage: boolean }
  | { updated: true }
  | { live: "closed" | "renew" | "identity" | "disconnected" | "unsupported" }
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
  interface PluginPanelEvents {
    "desktop.changed": Change;
  }
}
