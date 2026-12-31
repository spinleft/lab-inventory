import { expect, open, test, type StubRequest, type StubResponse } from "nsh/test";

const api = "https://lab.example/api/v1";
const lab = "/admin/laboratories/optics";
const asset = {
  asset_id: "a1", laboratory_id: "optics", name: "真空泵", model: "VP-6",
  manufacturer: "Alfa", tracking_mode: "serialized", inventory_unit_id: "unit",
  inventory_summary: { item_count: 1, quantity_on_hand: 1, quantity_allocated: 0 },
  parameters: [{ parameter_type_id: "p", name: "功率", code: "power", data_type: "number", value: { number: 42, unit_id: "w" } }],
};
const item = {
  asset, asset_id: "a1", inventory_item_id: "i1", laboratory_id: "optics",
  tracking_mode: "serialized", serial_number: "P-001", quantity_on_hand: 1, quantity_allocated: 0,
  status: "available", location_id: "shelf", updated_at: "2026-01-01T10:00:00Z",
};
function browse(guest = false, overrides: Record<string, StubResponse | ((r: StubRequest) => StubResponse)> = {}) {
  const laboratory = {laboratory_id:"optics",name:"光学组"};
  const base = api + (guest ? "/local" : lab);
  return open("../App.tsx", {
    storage: { "labInventory.apiBaseUrl": api }, width: guest ? 375 : 1390, height: 1200,
    platform: guest ? "android" : "macos",
    network: {
      [api + "/auth/me"]: { body: {
        username:"viewer", user_id:"u", user_type:{name:guest ? "guest" : "root", user_type_id:"type"},
        laboratory:guest ? laboratory : null,
      } },
      [api + "/admin/laboratories"]: { body:[laboratory] },
      [base + "/asset-categories"]: { body:[] },
      [base + "/asset-parameters"]: { body:[
        { name:"功率", code:"power", data_type:"number", parameter_type_id:"p", unit_dimension:"power", default_unit_id:"w", options:[] },
      ] },
      [base + "/units"]: { body:[
        {unit_id:"unit",name:"件",symbol:"pcs",dimension:"count"},
        {unit_id:"w",name:"瓦特",symbol:"W",dimension:"power"},
      ] },
      [base + "/locations"]: {body:[{name:"A 架",location_id:"shelf",parent_location_id:null}]},
      [base + "/assets?*"]: {body:{items:[asset],total:1}},
      [base + "/assets/a1?*"]: {body:{...asset,inventory_items:[item]}},
      [base + "/assets/a1/attachments"]: {body:[]},
      [base + "/inventory-items?*"]: {body:{items:[item],total:1}},
      [base + "/inventory-items/i1"]: {body:item},
      [base + "/inventory-items/i1/attachments"]: {body:[]},
      ["PATCH " + base + "/inventory-items/i1"]: {body:item},
      ["POST " + base + "/assets/a1/inventory-items"]: {body:[item]},
      ["POST " + base + "/assets"]: {body:asset},
      ...overrides,
    },
  });
}

test("视图选择和新增操作样式分明，切换时保留搜索内容和按钮位置", async () => {
  const app = await browse();
  await app.press("库存");
  const pos = app.layout("id:添加库存");
  const active = app.viewStyle("id:基本信息")!.backgroundColor;
  expect(active).toBe("#dcefe6ff");
  expect(app.viewStyle("id:添加库存")!.backgroundColor).toBe("#116c56ff");
  await app.type("id:搜索库存", "P-00");
  await app.press("参数信息");
  expect(app.viewStyle("id:参数信息")!.backgroundColor).toBe(active);
  expect(app.layout("id:添加库存")).toEqual(pos);
  expect(app.value("id:搜索库存")).toBe("P-00");
});

test("编辑器的短字段和多行备注共用完整边框，保持原有高度", async () => {
  const app = await browse();
  await app.press("库存");
  await app.press("P-001");
  await app.press("编辑库存");
  for (const [id,height] of [["id:序列号",36],["id:内部备注",68]] as const) {
    expect(app.layout(id)!.height).toBe(height);
    expect(app.viewStyle(id)!.borderWidths).toEqual([1,1,1,1]);
    expect(app.viewStyle(id)!.boxShadow?.some(layer => layer.inset) ?? false).toBe(false);
    expect(app.viewStyle(id)!.backgroundColor).toBe("#fffefaff");
  }
  await app.press("取消");
  expect(app.requests().some(r => r.method === "PATCH")).toBe(false);
});

