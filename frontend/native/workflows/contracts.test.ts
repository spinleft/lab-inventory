import { expect, test } from "nsh/test";
import { localLaboratoryScope, remoteLaboratoryScope } from "../scope";
import type { Context, CurrentUser } from "../types";
import { applicantScopes, canBorrow, cancelPath, loadRequests, toClaim } from "./contracts";
import { buildScanPayload, scanRoute } from "./payload";
import { labelSize, packPixels, printerPayload, validateCopies } from "./media";

const node = "10000000-0000-4000-8000-000000000000";
const lab = "20000000-0000-4000-8000-000000000000";
const item = "30000000-0000-4000-8000-000000000000";
const other = "40000000-0000-4000-8000-000000000000";
const local = localLaboratoryScope(lab);
const remote = remoteLaboratoryScope(node, other);
const trust = {
  remote_node_id: node, remote_laboratory_id: other, status: "active",
  remote_laboratory_name: "合作实验室", remote_base_url: "https://partner.test",
};
const user: CurrentUser = {
  laboratory: { laboratory_id: lab, name: "本实验室" },
  user_type: { user_type_id: "user", name: "user" }, user_id: "a", username: "Ada",
};
const guest: CurrentUser = { ...user, user_type: { ...user.user_type, name: "guest" } };

test("借用应同时满足角色、实验室和实物状态", () => {
  const ctx = { scope: local, user };
  const target = { status: "available", laboratory_id: lab };
  expect(canBorrow(ctx, target)).toBe(false);
  expect(canBorrow({ ...ctx, user: guest }, target)).toBe(true);
  expect(canBorrow({ scope: remote, user: guest }, target)).toBe(false);
  expect(canBorrow({ scope: remote, user }, target)).toBe(true);
  expect(canBorrow({ scope: remote, user }, { ...target, status: "reserved" })).toBe(false);
});

test("申请按来源合并，远端故障不影响其余结果，撤销写回原实验室", async () => {
  const trusts = [trust, { ...trust, status: "disabled" }];
  expect(applicantScopes(guest, trusts).length).toBe(1);
  const scopes = applicantScopes(user, trusts);
  expect(scopes.length).toBe(2);
  const paths: string[] = [];
  const api = { get: async (p: string) => {
    paths.push(p);
    if (p.startsWith("/local")) return [{ created_at: "2026-05-08", borrow_request_id: "old" }];
    return [{ created_at: "2026-05-09", borrow_request_id: "new" }];
  }} as Context["api"];
  const { requests } = await loadRequests(api, scopes);
  const base = "/federation/nodes/" + node + "/laboratories/" + other;
  expect(paths).toEqual(["/local/borrow-requests/mine", base + "/borrow-requests"]);
  expect(requests.map(r => r.borrow_request_id)).toEqual(["new", "old"]);
  expect(cancelPath(requests[0])).toBe(base + "/borrow-requests/new/cancel");
  expect(cancelPath(requests[1])).toBe("/local/borrow-requests/old/cancel");
  const failing = { get: async (p: string) => {
    if (p.startsWith("/local")) return [{ created_at: "2026-05-08" }];
    throw Error("offline");
  }} as Context["api"];
  const partial = await loadRequests(failing, scopes);
  expect(partial.requests.length).toBe(1);
  expect(partial.failures).toEqual(["合作实验室"]);
});

test("附件未选择可见性禁止提交，保留内部和公开的区别", () => {
  const file = { name: "报告.pdf", display: "   ", description: " ", id: "id", visibility: "" };
  expect(() => toClaim(file)).toThrow("可见性");
  expect(toClaim({ ...file, visibility: "internal" })).toEqual({
    display_name: "报告.pdf", description: null, upload_id: "id", is_public: false,
  });
  expect(toClaim({ ...file, visibility: "public", description: " 已验收 " }))
    .toMatchObject({ description: "已验收", is_public: true });
});

test("标签采用原 v1 格式，扫码仅按本地身份和有效联邦互信跳转", () => {
  const payload = buildScanPayload("https://ignored.test/", { nodeId: node, laboratoryId: other, type: "item", resourceId: item });
  expect(payload).toBe("https://ignored.test/scan?v=1&n=" + node + "&l=" + other + "&t=item&i=" + item);
  expect(scanRoute(payload, lab, [trust])).toEqual({ path: "/inventory/" + item, scope: remote });
  expect(scanRoute(payload.split("?")[1].replace("item", "asset"), node, []))
    .toEqual({ path: "/assets/" + item, scope: localLaboratoryScope(other) });
  expect(() => scanRoute(payload, lab, [{ ...trust, status: "disabled" }])).toThrow("互信");
  expect(() => scanRoute(payload, lab, [{ ...trust, remote_laboratory_id: lab }])).toThrow("互信");
  expect(() => scanRoute(payload.replace("v=1", "v=2"), node, [])).toThrow("无法识别");
  expect(() => scanRoute(payload.replace(item, "bad"), node, [])).toThrow("无法识别");
});

test("Brother 标签的黑点从高位开始，按行补位，透明视作白色", () => {
  const pixels = new Uint8ClampedArray(9 * 2 * 4);
  pixels.set([0,0,0,255, 45,45,45,255, 255,255,255,255], 7 * 4);
  pixels.set([0,0,0,255], 10 * 4);
  expect(packPixels(pixels, 9, 2)).toEqual(new Uint8Array([1,128,64,0]));
  const stock = { printable_width_dots: 696, printable_length_dots: 271, min_length_dots: 80, max_length_dots: 800, dpi: 300 };
  expect(labelSize(stock)).toEqual({ widthDots: 696, heightDots: 271 });
  expect(labelSize({ ...stock, printable_length_dots: 0, max_length_dots: 260 }).heightDots).toBe(260);
  expect(validateCopies("20")).toBe(20);
  expect(() => validateCopies("21")).toThrow("20");
  expect(() => validateCopies("-2")).toThrow("20");
});

test("打印机保存字段与服务端约定一致", () => {
  const form = { auto_cut: true, host: " localhost ", media: "die_cut:62:29", model: "QL-820NWBc", name: " 标签机 ", port: "9100" };
  expect(printerPayload(form)).toEqual({
    auto_cut: true, name: "标签机", host: "localhost", port: 9100, model: form.model,
    media_kind: "die_cut", media_width_mm: 62, media_length_mm: 29,
  });
  expect(printerPayload({ ...form, media: "continuous:38:" }).media_length_mm).toBe(null);
  expect(() => printerPayload({ ...form, port: "65536" })).toThrow("端口");
});
