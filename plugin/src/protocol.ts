export type Project = { id: string; name: string };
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
  | { kind: "skydive"; command: SkydiveCommand }
  | { kind: "diagnose" }
  | { kind: "connect" }
  | { kind: "list" }
  | { kind: "read"; id: string }
  | { kind: "create"; project: string | null; text: string }
  | { kind: "send"; id: string; text: string };
export type Result =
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
