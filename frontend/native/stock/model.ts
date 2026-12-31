import type { Query } from "../types";
import type { AttachmentClaim } from "../workflows/index";

export type Form = Record<string, string>;
export type Section = "assets" | "inventory";
export const PAGE_SIZE = 30;

export interface Category {
  category_id: string;
  name: string;
  parent_category_id: string | null;
  path: string;
  parameter_assignments?: { parameter_type_id: string; applies_to_descendants: boolean }[];
}

export interface Location {
  location_id: string;
  name: string;
  parent_location_id: string | null;
}

export interface Unit {
  unit_id: string;
  name: string;
  symbol: string;
  dimension: string;
}

export interface Parameter {
  parameter_type_id: string;
  name: string;
  code: string;
  data_type: "text" | "number" | "range" | "boolean" | "date" | "enum";
  unit_dimension: string | null;
  default_unit_id: string | null;
  options: { option_id: string; label: string }[];
}

export interface ParamValue extends Pick<Parameter,"parameter_type_id" | "data_type" | "name" | "code"> {
  updated_at: string;
  value: Record<string, string | number | boolean | null>;
}

export interface ReferenceData {
  categories: Category[];
  locations: Location[];
  units: Unit[];
  parameters: Parameter[];
}

export type Mode = "quantity" | "serialized";
interface Resource {
  laboratory_id: string;
  asset_id: string;
  tracking_mode: Mode;
  internal_notes: string | null;
  public_notes: string | null;
  created_at: string;
  updated_at: string;
}

interface AssetSummary {
  name: string;
  manufacturer: string | null;
  model: string | null;
  category_id: string | null;
  inventory_unit_id: string;
}

export interface Asset extends Resource, AssetSummary {
  parameters?: ParamValue[];
  inventory_summary: {item_count: number; quantity_allocated: number; quantity_on_hand: number};
  inventory_items?: StockEntry[];
}

export interface StockEntry extends Resource {
  inventory_item_id: string;
  quantity_on_hand: number;
  quantity_allocated: number;
  batch_number: string | null;
  serial_number: string | null;
  location_id: string | null;
  last_stocktake_at: string | null;
  status: string;
}

export interface StockItem extends StockEntry {
  asset: AssetSummary;
}

export interface Results<T> {
  items: T[];
  total: number;
}

export function lineage<T extends Category | Location>(id: string | null, nodes: T[]) {
  const seen = new Set<string>();
  const path: T[] = [];
  while (id && !seen.has(id)) {
    seen.add(id);
    const node = nodes.find(item => ("category_id" in item ? item.category_id : item.location_id) === id);
    if (!node) break;
    path.unshift(node);
    id = "category_id" in node ? node.parent_category_id : node.parent_location_id;
  }
  return path;
}

export function assignedIds(categoryId: string, categories: Category[]) {
  const ids = new Set<string>();
  for (const category of lineage(categoryId, categories)) {
    for (const assignment of category.parameter_assignments ?? []) {
      if (category.category_id === categoryId || assignment.applies_to_descendants) {
        ids.add(assignment.parameter_type_id);
      }
    }
  }
  return ids;
}

export function numberText(n: number) {
  return new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 4 }).format(n);
}

export function formatValue(
  param: Pick<ParamValue, "data_type" | "value">,
  units: Pick<Unit,"unit_id" | "symbol">[],
) {
  const v = param.value;
  const symbol = units.find(unit => unit.unit_id === v.unit_id)?.symbol;
  const suffix = symbol ? " " + symbol : "";
  switch (param.data_type) {
    case "number": return numberText(Number(v.number)) + suffix;
    case "range": return numberText(Number(v.range_start)) + " – " + numberText(Number(v.range_end)) + suffix;
    case "boolean": return v.boolean ? "是" : "否";
    case "enum": return String(v.option_label ?? v.option_code ?? v.option_id ?? "");
    default: return String(v[param.data_type] ?? "");
  }
}