test("入库重新查找资产后不能提交已不在候选列表中的资产", async () => {
  const app = await browse(false, {
    [api + lab + "/assets?*"]: r => ({body:r.url.includes("keyword=NEW") ? {items:[],total:0} : {items:[asset],total:1}}),
  });
  await app.press("库存");
  await app.press("添加库存");
  await app.press("id:资产");
  await app.press("真空泵 · VP-6 · Alfa");
  await app.type("id:序列号", "SN-A");
  await app.type("id:搜索资产", "NEW");
  await app.press("查找");
  await app.press("保存");
  expect(app.requests().some(r => r.method === "POST")).toBe(false);
  expect(app.shows("请选择资产")).toBe(true);
});

const categories = [
  {name:"设备",category_id:"equipment",parent_category_id:null},
  {name:"泵",category_id:"pump",parent_category_id:"equipment",
    parameter_assignments:[{parameter_type_id:"p",applies_to_descendants:false}]},
];

test("点击分类路径保留同一列表的关键词、厂商、位置和勾选", async () => {
  const app = await browse(false, {[api + lab + "/asset-categories"]:{body:categories}});
  await app.press("资产");
  await app.type("id:搜索资产", "VP");
  await app.press("查询");
  await app.press("过滤条件");
  await app.press("id:资产分类");
  await app.press("设备 / 泵");
  await app.press("仅当前分类");
  await app.press("id:位置");
  await app.press("A 架");
  await app.type("id:厂商","Alfa");
  await app.press("应用过滤");
  await app.press("选择本页");
  await app.press("设备");
  const query = new URL(app.requests().at(-1)!.url).searchParams;
  expect(query.get("category_id")).toBe("equipment");
  expect(query.get("keyword")).toBe("VP");
  expect(query.get("manufacturer")).toBe("Alfa");
  expect(query.get("location_id")).toBe("shelf");
  expect(query.get("exact_category")).toBe(null);
  expect(app.shows("已选 1 项")).toBe(true);
  await app.press("全部分类");
  expect(app.requests().at(-1)!.url).not.toContain("category_id=");
  await app.press("全部位置");
  expect(app.requests().at(-1)!.url).toContain("/assets?");
  expect(app.requests().at(-1)!.url).not.toContain("location_id=");
});

test("额外参数移除后改为分类参数，可以重新填写保存", async () => {
  const app = await browse(false, {
    [api + lab + "/asset-categories"]:{body:categories},
    ["PATCH " + api + lab + "/assets/a1"]:{body:asset},
  });
  await app.press("资产");
  await app.press("真空泵");
  await app.press("编辑资产/参数");
  await app.press("移除");
  await app.press("id:资产分类");
  await app.press("设备 / 泵");
  await app.type("id:功率","60");
  await app.press("保存");
  const body = JSON.parse(app.requests().find(r => r.method === "PATCH")!.body!);
  expect(body.parameters).toEqual([{parameter_type_id:"p",value:{number:60,unit_id:"w"}}]);
});

test("某一资产的参数读取失败不妨碍同页其他库存和基本信息", async () => {
  const app = await browse(false, {
    [api + lab + "/inventory-items?*"]:{body:{items:[item,{...item,asset_id:"a2",inventory_item_id:"i2",serial_number:"P-002"}],total:2}},
    [api + lab + "/assets/a2?*"]:{status:503,body:{error:"参数暂时不可用"}},
  });
  await app.press("库存");
  await app.press("参数信息");
  expect(app.shows("42 W")).toBe(true);
  expect(app.shows("P-002")).toBe(true);
  expect(app.shows("部分资产参数未加载")).toBe(true);
  await app.press("基本信息");
  expect(app.shows("P-001")).toBe(true);
  expect(app.shows("部分资产参数未加载")).toBe(false);
});

test("位置服务故障时仍可查看资产和库存，重试补全位置", async () => {
  let unavailable = true;
  const app = await browse(false, {
    [api + lab + "/locations"]: () => unavailable ? {status:503,body:{error:"正在维护"}}
      : {body:[{name:"A 架",location_id:"shelf",parent_location_id:null}]},
  });
  await app.press("资产");
  expect(app.shows("真空泵")).toBe(true);
  await app.press("库存");
  expect(app.shows("P-001")).toBe(true);
  expect(app.shows("未知位置")).toBe(true);
  unavailable = false;
  await app.press("重试加载位置");
  expect(app.shows("A 架")).toBe(true);
});

