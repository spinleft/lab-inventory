import { expect, open, test, type StubResponse } from "nsh/test";

const api = "https://lab.example/api/v1";
const lab = "10000000-0000-4000-8000-000000000000";
const node = "20000000-0000-4000-8000-000000000000";
const target = "30000000-0000-4000-8000-000000000000";
const summary = { items: [], total: 0, offset: 0, limit: 5 };
const laboratory = { name: "光学组", laboratory_id: lab };
const request = {
  created_at: "2026-06-01T08:00:00Z", status: "pending", asset_name: "测量仪",
  inventory_item_id: "item", inventory_item_title: "S1", borrow_request_id: "r1",
  requester_username: "li", requester_user_type: "guest",
};
const printer = {
  name: "工作台", printer_id: "p", media_kind: "continuous", media_width_mm: 62,
  port: 9100, host: "device.lan", auto_cut: true, model: "QL", layout: {},
};
const setup = (role: string, routes: Record<string, StubResponse> = {}) => open("../App.tsx", {
  width: 1360, height: 1440, platform: "macos", storage: { "labInventory.apiBaseUrl": api },
  network: {
    [api + "/auth/me"]: { body: { laboratory, username: "sun", user_id: "u", user_type: { name: role, user_type_id: role } } },
    [api + "/local/federation/trusts"]: { body: [] },
    [api + "/local/assets?*"]: { body: summary },
    [api + "/local/inventory-items?*"]: { body: summary },
    [api + "/local/borrow-requests?*"]: { body: [request] },
    [api + "/local/borrow-requests/mine"]: { body: [request] },
    ...routes,
  },
});

test("审批借用弹窗确认后才发送 PATCH", async () => {
  const app = await setup("lab_admin", {
    ["PATCH " + api + "/local/borrow-requests/r1"]: { body: {} },
  });
  await app.press("借用管理");
  await app.press("批准");
  expect(app.requests().some(r => r.method === "PATCH")).toBe(false);
  await app.press("确认");
  expect(JSON.parse(app.requests().find(r => r.method === "PATCH")!.body!)).toEqual({ decision: "approved" });
});

test("访客只看本地借用并可撤销待审批申请", async () => {
  const app = await setup("guest", {
    ["POST " + api + "/local/borrow-requests/r1/cancel"]: { body: {} },
  });
  await app.press("我的借用");
  await app.press("撤销");
  await app.press("确认");
  expect(app.requests().some(r => r.method === "POST" && r.url.endsWith("/r1/cancel"))).toBe(true);
  expect(app.requests().some(r => r.url.includes("/federation"))).toBe(false);
});

test("添加打印机时按默认模切纸提交，测试连接显示硬件故障", async () => {
  const app = await setup("lab_admin", {
    [api + "/local/label-printers"]: { body: [printer] },
    ["POST " + api + "/local/label-printers"]: { body: {} },
    [api + "/local/label-printers/p/status"]: { body: {
      media_kind: null, ready: false, media_matches_configuration: false, faults: ["cover_open"],
    }},
  });
  await app.press("标签打印机");
  await app.press("添加打印机");
  expect(app.layout("id:端口")!.x > app.layout("id:IP 地址或主机名")!.x).toBe(true);
  await app.type("id:名称", "二号机");
  await app.type("id:IP 地址或主机名", "ql.lan");
  await app.press("保存");
  expect(JSON.parse(app.requests().find(r => r.method === "POST")!.body!)).toMatchObject({
    host: "ql.lan", port: 9100, media_kind: "die_cut", media_length_mm: 29, media_width_mm: 62,
  });
  await app.press("测试连接");
  expect(app.shows("机盖未合上")).toBe(true);
});

test("扫码拒绝未知联邦，保留手动粘贴入口", async () => {
  const app = await setup("guest", {
    [api + "/instance-identity"]: { body: { node_id: node, public_web_url: "https://lab.example" } },
  });
  await app.press("扫码");
  await app.type("id:手动输入二维码内容", "https://test.invalid/scan?v=1&n=" + target + "&l=" + lab + "&t=asset&i=" + target);
  await app.press("打开");
  expect(app.texts().join("")).toContain("互信");
  expect(app.requests().some(r => r.url.includes("test.invalid"))).toBe(false);
});

test("上传附件未选择可见性不可绑定，移除后清理临时文件", async () => {
  const base = api + "/local";
  const app = await setup("lab_admin", {
    [base + "/assets?*"]: { body: { items: [{
      asset_id: "a", name: "显微镜", tracking_mode: "quantity", inventory_unit_id: "u", laboratory_id: lab,
      inventory_summary: { item_count: 0, quantity_on_hand: 0, quantity_allocated: 0 },
    }], total: 1 } },
    [base + "/assets/a?*"]: { body: {
      asset_id: "a", name: "显微镜", tracking_mode: "quantity", inventory_unit_id: "u", laboratory_id: lab,
      inventory_summary: { item_count: 0, quantity_on_hand: 0, quantity_allocated: 0 }, inventory_items: [], parameters: [],
    } },
    [base + "/assets/a/attachments"]: { body: [] },
    [base + "/asset-categories"]: { body: [] }, [base + "/asset-parameters"]: { body: [] },
    [base + "/units"]: { body: [] }, [base + "/locations"]: { body: [] },
    ["POST " + base + "/file-uploads"]: { body: { upload_id: "upload", original_file_name: "报告.pdf", file_size_bytes: 4 } },
    ["DELETE " + base + "/file-uploads/upload"]: { status: 204 },
  });
  app.onPick(() => [{ name: "报告.pdf", data: new Uint8Array([1, 2, 3, 4]) }]);
  await app.press("资产");
  await app.press("显微镜");
  await app.press("选择文件");
  await app.press("添加附件");
  expect(app.requests().some(r => r.method === "POST" && r.url.endsWith("/attachments"))).toBe(false);
  await app.press("移除附件");
  expect(app.requests().some(r => r.method === "DELETE" && r.url.endsWith("/file-uploads/upload"))).toBe(true);
});