function numeric(raw: string | undefined, label: string) {
  if (!raw?.trim() || !Number.isFinite(Number(raw))) throw new Error(label + "必须填写有效数字");
  return Number(raw);
}

function date(raw: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw) || !Number.isFinite(Date.parse(raw)) ||
      new Date(raw).toISOString().slice(0, 10) !== raw) throw new Error("日期格式应为 YYYY-MM-DD");
  return raw;
}

// Numeric filters use optional bounds. Stored range parameters always require both ends.
function paramData(param: Parameter, fields: Form, filter: boolean) {
  const unit_id = fields.unit_id || undefined;
  const name = param.name;
  if (param.data_type === "number" && filter) {
    const number_min = fields.number_min?.trim() ? numeric(fields.number_min, name) : undefined;
    const number_max = fields.number_max?.trim() ? numeric(fields.number_max, name) : undefined;
    if (number_min == null && number_max == null) return null;
    if (number_min != null && number_max != null && number_min > number_max) throw new Error(name + "最小值不能大于最大值");
    return { number_min, number_max, unit_id };
  }
  if (param.data_type === "date" && filter) {
    const date_start = fields.date_start ? date(fields.date_start) : undefined;
    const date_end = fields.date_end ? date(fields.date_end) : undefined;
    if (!date_start && !date_end) return null;
    if (date_start && date_end && date_start > date_end) throw new Error(name + "开始日期不能晚于结束日期");
    return { date_start, date_end };
  }
  switch (param.data_type) {
    case "text": return fields.text?.trim() ? { text: fields.text.trim() } : null;
    case "boolean": return fields.boolean ? { boolean: fields.boolean === "true" } : null;
    case "date": return fields.date ? { date: date(fields.date) } : null;
    case "enum": return fields.option_id ? { option_id: fields.option_id } : null;
    case "number": return fields.number?.trim() ? { number: numeric(fields.number, name), unit_id } : null;
    case "range": {
      if (!fields.range_start?.trim() && !fields.range_end?.trim()) return null;
      const range_start = numeric(fields.range_start, name);
      const range_end = numeric(fields.range_end, name);
      if (range_start > range_end) throw new Error(name + "范围起点不能大于终点");
      return { range_start, range_end, unit_id };
    }
  }
}

export function parameterPayloads(
  params: Parameter[], inputs: Record<string, Form>,
  existing = new Set<string>(), removed = new Set<string>(),
) {
  const changes: { parameter_type_id: string; value: ReturnType<typeof paramData> }[] = [];
  for (const id of removed) changes.push({ parameter_type_id: id, value: null });
  for (const p of params) {
    const id = p.parameter_type_id;
    if (removed.has(id)) continue;
    const value = paramData(p, inputs[id] ?? {}, false);
    if (value !== null || existing.has(id)) changes.push({ parameter_type_id: id, value });
  }
  return changes;
}

export function searchQuery(section: Section, form: Form, filters: Form[], params: Parameter[], offset: number): Query {
  const query: Query = { limit: PAGE_SIZE, offset };
  if (section === "assets") query.include = "parameters";
  for (const [key, value] of Object.entries(form)) {
    if (!value.trim()) continue;
    if (key === "exact_category") {
      if (form.category_id && value === "true") query.exact_category = true;
    } else if (key.startsWith("has_")) {
      query[key] = value === "true";
    } else {
      query[key] = value.trim();
    }
  }
  if (filters.length) {
    query.parameter_filters = JSON.stringify(filters.map(fields => {
      const p = params.find(p => p.parameter_type_id === fields.parameter_type_id);
      if (!p) throw new Error("请选择过滤参数");
      const data = paramData(p, fields, true);
      if (!data) throw new Error("请填写" + p.name + "的过滤条件");
      return { parameter_type_id: p.parameter_type_id, ...data };
    }));
  }
  return query;
}

export function serials(input = "") {
  return input.split(/[\n,，]+/).map(s => s.trim()).filter(Boolean);
}