test("同厂商资产及同名库存按型号排序", async () => {
  const other = {...asset,asset_id:"a2",model:"VP-2"};
  const app = await browse(false, {
    [api + lab + "/assets?*"]:{body:{items:[asset,other],total:2}},
    [api + lab + "/inventory-items?*"]:{body:{items:[item,{...item,asset:other,asset_id:"a2",inventory_item_id:"i2",serial_number:"P-002"}],total:2}},
  });
  await app.press("资产");
  await app.press("按厂商 / 型号排序");
  expect(app.layout("VP-2 >> nth=0")!.y < app.layout("VP-6 >> nth=0")!.y).toBe(true);
  await app.press("库存");
  await app.press("按资产排序");
  expect(app.layout("P-002")!.y < app.layout("P-001")!.y).toBe(true);
});

test("改分类时原分类参数不应当作额外参数重复提交", async () => {
  const app = await browse(false, {
    [api + lab + "/asset-categories"]:{body:categories},
    [api + lab + "/assets/a1?*"]:{body:{...asset,category_id:"pump"}},
    ["PATCH " + api + lab + "/assets/a1"]:{body:asset},
  });
  await app.press("资产");
  await app.press("真空泵");
  await app.press("编辑资产/参数");
  await app.press("id:资产分类");
  await app.press("无分类");
  await app.press("保存");
  const body = JSON.parse(app.requests().find(r => r.method === "PATCH")!.body!);
  expect(body.parameters).toEqual([]);
});

test("库存搜索、参数、详情和序列号编辑沿用系统管理员的实验室范围", async () => {
  const app = await browse();
  await app.press("库存");
  await app.type("id:搜索库存","P-00");
  await app.press("查询");
  expect(app.requests().some(r => r.url.includes(lab + "/inventory-items?") && r.url.includes("keyword=P-00"))).toBe(true);
  await app.press("参数信息");
  expect(app.shows("42 W")).toBe(true);
  await app.press("P-001");
  await app.press("编辑库存");
  await app.clear("id:序列号");
  await app.type("id:序列号","P-002");
  await app.press("保存");
  expect(JSON.parse(app.requests().find(r => r.method === "PATCH")!.body!)).toMatchObject({
    serial_number:"P-002",location_id:"shelf",status:"available",
  });
});

test("由资产详情批量创建序列号库存，无需再次选择所属资产", async () => {
  const app = await browse();
  await app.press("资产");
  await app.press("真空泵");
  await app.press("添加库存项");
  expect(app.shows("搜索资产")).toBe(false);
  await app.type("id:序列号", "SN-A,SN-B");
  await app.press("保存");
  const request = app.requests().find(r => r.method === "POST")!;
  expect(request.url).toBe(api + lab + "/assets/a1/inventory-items");
  expect(JSON.parse(request.body!)).toMatchObject({serial_numbers:["SN-A","SN-B"]});
});

test("新建资产保存名称、默认单位和记账方式", async () => {
  const app = await browse();
  await app.press("资产");
  await app.press("添加资产");
  await app.type("id:资产名称","透镜");
  await app.press("保存");
  expect(JSON.parse(app.requests().find(r => r.method === "POST")!.body!)).toMatchObject({
    name:"透镜",inventory_unit_id:"unit",tracking_mode:"quantity",
  });
});

test("手机访客可以申请借用，可见资产信息，隐藏库存写入和打印", async () => {
  const app = await browse(true);
  await app.press("库存");
  expect(app.shows("添加库存")).toBe(false);
  await app.press("P-001");
  expect(app.shows("申请借用")).toBe(true);
  expect(app.shows("打印标签")).toBe(false);
  expect(app.shows("编辑库存")).toBe(false);
  expect(app.shows("内部备注")).toBe(false);
  expect(app.shows("真空泵")).toBe(true);
});

