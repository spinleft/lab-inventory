import { expect, test } from "nsh/test";
import { normalize, requestUrl, resolveDefault, sessionCookie } from "./api";
import { formatDate } from "./date";
import { authorizedScope, matchRoute, navigation, parseAddress, tabs } from "./routes";
import { laboratoryCollectionPath, localLaboratoryScope, remoteLaboratoryScope } from "./scope";
import type { CurrentUser } from "./types";

const guest: CurrentUser = {
  user_id: "g", username: "user", user_type: { name: "guest", user_type_id: "5" },
  laboratory: { name: "光学", laboratory_id: "lab" },
};

test("服务地址保留部署前缀，筛选参数保留 0 和 false", () => {
  const base = normalize(" https://lab.test/proxy/api/v1///?bad=1#test ");
  expect(base).toBe("https://lab.test/proxy/api/v1");
  expect(requestUrl(base, "/items", { filter: "", n: 0, taken: false, name: "x & y" }))
    .toBe(base + "/items?n=0&taken=false&name=x+%26+y");
  expect(normalize("http://localhost:8000")).toBe("http://localhost:8000/api/v1");
  expect(() => normalize("file:///doc")).toThrow();
  expect(() => normalize("https://user:pass@lab.test")).toThrow();
});

test("原生会话只保留 session_id 并遵循安全标记和过期时间", () => {
  const secure = "session_id=abc%3D; Secure; Path=/; HttpOnly; SameSite=Lax";
  expect(sessionCookie([secure], "https://lab.test")).toBe("session_id=abc%3D");
  expect(sessionCookie([secure], "http://lab.test")).toBe("");
  expect(sessionCookie(["session_id=xyz; Max-Age=0"], "https://lab.test")).toBe("");
  expect(sessionCookie(["other=1"], "https://lab.test")).toBe(undefined);
});

test("路由、移动导航与命令面板共用授权，扫码参数在登录后保留", () => {
  expect(matchRoute("/admin/users")!.allow(guest)).toBe(false);
  expect(matchRoute("/assets/thing")!.allow(guest)).toBe(true);
  expect(matchRoute("/assets/thing/delete")).toBe(undefined);
  expect(tabs(navigation(guest)).map(t => t.title)).toEqual(["概览", "库存", "扫码", "我的借用"]);
  expect(parseAddress("https://lab.test/scan?t=item&i=abc").address).toBe("/scan?t=item&i=abc");
  expect(parseAddress("//host.test/path").address).toBe("/dashboard");
  expect(parseAddress("https://lab.test/#/inventory?keyword=test").params.keyword).toBe("test");
});

test("撤销联邦关系或跨账号切换后丢弃存储中的越权范围", () => {
  const scope = remoteLaboratoryScope("n", "r");
  const labs = [guest.laboratory!];
  const trusts = [{ remote_node_id: "n", remote_laboratory_id: "r", remote_laboratory_name: "remote", status: "active", remote_base_url: "https://r" }];
  expect(authorizedScope(scope, labs, trusts)).toEqual(scope);
  expect(authorizedScope(scope, labs, [{...trusts[0], status: "revoked"}])).toEqual(localLaboratoryScope("lab"));
  expect(authorizedScope(localLaboratoryScope("other"), labs, [])).toEqual(localLaboratoryScope("lab"));
});

test("详情和列表均按本地、管理员或联邦范围构造请求路径", () => {
  const local = localLaboratoryScope("lab");
  const remote = remoteLaboratoryScope("node", "peer");
  expect(laboratoryCollectionPath(local, "assets/a")).toBe("/local/assets/a");
  expect(laboratoryCollectionPath(local, "inventory-items/i", true)).toBe("/admin/laboratories/lab/inventory-items/i");
  expect(laboratoryCollectionPath(remote, "assets/a")).toBe("/federation/nodes/node/laboratories/peer/assets/a");
  expect(laboratoryCollectionPath(remote, "inventory-items", true)).toBe("/federation/nodes/node/laboratories/peer/inventory-items");
});

test("列表与表单日期在原生环境使用统一的本地 24 小时格式", () => {
  expect(formatDate("2026-12-11T20:05:00")).toBe("2026-12-11 20:05");
});

test("部署配置覆盖构建值，网页支持相对地址，原生端保留可编辑的本机默认值", () => {
  expect(resolveDefault("/api/v1", "https://a.test", "https://b.test")).toBe("https://a.test/api/v1");
  expect(resolveDefault(undefined, "https://a.test", "/prefix")).toBe("https://a.test/prefix/api/v1");
  expect(resolveDefault(undefined, undefined, "/api/v1")).toBe("http://127.0.0.1:8000/api/v1");
});
