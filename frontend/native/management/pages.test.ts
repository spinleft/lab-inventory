import { expect, open, test, type App, type StubResponse } from "nsh/test";

const base = "https://lab.example/api/v1";
const lab = { laboratory_id: "lab", name: "化学实验室", address: "A-21", contact: null, description: null };
const updated_at = "2026-04-01T13:44:00Z";
const parameter = {
  code: "sn", name: "序列号", parameter_type_id: "p", data_type: "text",
  options: [], default_unit_id: null, unit_dimension: null, description: null, updated_at,
};
const summary = { items: [], limit: 5, offset: 0, total: 0 };

async function visit(label: string, endpoints: Record<string, StubResponse>, root = false, mobile = false) {
  const prefix = root ? "/admin/laboratories/lab" : "/local";
  const me = {
    user_id: "actor", username: "li",
    user_type: { name: root ? "root" : "lab_admin", user_type_id: "role" },
    laboratory: root ? null : lab,
  };
  const app = await open("../App.tsx", {
    width: mobile ? 360 : 1280, height: 1400, platform: mobile ? "android" : "macos",
    colorScheme: mobile ? "dark" : "light", clock: { time: new Date(2026, 2, 5, 12) }, storage: { "labInventory.apiBaseUrl": base },
    network: {
      ["GET " + base + "/auth/me"]: { body: me },
      ["GET " + base + "/admin/laboratories"]: { body: [lab] },
      ["GET " + base + "/local/federation/trusts"]: { body: [] },
      ["GET " + base + prefix + "/assets*"]: { body: summary },
      ["GET " + base + prefix + "/inventory-items*"]: { body: summary },
      ["GET " + base + prefix + "/borrow-requests*"]: { body: [] },
      ...endpoints,
    },
  });
  if (mobile) await app.press("更多");
  await app.press(label);
  return app;
}

function sent(app: App, method: string, path: string) {
  return JSON.parse(app.requests().find(r => r.method === method && r.url === base + path)?.body ?? "null");
}

test("实验室管理员仅可通过本地接口修改自己的实验室", async () => {
  const app = await visit("实验室", {
    ["GET " + base + "/local/laboratory"]: { body: lab },
    ["PATCH " + base + "/local/laboratory"]: { body: lab },
  });
  expect(app.shows("新建实验室")).toBe(false);
  expect(app.shows("删除")).toBe(false);
  await app.press("编辑");
  await app.clear("id:名称");
  await app.type("id:名称", "化学二室");
  await app.press("保存");
  expect(sent(app, "PATCH", "/local/laboratory")).toMatchObject({ name: "化学二室" });
  expect(app.requests().some(r => r.url.includes("/admin/"))).toBe(false);
});

test("桌面新建用户并排填写账号和密码，权限与联系方式各自分组", async () => {
  const app = await visit("用户", { ["GET " + base + "/local/users"]: { body: [] } });
  await app.press("新建用户");
  const username = app.layout("id:用户名")!;
  const password = app.layout("id:初始密码")!;
  expect(password.y).toEqual(username.y);
  expect(password.x).toBeGreaterThan(username.x + username.width);
  expect(app.shows("权限范围")).toBe(true);
  expect(app.shows("联系方式")).toBe(true);
  expect(app.layout("id:角色")!.y).toEqual(app.layout("id:实验室")!.y);
  expect(app.layout("id:备注")!.y).toBeGreaterThan(app.layout("id:电话")!.y);
});

test("手机新建单位按单列展示单位代码和符号，换算规则单独分组", async () => {
  const app = await visit("单位", { ["GET " + base + "/local/units"]: { body: [] } }, false, true);
  await app.press("新建单位");
  const code = app.layout("id:单位代码")!;
  const symbol = app.layout("id:显示符号")!;
  expect(symbol.x).toEqual(code.x);
  expect(symbol.y).toBeGreaterThan(code.y + code.height);
  expect(app.shows("换算规则")).toBe(true);
  expect(app.shows("保存")).toBe(true);
});

test("实验室管理员创建用户时默认选择所属实验室", async () => {
  const app = await visit("用户", {
    ["GET " + base + "/local/users"]: { body: [] },
    ["POST " + base + "/local/users"]: { body: {} },
  });
  await app.press("新建用户");
  await app.type("id:用户名", "zhao");
  await app.type("id:初始密码", " pass1234 ");
  await app.press("保存");
  expect(sent(app, "POST", "/local/users")).toMatchObject({
    username: "zhao", laboratory_id: "lab", user_type: "lab_admin", password: " pass1234 ",
  });
  expect(app.requests().some(r => r.url.includes("/admin/"))).toBe(false);
});

