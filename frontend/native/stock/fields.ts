import type { Context, Option, Tone } from "../types";
import { columns, editField, editSelect, filterActions, inset, openEditor, section } from "../editor";
import { editDateField } from "../management/common";
import { button, check, grow, muted, row, stack } from "../ui";
import {
  lineage, type Form, type Parameter, type ReferenceData, type Section,
  type StockEntry, type Unit, type Mode,
} from "./model";

export const states: Record<string, string> = {
  available: "可用", reserved: "预留", borrowed: "借出",
  retired: "退役", lost: "丢失", consumed: "已消耗",
};

export function stateTone(status: string): Tone {
  if (status === "available") return "success";
  if (status === "reserved" || status === "borrowed") return "warning";
  return "danger";
}

export function itemName(item: StockEntry) {
  return item.serial_number || item.batch_number || item.inventory_item_id;
}

export function modeName(mode: Mode) {
  return mode === "quantity" ? "数量管理" : "序列号管理";
}

export function unitSymbol(ref: ReferenceData, id: string) {
  return ref.units.find(unit => unit.unit_id === id)?.symbol ?? "";
}

export function locationPath(ref: ReferenceData, id: string | null) {
  return lineage(id, ref.locations).map(l => l.name).join(" / ") || (id ? "未知位置" : "未设置");
}

export function categoryPath(ref: ReferenceData, id: string | null) {
  return lineage(id, ref.categories).map(c => c.name).join(" / ") || (id ? "未知分类" : "未分类");
}

export function defaultUnit(p: Parameter, units: Unit[]) {
  return p.default_unit_id || units.find(u => u.dimension === p.unit_dimension)?.unit_id || "";
}

export const editControls = {
  input(form: Form, key: string, label: string, placeholder = "", multiline = false) {
    return editField(label, form[key] ?? "", v => { form[key] = v; }, placeholder, false, multiline);
  },
  choice(ctx: Context, form: Form, key: string, label: string, options: Option[], none?: string) {
    return editSelect(label, form[key] ?? "", none ? [{label: none, value: ""}, ...options] : options,
      v => { form[key] = v; ctx.redraw(); });
  },
};

export function categoryOptions(ref: ReferenceData) {
  return ref.categories.map(c => ({ label: categoryPath(ref, c.category_id), value: c.category_id }));
}

export function locationOptions(ref: ReferenceData) {
  return ref.locations.map(l => ({ label: locationPath(ref, l.location_id), value: l.location_id }));
}

export function unitOptions(units: Unit[]) {
  return units.map(u => ({ label: u.name + " (" + u.symbol + ")", value: u.unit_id }));
}

export function statusOptions(includeBorrowed: boolean) {
  return Object.entries(states).filter(([id]) => includeBorrowed || id !== "borrowed")
    .map(([value, label]) => ({value, label}));
}

const yesNo = [{label:"是",value:"true"}, {label:"否",value:"false"}];

// Category and location already have linked breadcrumbs. Keep all other
// active conditions visible even when the filter sheet is closed.
export function filterSummary(ref: ReferenceData, form: Form, filters: Form[]) {
  const labels: string[] = [];
  const state = form.status || form.inventory_status;
  if (state) labels.push("库存状态 · " + states[state]);
  if (form.category_id && form.exact_category === "true") labels.push("仅当前分类");
  if (form.manufacturer) labels.push("厂商 · " + form.manufacturer);
  if (form.serial_number) labels.push("序列号 · " + form.serial_number);
  if (form.batch_number) labels.push("批号 · " + form.batch_number);
  for (const [key, label] of [["has_inventory","库存"],["has_batch","批号"],["has_location","位置"]]) {
    if (form[key]) labels.push((form[key] === "true" ? "有" : "无") + label);
  }
  for (const f of filters) {
    const p = ref.parameters.find(p => p.parameter_type_id === f.parameter_type_id);
    if (!p) continue;
    let value = f.text;
    if (p.data_type === "boolean") value = f.boolean === "true" ? "是" : "否";
    if (p.data_type === "enum") value = p.options.find(o => o.option_id === f.option_id)?.label ?? "";
    if (p.data_type === "date") value = (f.date_start || "不限") + " 至 " + (f.date_end || "不限");
    if (p.data_type === "number" || p.data_type === "range") {
      const start = f.number_min || f.range_start, end = f.number_max || f.range_end;
      value = (start && end ? start + " – " + end : start ? "≥ " + start : "≤ " + end)
        + " " + unitSymbol(ref, f.unit_id);
    }
    labels.push(p.name + " · " + value.trim());
  }
  return labels;
}

