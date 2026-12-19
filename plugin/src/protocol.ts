export type Project = { id: string; name: string }
export type Chat = { id:string; title:string; project?:string; group?:string; active?:boolean; pinned?:boolean; updated?:number }
export type Page = {messages:{user:boolean;text:string}[];active:boolean;partial:boolean;sides:Chat[];enabled:boolean}
export type Catalog = {projects:Project[];threads:Chat[];enabled:boolean}
export type Action = {kind:'list'}|{kind:'read';id:string}|{kind:'create';project:string|null;text:string}|{kind:'send';id:string;text:string}
export type Result = Catalog|Page|{id:string}|{error:string}
declare module 'orca' {
  interface PluginRequests {
    desktop:{input:Action;output:Result}
  }
}