test("资产过滤的短字段与日期并排，取消不应用草稿，重置保留关键词", async () => {
  const app = await browse(false, {
    [api + lab + "/asset-parameters"]: {body:[
      {name:"采购日期", code:"purchase", data_type:"date", parameter_type_id:"purchase", options:[]},
    ]},
  });
  await app.press("资产");
  await app.type("id:搜索资产","VP");
  await app.press("查询");
  await app.press("过滤条件");
  expect(app.layout("id:厂商")!.y).toBe(app.layout("id:是否有库存")!.y);
  expect(app.layout("id:厂商")!.height).toBe(36);
  await app.type("id:厂商","Alfa");
  await app.press("id:添加参数条件");
  await app.press("采购日期 (purchase)");
  expect(app.layout("id:开始日期")!.y).toBe(app.layout("id:结束日期")!.y);
  await app.press("id:开始日期");
  await app.press("15");
  await app.press("应用过滤");
  const query = new URL(app.requests().at(-1)!.url).searchParams;
  expect(query.get("manufacturer")).toBe("Alfa");
  expect(JSON.parse(query.get("parameter_filters")!)[0].date_start).toMatch(/^\d{4}-\d\d-15$/);
  const applied = app.requests().length;
  await app.press("过滤条件 · 2");
  await app.clear("id:厂商");
  await app.press("移除");
  await app.press("取消");
  expect(app.requests().length).toBe(applied);
  await app.press("过滤条件 · 2");
  expect(app.value("id:厂商")).toBe("Alfa");
  expect(app.shows("id:开始日期")).toBe(true);
  await app.press("重置");
  const reset = new URL(app.requests().at(-1)!.url).searchParams;
  expect(reset.get("keyword")).toBe("VP");
  expect(reset.has("manufacturer") || reset.has("parameter_filters")).toBe(false);
});

test("小屏库存过滤单列显示参数，滚动或校验失败后仍能直接应用", async () => {
  const app = await browse();
  await app.press("库存");
  await app.press("过滤条件");
  expect(app.layout("id:序列号")!.y).toBe(app.layout("id:批号")!.y);
  await app.type("id:序列号","P-001");
  await app.press("id:添加参数条件");
  await app.press("功率 (power)");
  expect(app.layout("id:最小值")!.y).toBe(app.layout("id:最大值")!.y);
  await app.setViewport(320,640);
  const apply = app.layout("id:应用过滤")!;
  const body = app.layout("id:弹窗内容")!;
  expect(apply.y >= body.y + body.height && apply.y + apply.height <= 640).toBe(true);
  expect(app.layout("id:重置")!.x < app.layout("id:取消")!.x).toBe(true);
  await app.scroll("id:弹窗内容",950);
  expect(app.layout("id:应用过滤")).toEqual(apply);
  const min = app.layout("id:最小值")!, max = app.layout("id:最大值")!;
  expect(max.y > min.y + min.height && min.height === 44).toBe(true);
  const before = app.requests().length;
  await app.press("应用过滤");
  expect(app.shows("请填写功率的过滤条件")).toBe(true);
  expect(app.requests().length).toBe(before);
  await app.type("id:最大值","5");
  await app.press("应用过滤");
  const query = new URL(app.requests().at(-1)!.url).searchParams;
  expect(query.get("serial_number")).toBe("P-001");
  expect(JSON.parse(query.get("parameter_filters")!)).toEqual([{parameter_type_id:"p", number_max:5, unit_id:"w"}]);
});

test("高级过滤支持参数下限与库存状态，重置保留关键词", async () => {
  const app = await browse();
  await app.press("库存");
  await app.type("id:搜索库存","VP-6");
  await app.press("查询");
  await app.press("过滤条件");
  await app.press("id:库存状态");
  await app.press("可用");
  await app.press("id:添加参数条件");
  await app.press("功率 (power)");
  await app.type("id:最小值","0");
  await app.press("应用过滤");
  const query = new URL(app.requests().at(-1)!.url).searchParams;
  expect(query.get("status")).toBe("available");
  expect(JSON.parse(query.get("parameter_filters")!)).toEqual([{parameter_type_id:"p", number_min:0, unit_id:"w"}]);
  await app.press("清除过滤");
  const reset = new URL(app.requests().at(-1)!.url).searchParams;
  expect(reset.get("status")).toBe(null);
  expect(reset.get("keyword")).toBe("VP-6");
});

