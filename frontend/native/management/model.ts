import { roleRequiresLaboratory } from "../permissions";
import type { UserTypeName } from "../types";
import { UNIT_DIMENSION_OPTIONS, unitDimensionLabel } from "./unitDimensions";

export function optional(value: string) {
  return value.trim() || null;
}

export function named(name: string, code: string, description: string) {
  if (!name.trim() || !code.trim()) throw new Error("请填写名称和代码");
  return { name: name.trim(), code: code.trim(), description: optional(description) };
}

export function laboratoryPayload(input: { name: string; address: string; contact: string; description: string }) {
  const name = input.name.trim();
  const address = input.address.trim();
  if (!name || !address) throw new Error("请填写实验室名称和地址");
  return { name, address, contact: optional(input.contact), description: optional(input.description) };
}

export interface UserForm {
  username: string;
  password: string;
  email: string;
  phone_number: string;
  description: string;
  laboratory_id: string;
  user_type: UserTypeName;
}

export function userPayload(input: UserForm, mode: "new" | "edit" | "self") {
  const username = input.username.trim();
  if (!username) throw new Error("请输入用户名");
  const common = {
    username,
    email: optional(input.email),
    phone_number: optional(input.phone_number),
    description: optional(input.description),
  };
  // A self edit may only change the user's name and contact details.
  if (mode === "self") return common;
  const user_type = input.user_type;
  const laboratory_id = roleRequiresLaboratory(user_type) ? input.laboratory_id : null;
  if (laboratory_id === "") throw new Error("请选择实验室");
  if (mode === "new" && !input.password.trim()) throw new Error("请输入初始密码");
  return { ...common, user_type, laboratory_id, ...(mode === "new" ? { password: input.password } : {}) };
}

interface TreeItem {
  id: string;
  parent: string | null;
  path: string;
}

// A path is made of dot-separated codes. "A" and "AA" can both be roots.
export function parentChoices<T extends TreeItem>(items: T[], root?: string) {
  return root ? items.filter(n => n.path !== root && !n.path.startsWith(root + ".")) : items;
}

export function branches<T extends TreeItem>(items: T[], expanded?: Set<string>) {
  const children = new Map<string | null, T[]>();
  for (const item of items) {
    const group = children.get(item.parent) ?? [];
    group.push(item);
    children.set(item.parent, group);
  }
  const rows: Array<T & { depth: number; hasChildren: boolean }> = [];
  function walk(parent: string | null, depth: number) {
    const group = children.get(parent) ?? [];
    group.sort((a, b) => a.path.localeCompare(b.path));
    for (const item of group) {
      rows.push({ ...item, depth, hasChildren: children.has(item.id) });
      if (!expanded || expanded.has(item.id)) walk(item.id, depth + 1);
    }
  }
  walk(null, 0);
  return rows;
}

export interface Assignment {
  parameter_type_id: string;
  sort_order: number;
  is_required: boolean;
  applies_to_descendants: boolean;
}
export type AssignmentForm = Omit<Assignment, "sort_order"> & { sort_order: string };

export function assignmentsPayload(entries: AssignmentForm[]) {
  const seen = new Set<string>();
  return entries.map(({ parameter_type_id, sort_order, is_required, applies_to_descendants }) => {
    if (!parameter_type_id) throw new Error("请选择附带参数");
    if (seen.has(parameter_type_id)) throw new Error("同一分类不能重复绑定同一个参数");
    seen.add(parameter_type_id);
    if (!Number.isInteger(Number(sort_order))) throw new Error("附带参数排序必须是整数");
    return { parameter_type_id, sort_order: Number(sort_order), is_required, applies_to_descendants };
  });
}

