import { expect, open, test } from "nsh/test";

const base = "https://lab.example/api/v1";
const user = {
  username: "林睿", user_id: "u", user_type: { name: "lab_admin", user_type_id: "r" },
  laboratory: { laboratory_id: "lab", name: "精密光学实验室" },
};
const items = ["光纤光谱仪", "可调谐激光器", "温控平台", "偏振分束棱镜", "数字示波器"].map((name, i) => ({
  asset: {name, model: ["Ocean FX", "TLB-6700", "THMS600", "PBS-12", "DS1202"][i]},
  inventory_item_id: "i" + i, serial_number: "OPT-00" + (52 - i), updated_at: "2026-12-24T07:20:00Z",
  status: ["available", "borrowed", "available", "reserved", "available"][i],
}));
const network = {
  [base + "/auth/me"]: { body: user },
  [base + "/local/federation/trusts"]: {body: []},
  [base + "/local/assets?*"]: { body: {total: 128, items: []} },
  [base + "/local/inventory-items?status=available*"]: { body: {total: 695, items: []} },
  [base + "/local/inventory-items?*"]: { body: {total: 846, items} },
};
const storage = { "labInventory.apiBaseUrl": base };

test("新设备与宽屏登录", async () => {
  const app = await open("./App.tsx", {width: 1280, height: 800});
  expect(app.shows("保存并继续")).toBe(true);
});
test("工作台与切换实验室", async () => {
  const app = await open("./App.tsx", {width: 1360, height: 900, storage, network});
  await app.waitFor("光纤光谱仪");
  await app.press("id:当前实验室");
  expect(app.shows("切换实验室")).toBe(true);
});
test("手机深色模式与底栏", async () => {
  const app = await open("./App.tsx", {width: 390, height: 844, storage, network, colorScheme:"dark"});
  await app.waitFor("光纤光谱仪");
  await app.press("更多");
  expect(app.shows("账号设置") || app.shows("林睿")).toBe(true);
});

test("纸质工作台沿用宽屏侧栏、统计行和右侧快捷入口", async () => {
  const app = await open("./App.tsx", {width: 1360, height: 900, storage, network, colorScheme:"light"});
  await app.waitFor("光纤光谱仪");
  expect(app.layout("id:内容区")).toMatchObject({x:228, y:68, width:1132, height:832});
  expect(app.layout("id:nav:/dashboard")!.height).toBe(40);
  const metrics = ["资产种类", "库存条目", "可用条目"].map(label => app.layout("label:" + label)!);
  expect(metrics.map(m => m.y)).toEqual([metrics[0].y, metrics[0].y, metrics[0].y]);
  expect(app.layout("text:常用入口")!.x > app.layout("text:查看全部")!.x).toBe(true);
  expect(app.viewStyle("label:资产种类")!.backgroundColor).toBe("#fff9e8ff");
  expect(app.spanStyle("text:最近更新的库存").fontFamily).toContain("serif");
  expect(app.spanStyle("text:预留").color).toBe("#a04727ff");
  await app.press("id:当前实验室");
  expect(app.shows("切换实验室")).toBe(true);
});

test("深色纸张保留手机顶栏、固定底栏和原有点击入口", async () => {
  const app = await open("./App.tsx", {width:390, height:844, storage, network, colorScheme:"dark"});
  await app.waitFor("光纤光谱仪");
  expect(app.layout("id:内容区")).toMatchObject({x:0, y:56, width:390, height:725});
  expect(app.layout("id:nav:/inventory")).toMatchObject({height:62, y:782});
  expect(app.viewStyle("label:库存条目")!.backgroundColor).toBe("#31342cff");
  expect(app.spanStyle("text:预留").color).toBe("#ffb587ff");
  await app.press("id:nav:/more");
  expect(app.shows("个人资料")).toBe(true);
});

test("首次连接使用纯色绿按钮，保留纸质标题和宽屏表单的位置", async () => {
  const app = await open("./App.tsx", {width:1280, height:800, colorScheme:"light"});
  const submit = app.layout("id:保存并继续")!;
  expect(submit.x > 640).toBe(true);
  expect(submit.height).toBe(38);
  expect(app.spanStyle("text:实验室库存管理").color).toBe("#fff5d9ff");
  expect(app.spanStyle("text:连接服务端").fontFamily).toContain("serif");
  expect(app.viewStyle("id:保存并继续")!.backgroundColor).toBe("#116c56ff");
  expect(app.viewStyle("id:保存并继续")!.boxShadow?.length ?? 0).toBe(0);
});

test("文本框和按钮共用轻量圆角，聚焦不挤动表单", async () => {
  const app = await open("./App.tsx", {width:1280, height:800, colorScheme:"light"});
  const id = "id:后端 API 地址";
  const frame = app.layout(id)!;
  const submit = app.layout("id:保存并继续");
  expect(frame.height).toBe(40);
  for (const control of [id, "id:重置", "id:保存并继续"]) {
    expect(app.viewStyle(control)!.boxShadow?.some(layer => layer.inset) ?? false).toBe(false);
    expect(app.viewStyle(control)!.cornerRadii).toEqual([10,10,10,10]);
  }
  await app.type(id, "/");
  expect(app.layout(id)).toEqual(frame);
  expect(app.layout("id:保存并继续")).toEqual(submit);
});

test("深色登录表单的禁用按钮保持可读，填写后恢复主操作样式", async () => {
  const app = await open("./App.tsx", {width:390, height:844, storage, colorScheme:"dark",
    network: {[base + "/auth/me"]:{status:401}}});
  await app.waitFor("id:登录");
  const frame = app.layout("id:登录")!;
  expect(app.layout("id:密码")!.height).toBe(44);
  expect(app.viewStyle("id:密码")!.backgroundColor).toBe("#272e2bff");
  expect(app.enabled("id:登录")).toBe(false);
  expect(app.viewStyle("id:登录")!.backgroundColor).not.toBe("#79d9baff");
  await app.type("id:用户名","sam");
  await app.type("id:密码","demo");
  expect(app.enabled("id:登录")).toBe(true);
  expect(app.viewStyle("id:登录")!.backgroundColor).toBe("#79d9baff");
  expect(app.layout("id:登录")).toEqual(frame);
});