test("跨页保留选中记录，批量删除需要再次确认", async () => {
  const base = api + lab;
  const app = await browse(false, {
    [base + "/inventory-items?*"]: r => ({
      body: {
        total:31,
        items:[r.url.includes("offset=30") ? {...item,inventory_item_id:"i2",serial_number:"P-002"} : item],
      },
    }),
    ["POST " + base + "/inventory-items/batch-delete"]: {status:204},
  });
  await app.press("库存");
  await app.press("选择本页");
  await app.press("下一页");
  await app.press("选择本页");
  expect(app.shows("已选 2 项")).toBe(true);
  await app.press("批量删除");
  expect(app.requests().some(r => r.method === "POST")).toBe(false);
  await app.press("确认");
  const request = app.requests().find(r => r.method === "POST")!;
  expect(request.url).toBe(base + "/inventory-items/batch-delete");
  expect(JSON.parse(request.body!)).toEqual({inventory_item_ids:["i1","i2"]});
});

test("概览的可用条目仅显示状态可用的库存", async () => {
  const app = await browse();
  await app.press("可用条目");
  expect(app.shows("库存状态 · 可用")).toBe(true);
  expect(app.requests().some(r => r.url.includes("inventory-items?") && r.url.includes("limit=30")
    && r.url.includes("status=available"))).toBe(true);
});

test("资产编辑按组并排短字段，分开标注公开和内部备注，保留已锁定的管理模式", async () => {
  const app = await browse(false, {["PATCH " + api + lab + "/assets/a1"]:{body:asset}});
  await app.press("资产");
  await app.press("真空泵");
  await app.press("编辑资产/参数");
  const name = app.layout("id:资产名称")!;
  const category = app.layout("id:资产分类")!;
  expect(category.x > name.x + name.width).toBe(true);
  expect(app.shows("已有库存，无法更改管理模式")).toBe(true);
  const mode = app.layout("id:弹窗内容 >> text:管理模式")!;
  const unit = app.layout("id:弹窗内容 >> text:默认单位")!;
  expect(mode.y).toBe(unit.y);
  const publicNote = app.layout("id:公开备注")!;
  const internalNote = app.layout("id:内部备注")!;
  expect(publicNote.y).toBe(internalNote.y);
  expect(internalNote.x > publicNote.x + publicNote.width).toBe(true);
  expect(publicNote.height < 90).toBe(true);
  await app.type("id:公开备注", "通用\n标准接口");
  await app.type("id:内部备注", "设备组专用");
  await app.press("保存");
  expect(JSON.parse(app.requests().find(r => r.method === "PATCH")!.body!)).toMatchObject({
    public_notes:"通用\n标准接口",internal_notes:"设备组专用",tracking_mode:"serialized",
  });
});

test("手机编辑库存时备注纵排，滚动正文不会移走保存操作，取消后不写入", async () => {
  const app = await browse();
  await app.setViewport(390,650);
  await app.press("id:nav:/inventory");
  await app.press("P-001");
  await app.press("编辑库存");
  const actions = app.layout("id:保存")!;
  const body = app.layout("id:弹窗内容")!;
  expect(actions.y >= body.y + body.height && actions.y + actions.height <= 650).toBe(true);
  await app.scroll("id:弹窗内容",560);
  expect(app.layout("id:保存")).toEqual(actions);
  const publicNote = app.layout("id:公开备注")!;
  const internalNote = app.layout("id:内部备注")!;
  expect(internalNote.y > publicNote.y + publicNote.height).toBe(true);
  expect(internalNote.width > 270).toBe(true);
  await app.type("id:内部备注", "草稿");
  await app.press("取消");
  expect(app.requests().some(r => r.method === "PATCH")).toBe(false);
});

test("资产长表单可查找并添加第 30 项附加参数，滚动正文后仍能保存", async () => {
  const parameters = Array.from({length:30}, (_, index) => ({
    name:"参数 " + (index + 1), code:"p" + (index + 1), data_type:"text",
    parameter_type_id:"p" + (index + 1), options:[],
  }));
  const app = await browse(false, {[api + lab + "/asset-parameters"]:{body:parameters}});
  await app.setViewport(1240,824);
  await app.press("id:nav:/assets");
  await app.press("添加资产");
  await app.type("id:资产名称","透镜");
  await app.press("id:添加额外参数");
  await app.type("搜索选项","p30");
  await app.press("参数 30 (p30)");
  await app.type("id:参数 30","X");
  await app.setViewport(1240,620);
  expect(app.value("id:参数 30")).toBe("X");
  const save = app.layout("id:保存")!;
  expect(save.y + save.height <= 620).toBe(true);
  await app.scroll("id:弹窗内容",900);
  expect(app.layout("id:保存")).toEqual(save);
  expect(app.shows("保存")).toBe(true);
  await app.press("保存");
  expect(JSON.parse(app.requests().find(r => r.method === "POST")!.body!)).toMatchObject({
    parameters:[{parameter_type_id:"p30",value:{text:"X"}}],
  });
});