export function dimensionGroups<T>(items: T[], getDimension: (item: T) => string | null) {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const dimension = getDimension(item) || "";
    const group = groups.get(dimension) ?? [];
    group.push(item);
    groups.set(dimension, group);
  }
  const keys = UNIT_DIMENSION_OPTIONS.map(o => o.value);
  const extra = [...groups.keys()].filter(key => key && !keys.includes(key)).sort();
  return [...keys, ...extra, ""].filter(key => groups.has(key)).map(dimension => ({
    dimension,
    label: dimension ? unitDimensionLabel(dimension) : "无单位维度",
    items: groups.get(dimension)!,
  }));
}

export interface Unit {
  unit_id: string;
  name: string;
  code: string;
  symbol: string;
  dimension: string;
  scale_to_base: number;
  allow_decimal: boolean;
  created_at: string;
}
export type UnitForm = Omit<Unit, "unit_id" | "created_at" | "scale_to_base"> & { scale_to_base: string };

export function unitPayload(input: UnitForm) {
  const name = input.name.trim();
  const code = input.code.trim();
  const symbol = input.symbol.trim();
  if (!name || !code || !symbol || !input.dimension) throw new Error("请填写单位名称、代码、符号和维度");
  const scale_to_base = Number(input.scale_to_base);
  if (!Number.isFinite(scale_to_base) || scale_to_base <= 0) throw new Error("基础换算系数必须大于 0");
  return { name, code, symbol, scale_to_base, allow_decimal: input.allow_decimal, dimension: input.dimension };
}

export const dataTypes = { text: "文本", number: "数字", range: "范围", boolean: "布尔", date: "日期", enum: "枚举" };
export type DataType = keyof typeof dataTypes;
export function numeric(type: DataType) {
  return type === "number" || type === "range";
}

interface EnumOption {
  code: string;
  label: string;
  option_id?: string;
  sort_order: number;
}

export interface Parameter {
  parameter_type_id: string;
  name: string;
  code: string;
  description: string | null;
  data_type: DataType;
  default_unit_id: string | null;
  unit_dimension: string | null;
  updated_at: string;
  options: EnumOption[];
}

export interface ParameterForm {
  code: string;
  name: string;
  description: string;
  data_type: DataType;
  default_unit_id: string;
  unit_dimension: string;
  options: Array<Omit<EnumOption, "sort_order"> & { sort_order: string }>;
}

export type MigrationInput = Partial<Record<"text" | "boolean" | "date" | "number" |
  "range_start" | "range_end" | "option_code" | "unit_id", string>>;
interface MigrationTarget { value_id: string; asset_name: string }

export interface StoredValue extends MigrationTarget {
  asset_model: string | null;
  data_type: DataType;
  value: {
    unit_id?: string | null;
    text?: string | null;
    date?: string | null;
    number?: number | null;
    range_start?: number | null;
    range_end?: number | null;
    boolean?: boolean | null;
    option_code?: string | null;
    option_label?: string | null;
  };
}

export function describeValue(stored: StoredValue, units: Unit[]) {
  const value = stored.value;
  const unit = units.find(u => u.unit_id === value.unit_id);
  const suffix = unit ? " " + unit.symbol : "";
  switch (stored.data_type) {
    case "number": return value.number == null ? "—" : String(value.number) + suffix;
    case "range": return (value.range_start ?? "—") + " ~ " + (value.range_end ?? "—") + suffix;
    case "boolean": return value.boolean == null ? "—" : value.boolean ? "是" : "否";
    case "text": return value.text ?? "—";
    case "date": return value.date ?? "—";
    case "enum": return value.option_label ?? value.option_code ?? "—";
  }
}

function serializeOptions(form: ParameterForm) {
  if (form.data_type !== "enum") return [];
  const options = form.options.filter(o => o.code.trim() || o.label.trim()).map(o => ({
    code: o.code.trim(), label: o.label.trim(), sort_order: Number(o.sort_order), option_id: o.option_id,
  }));
  if (!options.length) throw new Error("枚举参数至少需要一个选项");
  if (options.some(o => !o.code || !o.label)) throw new Error("请填写枚举选项的显示名称和代码");
  if (options.some(o => !Number.isInteger(o.sort_order))) throw new Error("枚举选项排序必须是整数");
  return options;
}