test("本地管理员能新增单位并保留小数系数", async () => {
  const app = await visit("单位", {
    ["GET " + base + "/local/units"]: { body: [] },
    ["POST " + base + "/local/units"]: { body: {} },
  });
  await app.press("新建单位");
  await app.type("id:单位名称", "厘米");
  await app.type("id:单位代码", "cm");
  await app.type("id:显示符号", "cm");
  await app.clear("id:基础换算系数");
  await app.type("id:基础换算系数", "0.01");
  await app.press("保存");
  expect(sent(app, "POST", "/local/units")).toMatchObject({
    name: "厘米", scale_to_base: 0.01, dimension: "length", allow_decimal: true,
  });
});

test("分类附带参数可调整必填状态，位置能新增子级", async () => {
  const node = { name: "镜片", path: "L", code: "L", description: null, updated_at };
  const app = await visit("资产分类", {
    ["GET " + base + "/local/asset-categories"]: { body: [
      { ...node, category_id: "c", parent_category_id: null, parameter_assignments: [] },
    ] },
    ["GET " + base + "/local/asset-parameters"]: { body: [parameter] },
    ["PATCH " + base + "/local/asset-categories/c"]: { body: {} },
    ["GET " + base + "/local/locations"]: { body: [
      { ...node, location_id: "l", parent_location_id: null },
    ] },
    ["POST " + base + "/local/locations"]: { body: {} },
  });
  await app.press("编辑");
  await app.press("添加参数");
  await app.press("必填");
  await app.press("保存");
  expect(sent(app, "PATCH", "/local/asset-categories/c")).toMatchObject({
    parameter_assignments: [{ parameter_type_id: "p", applies_to_descendants: true, is_required: false }],
  });
  await app.press("位置");
  await app.press("新增子位置");
  await app.type("id:位置名", "一号柜");
  await app.type("id:位置代码", "L1");
  await app.press("保存");
  expect(sent(app, "POST", "/local/locations")).toEqual({ parent_location_id: "l", name: "一号柜", code: "L1", description: null });
});

test("手机编辑枚举时名称与代码分行，新增空选项后仍保留已填内容", async () => {
  const path = "/local/asset-parameters";
  const app = await visit("资产参数", {
    ["GET " + base + path]: { body: [] },
    ["GET " + base + "/local/units"]: { body: [] },
    ["POST " + base + path]: { body: {} },
  }, false, true);
  await app.press("新建参数");
  await app.type("id:参数名称", "颜色");
  await app.type("id:参数代码", "color");
  await app.press("id:数据类型");
  await app.press("枚举");
  const label = app.layout("id:显示名称")!;
  expect(app.layout("id:代码")!.y).toBeGreaterThan(label.y + label.height);
  await app.type("id:显示名称", "红色");
  await app.type("id:代码", "red");
  await app.press("添加选项");
  await app.press("保存");
  expect(sent(app, "POST", path)).toMatchObject({
    data_type: "enum", options: [{ label: "红色", code: "red", sort_order: 0 }],
  });
});

test("参数类型变更逐资产迁移，空值标记为删除", async () => {
  const path = "/admin/laboratories/lab/asset-parameters";
  const app = await visit("资产参数", {
    ["GET " + base + path]: { body: [parameter] },
    ["GET " + base + "/admin/laboratories/lab/units"]: { body: [] },
    ["GET " + base + path + "/p/values"]: { body: [
      { asset_name: "示波器", data_type: "text", value_id: "1", value: { text: "SN-1" } },
      { asset_name: "万用表", data_type: "text", value_id: "2", value: { text: "SN-2" } },
    ] },
    ["PATCH " + base + path + "/p"]: { body: {} },
  }, true);
  await app.press("编辑");
  await app.press("id:数据类型");
  await app.press("数字");
  expect(app.shows("SN-1")).toBe(true);
  await app.type("id:示波器迁移后的值", "2.5");
  await app.press("保存");
  expect(sent(app, "PATCH", path + "/p")).toMatchObject({
    data_type: "number", value_migrations: [
      { value_id: "1", value: { number: 2.5 } }, { value_id: "2", value: null },
    ],
  });
});

