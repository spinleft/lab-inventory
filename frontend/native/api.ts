import { platform } from "nsh";
import type { Client, Query } from "./types";

export class ApiError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

export function normalize(input: string) {
  if (!input.trim()) throw new Error("请输入后端 API 地址。");
  let url: URL;
  try { url = new URL(input.trim()); }
  catch { throw new Error("后端 API 地址必须是有效的 URL。"); }
  if (!/^https?:$/.test(url.protocol) || !url.hostname || url.username || url.password)
    throw new Error("请使用不含账号和密码的 HTTP 或 HTTPS 地址。");
  const path = url.pathname.replace(/\/+$/, "");
  return url.origin + path + (path.endsWith("/api/v1") ? "" : "/api/v1");
}

export function resolveDefault(runtime: string | undefined, origin: string | undefined, build: string) {
  const configured = runtime?.trim() || build.trim();
  if (!configured.startsWith("/")) return normalize(configured);
  return origin ? normalize(origin + configured) : "http://127.0.0.1:8000/api/v1";
}

export function requestUrl(base: string, path: string, params?: Query) {
  const url = new URL(base + "/" + path.replace(/^\/+/, ""));
  for (const [key, value] of Object.entries(params ?? {})) {
    if (value != null && value !== "") url.searchParams.set(key, String(value));
  }
  return url.toString();
}

// NSH delegates cookies to Apple platforms and browsers. The other native
// stacks have no cookie jar. Retain only this API's cookie in this client.
export function sessionCookie(cookies: string[], base: string) {
  for (const cookie of cookies) {
    const [pair, ...attributes] = cookie.split(";").map(s => s.trim());
    if (!pair.startsWith("session_id=")) continue;
    if (attributes.some(a => /^secure$/i.test(a)) && !base.startsWith("https:")) return "";
    const age = attributes.find(a => /^max-age=/i.test(a));
    const expiry = attributes.find(a => /^expires=/i.test(a));
    if (age ? Number(age.slice(8)) <= 0 : expiry && Date.parse(expiry.slice(8)) <= Date.now()) return "";
    return pair === "session_id=" ? "" : pair;
  }
}

export function client(base: string, expired?: () => void): Client {
  const manual = ["android", "linux", "windows"].includes(platform.os);
  let session = "";
  async function request<T>(method: string, path: string, data?: unknown, query?: Query, download = false): Promise<T> {
    const headers: Record<string, string> = {};
    if (session) headers.Cookie = session;
    const form = data instanceof FormData;
    if (data !== undefined && !form) headers["Content-Type"] = "application/json";
    const response = await fetch(requestUrl(base, path, query), {
      method, headers, credentials: "include", redirect: "error",
      body: form ? data : JSON.stringify(data),
    });
    if (manual) session = sessionCookie(response.headers.getSetCookie(), base) ?? session;
    if (response.ok && download) {
      const disposition = response.headers.get("content-disposition") ?? "";
      return { blob: await response.blob(), fileName: /filename="([^"]+)"/i.exec(disposition)?.[1] ?? null } as T;
    }
    const raw = await response.text();
    let value: unknown = raw || null;
    if (raw && (response.headers.get("content-type")?.includes("json") || /^[\[{]/.test(raw.trim()))) {
      try { value = JSON.parse(raw); }
      catch { if (response.ok) throw new Error("服务端返回了无效的 JSON。"); }
    }
    if (!response.ok) {
      const error = (value as { error?: unknown } | null)?.error;
      if (response.status === 401 && path !== "/auth/login") {
        // A wrong current password is a business rejection with a live session.
        if (path === "/auth/password" && error === "Current password is incorrect") {
          throw new ApiError(401, "当前密码不正确。");
        }
        session = "";
        expired?.();
      }
      const message = typeof error === "string" ? error : typeof value === "string" ? value : "请求失败 (HTTP " + response.status + ")";
      throw new ApiError(response.status, message);
    }
    return value as T;
  }
  return {
    get: (path, query) => request("GET", path, undefined, query),
    post: (path, data) => request("POST", path, data),
    patch: (path, data) => request("PATCH", path, data),
    delete: path => request("DELETE", path),
    downloadBlob: (path, query) => request("GET", path, undefined, query, true),
  };
}