function migrationValue(type: DataType, input: MigrationInput, name: string, options: EnumOption[]) {
  const unit_id = input.unit_id || undefined;
  switch (type) {
    case "text": return input.text?.trim() ? { text: input.text.trim() } : null;
    case "date": return input.date?.trim() ? { date: input.date.trim() } : null;
    case "boolean": return input.boolean ? { boolean: input.boolean === "true" } : null;
    case "enum": {
      const option_code = input.option_code?.trim();
      if (!option_code) return null;
      if (!options.some(option => option.code === option_code)) throw new Error(name + " 的迁移目标选项不存在");
      return { option_code };
    }
    case "number": {
      if (!input.number?.trim()) return null;
      const number = Number(input.number);
      if (!Number.isFinite(number)) throw new Error(name + " 的迁移值必须是有效数字");
      return { number, unit_id };
    }
    case "range": {
      const start = input.range_start?.trim();
      const end = input.range_end?.trim();
      if (!start && !end) return null;
      const range_start = Number(start);
      const range_end = Number(end);
      if (!start || !end || !Number.isFinite(range_start) || !Number.isFinite(range_end)) {
        throw new Error(name + " 的迁移值必须填写有效范围");
      }
      if (range_start > range_end) throw new Error(name + " 的迁移范围起点不能大于终点");
      return { range_start, range_end, unit_id };
    }
  }
}

export function parameterPayload(input: ParameterForm, original: DataType | undefined,
  stored: MigrationTarget[] | undefined, inputs: Record<string, MigrationInput>) {
  const common = named(input.name, input.code, input.description);
  const options = serializeOptions(input);
  const data_type = input.data_type;
  const change = original !== undefined && data_type !== original;
  // An unavailable values list must never be treated as an empty list on a type change.
  if (change && !stored) throw new Error("请先读取现有参数值");
  return {
    ...common, options, data_type,
    default_unit_id: numeric(data_type) ? optional(input.default_unit_id) : null,
    unit_dimension: numeric(data_type) ? optional(input.unit_dimension) : null,
    value_migrations: change ? stored!.map(({ value_id, asset_name }) => ({
      value_id,
      value: migrationValue(data_type, inputs[value_id] ?? {}, asset_name, options),
    })) : undefined,
  };
}

export interface TrustForm {
  remote_base_url: string;
  remote_laboratory_id: string;
  pairing_code: string;
  tls_certificate_sha256: string;
}

export function trustPayload(form: TrustForm) {
  const remote_base_url = form.remote_base_url.trim();
  const remote_laboratory_id = form.remote_laboratory_id.trim();
  const pairing_code = form.pairing_code.trim();
  if (!remote_base_url || !remote_laboratory_id || !pairing_code) {
    throw new Error("请填写远程节点地址、实验室 ID 和配对码");
  }
  return { remote_base_url, remote_laboratory_id, pairing_code, tls_certificate_sha256: optional(form.tls_certificate_sha256) };
}

export interface AuditForm {
  action: string;
  resource_type: string;
  resource_id: string;
  actor_user_id: string;
  created_from: string;
  created_to: string;
}

export const pageSize = 50;

export function auditQuery(form: AuditForm, offset: number) {
  const query: Record<string, number | string> = { limit: pageSize, offset };
  for (const [key, raw] of Object.entries(form)) {
    const value = raw.trim();
    if (!value) continue;
    if (key === "created_from" || key === "created_to") {
      const date = new Date(value.replace(" ", "T"));
      if (!Number.isFinite(date.getTime())) throw new Error("请填写有效的日期和时间");
      query[key] = date.toISOString();
    } else {
      query[key] = value;
    }
  }
  return query;
}
