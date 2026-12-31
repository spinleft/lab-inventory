import type { JSX } from "nsh";
import type { LaboratoryDataScope } from "./scope";
export type UserTypeName = "root" | "super_admin" | "lab_admin" | "user" | "guest";
export interface Lab { laboratory_id: string; name: string }
export interface Trust {
  remote_node_id: string;
  remote_laboratory_id: string;
  remote_laboratory_name: string | null;
  remote_base_url: string;
  status: string;
}
export interface CurrentUser {
  user_id: string;
  username: string;
  email?: string | null;
  user_type: { user_type_id: string; name: UserTypeName };
  laboratory: Lab | null;
}
export type Query = Record<string, string | boolean | number | null | undefined>;
export interface Client {
  get<T = unknown>(path: string, query?: Query): Promise<T>;
  post<T = unknown>(path: string, data?: unknown): Promise<T>;
  patch<T = unknown>(path: string, data: unknown): Promise<T>;
  delete<T = unknown>(path: string): Promise<T>;
  downloadBlob(path: string, query?: Query): Promise<{blob: Blob; fileName: string | null}>;
}
export interface Page {
  load?(): Promise<void>;
  render(): JSX.Element;
  dispose?(): void;
}
export interface EditorOptions {
  glyph: string;
  actions(): JSX.Element;
}
export interface Context {
  user: CurrentUser;
  api: Client;
  baseUrl: string;
  scope: LaboratoryDataScope;
  labId: string;
  labName: string;
  labs: Lab[];
  trusts: Trust[];
  writable: boolean;
  mobile: boolean;
  path: string;
  params: Record<string, string>;
  replaceParams(params: Record<string, string>): void;
  collection(name: string): string;
  go(path: string, scope?: LaboratoryDataScope): void;
  back(): void;
  redraw(): void;
  refresh(): Promise<void>;
  reloadLabs(): Promise<void>;
  run(task: () => Promise<void>, success?: string): Promise<void>;
  notice(message: string, error?: boolean): void;
  confirm(title: string, description: string, action: () => Promise<void>): void;
  modal(title: string, render: () => JSX.Element, dispose?: () => void, editor?: EditorOptions): void;
  close(): void;
}
export type Option = { label: string; value: string };
export type Tone = "default" | "success" | "warning" | "danger" | "info";
