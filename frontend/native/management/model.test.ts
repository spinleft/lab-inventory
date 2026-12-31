import { expect, test } from "nsh/test";
import {
  assignmentsPayload, auditQuery, branches, dimensionGroups, laboratoryPayload,
  parameterPayload, parentChoices, trustPayload, unitPayload, userPayload,
  type ParameterForm,
} from "./model";

test("分类和位置按父节点排序、折叠，改父级时排除自身和子树", () => {
  const nodes = [
    { id: "b", path: "AA", parent: null, name: "B" },
    { id: "a2", path: "A.C", parent: "a", name: "C" },
    { id: "a1", path: "A.B", parent: "a", name: "B" },
    { id: "a", path: "A", parent: null, name: "A" },
  ];
  expect(branches(nodes, new Set()).map(n => n.id)).toEqual(["a", "b"]);
  expect(branches(nodes, new Set(["a"])).map(n => n.id)).toEqual(["a", "a1", "a2", "b"]);
  expect(parentChoices(nodes, "A").map(n => n.id)).toEqual(["b"]);
});

test("附带参数的 ID 唯一，排序为整数，保留必填与继承设置", () => {
  const a = { parameter_type_id: "p", sort_order: "7", is_required: false, applies_to_descendants: true };
  expect(assignmentsPayload([a])).toEqual([{ ...a, sort_order: 7 }]);
  expect(() => assignmentsPayload([a, a])).toThrow("重复");
  expect(() => assignmentsPayload([{ ...a, sort_order: "0.5" }])).toThrow("整数");
});

const base: ParameterForm = {
  code: " sn ", name: "编号", data_type: "number", unit_dimension: "length",
  default_unit_id: "mm", description: " ", options: [],
};
const stored = [
  { value_id: "1", asset_name: "示波器" },
  { value_id: "2", asset_name: "万用表" },
];

test("参数类型变更需要读取每一条现有值，空白目标删除旧值，数值保留单位和 0", () => {
  expect(() => parameterPayload(base, "text", undefined, {})).toThrow("现有");
  expect(parameterPayload(base, "text", stored, { "1": { number: "0", unit_id: "cm" } })).toEqual({
    ...base, code: "sn", description: null,
    value_migrations: [
      { value_id: "1", value: { number: 0, unit_id: "cm" } },
      { value_id: "2", value: null },
    ],
  });
  expect(parameterPayload(base, "number", undefined, {}).value_migrations).toBeUndefined();
});

test("检查迁移的目标值，布尔否、日期和文本不能丢失", () => {
  function migrate(data_type: ParameterForm["data_type"], input: Record<string, string>) {
    return parameterPayload({ ...base, data_type }, "enum", stored, { "1": input }).value_migrations?.[0].value;
  }
  expect(() => migrate("range", { range_start: "1" })).toThrow("示波器");
  expect(() => migrate("range", { range_start: "5", range_end: "2" })).toThrow("示波器");
  expect(() => migrate("number", { number: "abc" })).toThrow("示波器");
  expect(migrate("range", { range_start: "1", range_end: "2" })).toEqual({ range_start: 1, range_end: 2 });
  expect(migrate("boolean", { boolean: "false" })).toEqual({ boolean: false });
  expect(migrate("date", { date: "2026-03-05" })).toEqual({ date: "2026-03-05" });
  expect(migrate("text", { text: " 测量 " })).toEqual({ text: "测量" });
});

test("枚举迁移只接受有效编码，编辑时保留选项 ID，清除数值单位", () => {
  const form = { ...base, data_type: "enum" as const, options: [
    { code: " ok ", label: "合格", option_id: "x", sort_order: "1" },
  ] };
  expect(() => parameterPayload({ ...form, options: [] }, undefined, undefined, {})).toThrow("选项");
  expect(() => parameterPayload(form, "text", stored, { "1": { option_code: "bad" } })).toThrow("选项");
  expect(parameterPayload(form, "text", stored, { "1": { option_code: "ok" } })).toMatchObject({
    options: [{ code: "ok", option_id: "x", sort_order: 1 }],
    unit_dimension: null, default_unit_id: null,
    value_migrations: [{ value_id: "1", value: { option_code: "ok" } }, { value_id: "2", value: null }],
  });
});

test("单位校验换算系数；按已知维度、其他维度、无维度分组", () => {
  const form = { code: "mm", symbol: "mm", name: " 毫米 ", scale_to_base: "0.001", allow_decimal: true, dimension: "length" };
  expect(unitPayload(form)).toEqual({ ...form, name: "毫米", scale_to_base: 0.001 });
  expect(() => unitPayload({ ...form, scale_to_base: "0" })).toThrow("大于");
  expect(dimensionGroups(["", "misc", "length", "count", "count"], v => v).map(g => [g.label, g.items.length]))
    .toEqual([["数量", 2], ["长度", 1], ["misc", 1], ["无单位维度", 1]]);
});

test("更新个人信息不发送角色、实验室和密码，创建时不裁剪密码", () => {
  const form = { username: " li ", password: " value ", email: "", phone_number: " 123 ", description: "", laboratory_id: "1", user_type: "user" as const };
  expect(userPayload(form, "self")).toEqual({ username: "li", email: null, phone_number: "123", description: null });
  expect(userPayload(form, "new")).toMatchObject({ user_type: "user", laboratory_id: "1", password: " value " });
  expect(userPayload({ ...form, user_type: "super_admin" }, "edit")).toMatchObject({ laboratory_id: null });
  expect(() => userPayload({ ...form, laboratory_id: "" }, "new")).toThrow("实验室");
});

test("实验室和联邦配对去除空白，保留可选字段的 null 语义", () => {
  expect(laboratoryPayload({ name: "光学", address: " A ", contact: "", description: " " }))
    .toEqual({ name: "光学", address: "A", contact: null, description: null });
  expect(() => laboratoryPayload({ name: "光学", address: " ", contact: "", description: "" })).toThrow("地址");
  expect(trustPayload({ pairing_code: " 123 ", remote_base_url: " https://r ", remote_laboratory_id: "id", tls_certificate_sha256: "" }))
    .toEqual({ pairing_code: "123", remote_base_url: "https://r", remote_laboratory_id: "id", tls_certificate_sha256: null });
});

test("审计筛选转换起止时间为 ISO 时间、清除空值，保留分页偏移", () => {
  expect(auditQuery({ action: "", actor_user_id: " u ", resource_type: "asset", resource_id: "",
    created_from: "2026-01-01T10:00:00+08:00", created_to: "" }, 50))
    .toEqual({ actor_user_id: "u", resource_type: "asset", created_from: "2026-01-01T02:00:00.000Z", limit: 50, offset: 50 });
});