test("迁移日期控件与短标签同行，选择日期后按原格式提交", async () => {
  const path = "/local/asset-parameters";
  const app = await visit("资产参数", {
    ["GET " + base + path]: { body: [parameter] },
    ["GET " + base + "/local/units"]: { body: [] },
    ["GET " + base + path + "/p/values"]: { body: [
      { asset_name: "电表", data_type: "text", value_id: "1", value: { text: "20260306" } },
    ] },
    ["PATCH " + base + path + "/p"]: { body: {} },
  });
  await app.press("编辑");
  await app.press("id:数据类型");
  await app.press("日期");
  const picker = "id:电表迁移后的值";
  expect(app.layout(picker)!.x).toBeGreaterThan(app.layout("id:描述")!.x);
  await app.press(picker);
  await app.press("label:2026-03-06");
  await app.press("保存");
  expect(sent(app, "PATCH", path + "/p").value_migrations)
    .toEqual([{ value_id: "1", value: { date: "2026-03-06" } }]);
});

test("新配对码显示过期时间和本地端点，添加信任时不提交空指纹", async () => {
  const app = await visit("联邦实验室", {
    ["GET " + base + "/local/federation/guest-links"]: { body: [] },
    ["POST " + base + "/local/federation/pairing-codes"]: { body: {
      pairing_code: "1234", local_node_id: "node", local_base_url: "https://lab.example", expires_at: updated_at,
    } },
    ["POST " + base + "/local/federation/trusts"]: { body: {} },
  });
  await app.press("生成配对码");
  expect(app.shows("1234")).toBe(true);
  await app.press("添加联邦实验室");
  await app.type("id:远程节点地址", "https://peer.example");
  await app.type("id:远程实验室 ID", "peer");
  await app.type("id:配对码", " 4321 ");
  await app.press("保存");
  expect(sent(app, "POST", "/local/federation/trusts")).toEqual({
    pairing_code: "4321", remote_laboratory_id: "peer", remote_base_url: "https://peer.example",
    tls_certificate_sha256: null,
  });
});

test("审计日志向服务端传递分页筛选，详情仍可查看完整 JSON", async () => {
  const app = await visit("审计日志", {
    ["GET " + base + "/audit-logs*"]: { body: {
      total: 102, items: [{ created_at: updated_at, resource_type: "user", action: "create", details: { id: 42 } }],
    } },
  }, true);
  await app.press("筛选");
  await app.type("id:资源类型", "user");
  await app.press("应用筛选");
  await app.press("下一页");
  expect(app.requests().at(-1)?.url).toContain("resource_type=user");
  expect(app.requests().at(-1)?.url).toContain("offset=50");
  await app.press("查看");
  expect(app.texts().join("")).toContain('"id": 42');
});

test("账号列表按列对齐，切换搜索词时不丢失输入", async () => {
  const users = ["actor", "employee"].map((id, index) => ({
    user_id: id, username: index ? "张昊" : "李晓玉", email: id + "@example.com", laboratory: lab,
    user_type: { name: index ? "user" : "lab_admin" }, last_login_at: updated_at,
  }));
  const app = await visit("用户", { ["GET " + base + "/local/users"]: { body: users } });
  expect(app.layout("actor@example.com")?.x).toEqual(app.layout("employee@example.com")?.x);
  await app.type("id:搜索用户", "张昊");
  expect(app.shows("actor@example.com")).toBe(false);
  expect(app.value("id:搜索用户")).toBe("张昊");
  await app.clear("id:搜索用户");
  expect(app.shows("actor@example.com")).toBe(true);
});

test("深色窄屏仍能按电话和角色查找用户，输入框与操作按钮分行", async () => {
  const app = await visit("用户", {
    ["GET " + base + "/local/users"]: { body: [
      { user_id: "u", username: "李晓玉", user_type: { name: "user" }, laboratory: lab, phone_number: "13211112222" },
    ] },
  }, false, true);
  expect(app.layout("id:搜索用户")!.width).toBeGreaterThan(240);
  await app.type("id:搜索用户", "1321");
  expect(app.shows("李晓玉")).toBe(true);
  await app.clear("id:搜索用户");
  await app.type("id:搜索用户", "普通用户");
  expect(app.shows("李晓玉")).toBe(true);
});