export function inventoryPayload(
  form: Form, mode: Mode, editing: boolean,
  claims: AttachmentClaim[] = [],
  bySerial = new Map<string, AttachmentClaim[]>(),
) {
  const common = {
    batch_number: form.batch_number?.trim() || null, location_id: form.location_id || null,
    public_notes: form.public_notes?.trim() || null, internal_notes: form.internal_notes?.trim() || null,
    status: form.status ?? "available", attachments: claims.length ? claims : undefined,
  };
  if (mode === "quantity") {
    const quantity_on_hand = numeric(form.quantity_on_hand, "库存数量");
    const quantity_allocated = numeric(form.quantity_allocated || "0", "已分配数量");
    if (quantity_on_hand < 0 || quantity_allocated < 0) throw new Error("库存和已分配数量不能为负数");
    if (quantity_allocated > quantity_on_hand) throw new Error("已分配数量不能超过库存数量");
    return { ...common, quantity_on_hand, quantity_allocated };
  }
  if (editing) {
    const serial_number = form.serial_number?.trim();
    if (!serial_number) throw new Error("序列号不能为空");
    return { ...common, serial_number };
  }
  if (form.serial_mode === "count") {
    const count = numeric(form.count, "创建数量");
    if (count < 1 || !Number.isInteger(count)) throw new Error("请输入正整数创建数量");
    if (claims.length && count > 1) throw new Error("批量创建时请移除共用附件");
    return { ...common, count };
  }
  const serial_numbers = serials(form.serial_numbers);
  if (!serial_numbers.length) throw new Error("请输入至少一个序列号");
  if (new Set(serial_numbers).size !== serial_numbers.length) throw new Error("请移除重复的序列号");
  if (claims.length && serial_numbers.length > 1) throw new Error("请为每个序列号单独添加附件");
  if (serial_numbers.some(sn => bySerial.get(sn)?.length)) {
    const serial_items = serial_numbers.map(serial_number => {
      const uploads = bySerial.get(serial_number);
      return {serial_number, attachments: uploads?.length ? uploads : undefined};
    });
    return { ...common, attachments: undefined, serial_items };
  }
  return { ...common, serial_numbers };
}

export function mergePayload(items: StockItem[], targetId: string) {
  const target = items.find(i => i.inventory_item_id === targetId);
  if (!target || items.length < 2 || items.some(i =>
    i.tracking_mode !== "quantity" || i.laboratory_id !== target.laboratory_id || i.asset_id !== target.asset_id ||
    i.status !== target.status || i.location_id !== target.location_id || i.batch_number !== target.batch_number
  )) throw new Error("仅可合并相同资产、批号、位置和状态的数量库存");
  return {
    target_inventory_item_id: targetId,
    source_inventory_item_ids: items.filter(i => i !== target).map(i => i.inventory_item_id),
  };
}

export function batchPayload(items: StockItem[], changes: Form) {
  const entries = Object.entries(changes);
  if (!entries.length) throw new Error("请选择要修改的字段");
  return {
    inventory_item_ids: items.map(i => i.inventory_item_id),
    ...Object.fromEntries(entries.map(([k, v]) => [k, v.trim() || null])),
  };
}

export function splitPayload(item: StockItem, fields: Form) {
  const quantity = numeric(fields.quantity, "拆分数量");
  if (quantity <= 0 || quantity > item.quantity_on_hand - item.quantity_allocated) {
    throw new Error("拆分数量必须大于零且不能超过未分配数量");
  }
  const batch_number = fields.batch_number === undefined ? item.batch_number : fields.batch_number.trim() || null;
  const location_id = fields.location_id === undefined ? item.location_id : fields.location_id || null;
  const status = fields.status || item.status;
  if (batch_number === item.batch_number && location_id === item.location_id && status === item.status) {
    throw new Error("请更改拆分目标的批号、位置或状态");
  }
  return {
    quantity, batch_number, location_id, status,
    internal_notes: fields.internal_notes?.trim() || undefined,
    public_notes: fields.public_notes?.trim() || undefined,
  };
}