test("库存添加数量资产，填写批号和数量，再从列表删除库存", async () => {
  const base = api + lab;
  const app = await browse(false, {
    [base + "/assets?*"]: {body:{items:[{ ...asset,tracking_mode:"quantity",name:"镜头纸" }],total:1}},
    ["DELETE " + base + "/inventory-items/i1"]:{status:204},
  });
  await app.press("库存");
  await app.press("添加库存");
  await app.press("id:资产");
  await app.press("镜头纸 · VP-6 · Alfa");
  await app.type("id:库存数量","12");
  expect(app.shows("id:弹窗内容 >> text:pcs >> nth=0")).toBe(true);
  await app.type("id:批号","B-99");
  await app.press("保存");
  expect(JSON.parse(app.requests().find(r => r.method === "POST")!.body!)).toMatchObject({
    batch_number:"B-99",quantity_on_hand:12,
  });
  await app.press("库存 P-001 操作");
  await app.press("删除库存");
  await app.press("确认");
  expect(app.requests().some(r => r.method === "DELETE" && r.url.endsWith("/inventory-items/i1"))).toBe(true);
});

test("资产日期参数用日历选择并按日期字符串提交", async () => {
  const app = await browse(false, {
    [api + lab + "/asset-parameters"]: {body:[
      {name:"采购日期",code:"purchase",data_type:"date",parameter_type_id:"purchase",options:[]},
    ]},
  });
  await app.press("资产");
  await app.press("添加资产");
  await app.type("id:资产名称","电子表");
  await app.press("id:添加额外参数");
  await app.press("采购日期 (purchase)");
  expect(app.layout("id:采购日期")!.x > app.layout("text:采购日期")!.x).toBe(true);
  await app.press("id:采购日期");
  await app.press("15");
  if (!app.shows("保存")) await app.scroll("id:弹窗内容",600);
  await app.press("保存");
  const parameters = JSON.parse(app.requests().find(r => r.method === "POST")!.body!).parameters;
  expect(parameters[0].parameter_type_id).toBe("purchase");
  expect(parameters[0].value.date).toMatch(/^\d{4}-\d\d-15$/);
});

test("跨实验室切换清空勾选，远程详情可借用、无写入和附件请求", async () => {
  const local = api + "/local";
  const remote = api + "/federation/nodes/partner/laboratories/physics";
  const app = await browse(false, {
    [api + "/auth/me"]:{body:{username:"研究员",user_type:{name:"user",user_type_id:"user"},
      user_id:"u",laboratory:{laboratory_id:"optics",name:"光学组"}}},
    [local + "/federation/trusts"]:{body:[{remote_node_id:"partner",remote_laboratory_id:"physics",
      remote_laboratory_name:"外部实验室",status:"active"}]},
    [local + "/asset-categories"]:{body:[]},[local + "/asset-parameters"]:{body:[]},
    [local + "/locations"]:{body:[]},[local + "/units"]:{body:[]},
    [local + "/assets?*"]:{body:{items:[asset],total:1}},
    [local + "/inventory-items?*"]:{body:{items:[item],total:1}},
    [remote + "/asset-categories"]:{body:[]},[remote + "/asset-parameters"]:{body:[]},
    [remote + "/locations"]:{body:[]},[remote + "/units"]:{body:[]},
    [remote + "/inventory-items?*"]:{body:{items:[item],total:1}},
    [remote + "/inventory-items/i1"]:{body:item},
    [remote + "/assets/a1?*"]:{body:asset},
    ["POST " + remote + "/inventory-items/i1/borrow-requests"]:{body:{}},
  });
  await app.press("库存");
  await app.press("选择本页");
  expect(app.shows("已选 1 项")).toBe(true);
  await app.press("id:当前实验室");
  await app.press("外部实验室");
  expect(app.shows("已选 1 项")).toBe(false);
  expect(app.shows("添加库存")).toBe(false);
  await app.press("P-001");
  expect(app.shows("打印标签")).toBe(false);
  expect(app.shows("编辑库存")).toBe(false);
  expect(app.requests().some(r => r.url.endsWith("/attachments"))).toBe(false);
  await app.press("申请借用");
  await app.press("提交申请");
  expect(app.requests().find(r => r.method === "POST")!.url).toBe(remote + "/inventory-items/i1/borrow-requests");
});