test("无法读取旧值时不能执行参数迁移，恢复原类型后可以保存", async () => {
  const app = await visit("资产参数", {
    ["GET " + base + "/local/asset-parameters"]: { body: [parameter] },
    ["GET " + base + "/local/units"]: { body: [] },
    ["GET " + base + "/local/asset-parameters/p/values"]: { status: 503 },
    ["PATCH " + base + "/local/asset-parameters/p"]: { body: {} },
  });
  await app.press("编辑");
  await app.press("id:数据类型");
  await app.press("数字");
  expect(app.enabled("id:保存")).toBe(false);
  expect(app.shows("重新读取")).toBe(true);
  await app.press("id:数据类型");
  await app.press("文本");
  await app.press("保存");
  expect(sent(app, "PATCH", "/local/asset-parameters/p")).toMatchObject({ data_type: "text" });
  expect(sent(app, "PATCH", "/local/asset-parameters/p").value_migrations).toBeUndefined();
});

test("审计筛选分组排列，手机滚动时保留底栏，取消不提交草稿", async () => {
  const app = await visit("审计日志", {
    ["GET " + base + "/audit-logs*"]: { body: { total: 0, items: [] } },
  }, true);
  await app.press("筛选");
  expect(app.shows("时间范围")).toBe(true);
  const actor = app.layout("id:操作者 ID")!;
  const resource = app.layout("id:资源 ID")!;
  expect(resource.y === actor.y && resource.x > actor.x).toBe(true);
  await app.type("id:资源类型", "user");
  await app.setViewport(360, 600);
  expect(app.layout("id:资源 ID")!.y > app.layout("id:操作者 ID")!.y).toBe(true);
  expect(app.value("id:资源类型")).toBe("user");
  const footer = app.layout("id:应用筛选")!;
  const body = app.layout("id:弹窗内容")!;
  expect(footer.y >= body.y + body.height && footer.y + footer.height <= 600).toBe(true);
  await app.scroll("id:弹窗内容", 500);
  expect(app.layout("id:应用筛选")).toEqual(footer);
  const requests = app.requests().length;
  await app.press("取消");
  expect(app.requests().length).toBe(requests);
  await app.press("筛选");
  expect(app.value("id:资源类型")).toBe("");
});

test("审计日期支持原生日期和时间选择", async () => {
  const app = await visit("审计日志", {
    ["GET " + base + "/audit-logs*"]: { body: { total: 0, items: [] } },
  }, true);
  await app.press("筛选");
  await app.press("role:combobox[开始时间]");
  await app.press("label:2026-03-06");
  await app.type("label:开始时间时分", "14");
  await app.keyboard.press("right");
  await app.type("label:开始时间时分", "30");
  await app.press("label:2026-03-06");
  await app.press("应用筛选");
  const query = new URL(app.requests().at(-1)!.url).searchParams;
  expect(query.get("created_from")).toEqual(new Date(2026, 2, 6, 14, 30).toISOString());
  await app.setViewport(320, 640);
  await app.press("筛选");
  const clear = app.layout("label:清除开始时间")!;
  expect(clear.x + clear.width <= 320).toBe(true);
  expect(app.layout("text:2026-03-06 14:30")!.height).toBe(20);
  await app.press("label:清除开始时间");
  await app.press("应用筛选");
  expect(new URL(app.requests().at(-1)!.url).searchParams.has("created_from")).toBe(false);
});

test("从树节点查看该分类资产或该位置库存，带入对应筛选条件", async () => {
  const node = { name: "镜片", path: "L", code: "L", description: null, updated_at };
  const app = await visit("资产分类", {
    ["GET " + base + "/local/asset-categories"]: { body: [{ ...node, category_id: "c", parent_category_id: null }] },
    ["GET " + base + "/local/locations"]: { body: [{ ...node, location_id: "l", parent_location_id: null }] },
    ["GET " + base + "/local/units"]: { body: [] },
    ["GET " + base + "/local/asset-parameters"]: { body: [] },
  });
  await app.press("查看镜片分类资产");
  expect(app.requests().some(r => r.url.includes("/local/assets?") && r.url.includes("category_id=c") && r.url.includes("exact_category=true"))).toBe(true);
  await app.press("位置");
  await app.press("查看镜片位置库存");
  expect(app.requests().some(r => r.url.includes("/local/inventory-items?") && r.url.includes("location_id=l"))).toBe(true);
});