test("扫码切换到互信实验室再加载详情，借用申请只发往联邦代理", async () => {
  const remote = "40000000-0000-4000-8000-000000000000";
  const base = api + "/federation/nodes/" + remote + "/laboratories/" + lab;
  const asset = { asset_id: "a", laboratory_id: lab, tracking_mode: "quantity", name: "标定镜片", parameters: [] };
  const app = await setup("user", {
    [api + "/local/federation/trusts"]: { body: [{
      status: "active", remote_node_id: remote, remote_laboratory_id: lab, remote_laboratory_name: "合作单位",
    }] },
    [api + "/instance-identity"]: { body: { node_id: node, public_web_url: "https://lab.example" } },
    [base + "/asset-categories"]: { body: [] }, [base + "/asset-parameters"]: { body: [] },
    [base + "/units"]: { body: [] }, [base + "/locations"]: { body: [] },
    [base + "/inventory-items/" + target]: { body: {
      asset, asset_id: "a", laboratory_id: lab, inventory_item_id: target, tracking_mode: "quantity",
      serial_number: "L-05", status: "available", quantity_on_hand: 1, quantity_allocated: 0,
    } },
    [base + "/assets/a?*"]: { body: asset },
    ["POST " + base + "/inventory-items/" + target + "/borrow-requests"]: { body: {} },
  });
  await app.press("扫码");
  await app.type("id:手动输入二维码内容", "?v=1&n=" + remote + "&l=" + lab + "&t=item&i=" + target);
  await app.press("打开");
  expect(app.shows("打印标签")).toBe(false);
  expect(app.shows("选择文件")).toBe(false);
  await app.press("申请借用");
  await app.type("id:备注", "  光路校准  ");
  await app.press("提交申请");
  const posted = app.requests().find(r => r.method === "POST");
  expect(posted?.url).toBe(base + "/inventory-items/" + target + "/borrow-requests");
  expect(JSON.parse(posted!.body!)).toEqual({ request_note: "光路校准" });
});

test("已上传文件提交时保留公开范围、显示名和描述，保存后不误删已绑定文件", async () => {
  const base = api + "/local";
  const app = await setup("lab_admin", {
    [base + "/asset-categories"]: { body: [] }, [base + "/asset-parameters"]: { body: [] },
    [base + "/units"]: { body: [{ unit_id: "u", name: "件", symbol: "pcs" }] },
    [base + "/locations"]: { body: [] },
    ["POST " + base + "/file-uploads"]: { body: { upload_id: "f1", original_file_name: "手册.pdf", file_size_bytes: 3 } },
    ["POST " + base + "/assets"]: { body: { asset_id: "a" } },
    [base + "/assets/a?*"]: { body: { asset_id: "a", name: "准直仪", tracking_mode: "quantity", laboratory_id: lab,
      inventory_summary: { item_count: 0, quantity_on_hand: 0, quantity_allocated: 0 } } },
    [base + "/assets/a/attachments"]: { body: [] },
  });
  app.onPick(() => [{ name: "手册.pdf", data: new Uint8Array([1, 2, 3]) }]);
  await app.press("资产");
  await app.press("添加资产");
  await app.type("id:资产名称", "准直仪");
  await app.press("选择文件");
  await app.press("id:附件可见性");
  await app.press("公开");
  await app.clear("id:显示名");
  await app.type("id:显示名", "说明书");
  await app.type("id:描述", " 2026 版 ");
  await app.press("保存");
  const posted = app.requests().find(r => r.url.endsWith("/assets") && r.method === "POST");
  expect(JSON.parse(posted!.body!).attachments).toEqual([{
    display_name: "说明书", description: "2026 版", upload_id: "f1", is_public: true,
  }]);
  expect(app.requests().some(r => r.method === "DELETE")).toBe(false);
});

test("借出清单优先展示可读的位置路径", async () => {
  const app = await setup("user", {
    [api + "/local/inventory-items?*"]: { body: {
      total: 1, items: [{ asset: { name: "仪表" }, serial_number: "A-1", status: "borrowed", location_id: "cabinet" }],
    } },
    [api + "/local/locations"]: { body: [
      { location_id: "room", name: "仪器间", parent_location_id: null },
      { location_id: "cabinet", name: "一号柜", parent_location_id: "room" },
    ] },
  });
  await app.press("借用管理");
  expect(app.texts().join("|")).toContain("仪器间 / 一号柜");
});