test("查询失败时隐藏旧结果，用户可重试同一条件", async () => {
  let failed = false;
  const app = await browse(false, {
    [api + lab + "/inventory-items?*"]: r => {
      if (!r.url.includes("keyword=VP")) return {body:{items:[item],total:1}};
      if (failed) return {body:{items:[],total:0}};
      failed = true;
      return {status:503,body:{error:"获取库存失败"}};
    },
  });
  await app.press("库存");
  await app.type("id:搜索库存","VP");
  await app.press("查询");
  expect(app.shows("P-001")).toBe(false);
  await app.press("重试");
  expect(app.requests().at(-1)!.url).toContain("keyword=VP");
  expect(app.shows("没有符合条件的库存")).toBe(true);
});

test("数量库存的拆分、批量清空和合并分别使用专用 API", async () => {
  const base = api + lab;
  const qty = {...item,tracking_mode:"quantity",serial_number:null,batch_number:"B-7",quantity_on_hand:5};
  const app = await browse(false, {
    [base + "/inventory-items?*"]: {body:{items:[qty,{...qty,inventory_item_id:"i2"}],total:2}},
    [base + "/inventory-items/i1"]:{body:qty},
    ["POST " + base + "/inventory-items/i1/split"]:{body:{}},
    ["PATCH " + base + "/inventory-items/batch"]:{body:[]},
    ["POST " + base + "/inventory-items/merge"]:{body:{}},
  });
  const sent = (path: string) => JSON.parse(app.requests().find(r => r.url.endsWith("/inventory-items/" + path))!.body!);
  await app.press("库存");
  expect(app.shows("已分配 0 pcs")).toBe(true);
  await app.press("选择本页");
  await app.press("批量修改");
  await app.press("修改批号");
  await app.press("保存修改");
  expect(sent("batch")).toEqual({inventory_item_ids:["i1","i2"],batch_number:null});
  await app.press("选择本页");
  await app.press("合并库存");
  await app.press("确认合并");
  expect(sent("merge")).toEqual({target_inventory_item_id:"i1",source_inventory_item_ids:["i2"]});
  await app.press("B-7 >> nth=0");
  await app.press("拆分库存");
  await app.type("id:拆分数量","2");
  await app.clear("id:批号");
  await app.type("id:批号","B-8");
  await app.press("确认拆分");
  expect(sent("i1/split")).toMatchObject({quantity:2,batch_number:"B-8",location_id:"shelf"});
});

test("序列号附件逐项认领，提交成功后不删除临时文件", async () => {
  const base = api + lab;
  const app = await browse(false, {
    ["POST " + base + "/file-uploads"]:{body:{upload_id:"doc",original_file_name:"校验报告.pdf",file_size_bytes:3}},
  });
  app.onPick(() => [{name:"校验报告.pdf",data:new Uint8Array([1,2,3])}]);
  await app.press("资产");
  await app.press("真空泵");
  await app.press("添加库存项");
  await app.type("id:序列号","S-1,S-2");
  await app.press("按序列号添加附件");
  await app.press("id:弹窗内容 >> 选择文件 >> nth=0");
  await app.press("id:附件可见性");
  await app.press("内部");
  if (!app.shows("保存")) await app.scroll("id:弹窗内容",1200);
  await app.press("保存");
  const request = app.requests().find(r => r.method === "POST" && r.url.endsWith("/inventory-items"))!;
  expect(JSON.parse(request.body!)).toMatchObject({
    serial_items:[
      {serial_number:"S-1",attachments:[{upload_id:"doc",is_public:false}]},
      {serial_number:"S-2"},
    ],
  });
  expect(app.requests().some(r => r.method === "DELETE")).toBe(false);
});
