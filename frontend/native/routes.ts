import * as rights from "./permissions";
import { localLaboratoryScope, type LaboratoryDataScope } from "./scope";
import type { CurrentUser, Lab, Trust } from "./types";

type Access = (user: CurrentUser) => boolean;
type Group = "工作台" | "实验室管理" | "账号设置" | "其他";

function route(path: string, title: string, icon: string, group: Group, allow: Access = () => true, keywords = "") {
  return { path, title, icon, group, allow, keywords };
}

export type Route = ReturnType<typeof route>;
export const routes = [
  route("/dashboard", "概览", "home", "工作台"),
  route("/assets", "资产", "box", "工作台", rights.canAccessAssets, "inventory"),
  route("/inventory", "库存", "stock", "工作台", rights.canAccessAssets, "stock"),
  route("/scan", "扫码", "scan", "工作台", rights.canAccessAssets, "qr saoma"),
  route("/borrow-requests", "借用管理", "swap", "工作台", rights.canAccessBorrowRequests, "loan"),
  route("/borrow-requests/mine", "我的借用", "clock", "工作台", rights.canViewMyBorrowRequests, "loan"),
  route("/admin/laboratories", "实验室", "lab", "实验室管理", rights.canAccessAdmin),
  route("/admin/users", "用户", "users", "实验室管理", rights.canAccessAdmin),
  route("/admin/federation", "联邦实验室", "link", "实验室管理", rights.canManageFederation),
  route("/admin/asset-categories", "资产分类", "tree", "实验室管理", rights.canManageAssetCategories),
  route("/admin/asset-parameters", "资产参数", "sliders", "实验室管理", rights.canManageAssetParameters),
  route("/admin/locations", "位置", "pin", "实验室管理", rights.canManageLocations),
  route("/admin/units", "单位", "ruler", "实验室管理", rights.canManageUnits),
  route("/admin/label-printers", "标签打印机", "print", "实验室管理", rights.canManageLabelPrinters, "qr"),
  route("/audit-logs", "审计日志", "log", "实验室管理", rights.canAccessAuditLogs),
  route("/settings/profile", "个人资料", "users", "账号设置"),
  route("/settings/password", "修改密码", "lock", "账号设置"),
  route("/settings/preferences", "偏好设置", "sliders", "账号设置", undefined, "theme"),
  route("/server-settings", "服务端设置", "stock", "账号设置"),
  route("/admin", "管理", "lab", "其他", rights.canManageAssetCategories),
  route("/more", "更多", "more", "其他"),
  route("/login", "登录", "lock", "其他"),
  route("/register", "注册访客账号", "users", "其他"),
];

export function navigation(user: CurrentUser) {
  return routes.filter(r => r.group !== "其他" && r.allow(user));
}

export function tabs(items: Route[]) {
  return ["/dashboard", "/inventory", "/scan", "/borrow-requests", "/borrow-requests/mine", "/assets"]
    .flatMap(path => items.filter(item => item.path === path)).slice(0, 4);
}

export function matchRoute(path: string) {
  const detail = /^\/(assets|inventory)\/[\w-]+$/.exec(path);
  const entry = routes.find(r => r.path === (detail ? "/" + detail[1] : path));
  return detail && entry ? { ...entry, title: entry.title + "详情" } : entry;
}

export function parseAddress(raw: string | null) {
  const fallback = "/dashboard";
  try {
    const url = new URL(raw ?? "/", "https://app.invalid");
    if (url.hash.startsWith("#/")) return parseAddress(url.hash.slice(1));
    const path = url.pathname.replace(/\/+$/, "");
    if (matchRoute(path) && !raw?.startsWith("//")) {
      return { address: path + url.search, path, params: Object.fromEntries(url.searchParams) };
    }
  } catch { /* An invalid external link opens the workspace. */ }
  return { address: fallback, path: fallback, params: {} as Record<string, string> };
}

export function authorizedScope(scope: LaboratoryDataScope | null, labs: Lab[], trusts: Trust[]) {
  if (scope?.kind === "remote" && trusts.some(t => t.status === "active" &&
    t.remote_node_id === scope.remoteNodeId && t.remote_laboratory_id === scope.remoteLaboratoryId)) return scope;
  if (scope?.kind === "local" && labs.some(lab => lab.laboratory_id === scope.laboratoryId)) return scope;
  return localLaboratoryScope(labs[0]?.laboratory_id ?? "");
}