export function parameterFields(ctx: Context, param: Parameter, units: Unit[], form: Form, filtering = false) {
  const { input, choice } = editControls;
  const name = param.name;
  const date = (key: string, label: string) => editDateField(label, form[key] ?? "", value => { form[key] = value; });
  switch (param.data_type) {
    case "text": return input(form, "text", name, filtering ? "包含文本" : "");
    case "boolean": return choice(ctx, form, "boolean", name, yesNo, "未选择");
    case "enum": return choice(ctx, form, "option_id", name,
      param.options.map(opt => ({ label: opt.label, value: opt.option_id })), "未选择");
    case "date": return filtering
      ? columns(date("date_start", "开始日期"), date("date_end", "结束日期"))
      : date("date", name);
    case "number":
    case "range": {
      const options = units.filter(u => u.dimension === param.unit_dimension);
      const unit = options.length ? choice(ctx, form, "unit_id", "参数单位", unitOptions(options), "默认单位") : null;
      if (param.data_type === "range") {
        return stack(columns(input(form, "range_start", "范围起点"), input(form, "range_end", "范围终点")), unit);
      }
      return filtering
        ? stack(columns(input(form, "number_min", "最小值", "不限"), input(form, "number_max", "最大值", "不限")), unit)
        : columns(input(form, "number", name), unit);
    }
  }
}

export function filtersDialog(
  ctx: Context, ref: ReferenceData, target: Section, applied: Form, conditions: Form[],
  apply: (form: Form, filters: Form[]) => void,
) {
  const { input, choice } = editControls;
  const draft = {...applied};
  const filters = conditions.map(f => ({...f}));
  const stock = target === "inventory";
  const state = stock ? "status" : "inventory_status";
  const update = (form: Form, filters: Form[]) => {
    try {
      apply(form, filters);
      ctx.close();
    } catch (e) {
      ctx.notice((e as Error).message, true);
    }
  };
  openEditor(ctx, stock ? "过滤库存" : "过滤资产", "sliders", () => stack(
    section(1, "基本条件",
      choice(ctx, draft, "category_id", "资产分类", categoryOptions(ref), "全部分类"),
      draft.category_id ? check("仅当前分类", draft.exact_category === "true", enabled => {
        draft.exact_category = enabled ? "true" : ""; ctx.redraw();
      }) : null,
      columns(choice(ctx, draft, "location_id", "位置", locationOptions(ref), "全部位置"),
        choice(ctx, draft, state, "库存状态", statusOptions(true), "全部状态")),
    ),
    stock ? section(2, "库存信息",
      columns(input(draft, "serial_number", "序列号", "不限"), input(draft, "batch_number", "批号", "不限")),
      columns(choice(ctx, draft, "has_location", "是否有位置", yesNo, "不限"),
        choice(ctx, draft, "has_batch", "是否有批号", yesNo, "不限")),
    ) : section(2, "资产信息",
      columns(input(draft, "manufacturer", "厂商", "不限"),
        choice(ctx, draft, "has_inventory", "是否有库存", yesNo, "不限")),
    ),
    ref.parameters.length ? section(3, "参数条件",
      ...filters.map((f, index) => {
        const p = ref.parameters.find(p => p.parameter_type_id === f.parameter_type_id);
        return inset(
          row(grow(muted(p ? p.name + " · " + p.code : "参数已失效")), button("移除", () => {
            filters.splice(index, 1); ctx.redraw();
          }, "ghost")),
          p ? parameterFields(ctx, p, ref.units, f, true) : null,
        );
      }),
      editSelect("添加参数条件", "", [
        { label: "选择参数", value: "" },
        ...ref.parameters.map(p => ({ label: p.name + " (" + p.code + ")", value: p.parameter_type_id })),
      ], id => {
        const p = ref.parameters.find(p => p.parameter_type_id === id);
        if (p) filters.push({parameter_type_id:id, unit_id:defaultUnit(p,ref.units)});
        ctx.redraw();
      }),
    ) : null,
  ), () => filterActions(ctx,
    () => update({keyword:applied.keyword || ""}, []),
    () => update(draft, filters),
  ));
}
