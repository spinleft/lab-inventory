import { signal, View } from "nsh";
import { formatDate } from "../date";
import { columns, editField, editSelect, openEditor, section } from "../editor";
import type { Context, Option, Page, Tone } from "../types";
import { badge, button, divider, empty, grow, muted, row, stack, text, title } from "../ui";
import { editButtons, editDateField, entry, heading, listing, saveBar, searchList, value } from "./common";
import {
  dataTypes, describeValue, dimensionGroups, numeric, parameterPayload, type DataType,
  type MigrationInput, type Parameter, type ParameterForm, type StoredValue, type Unit,
} from "./model";
import { DEFAULT_UNIT_DIMENSION, UNIT_DIMENSION_OPTIONS, unitDimensionLabel } from "./unitDimensions";

const typeOptions = Object.entries(dataTypes).map(([value, label]) => ({ value, label }));
const dimensions = [{ value: "", label: "无单位维度" }, ...UNIT_DIMENSION_OPTIONS];
const clearOption = { label: "留空删除", value: "" };
const typeTone: Partial<Record<DataType, Tone>> = {
  number: "info", range: "info", enum: "warning", boolean: "success",
};

function optionForm() {
  return { code: "", label: "", sort_order: "0" };
}

function parameterForm(p?: Parameter): ParameterForm {
  return {
    name: p?.name ?? "", code: p?.code ?? "", description: p?.description ?? "",
    data_type: p?.data_type ?? "number", default_unit_id: p?.default_unit_id ?? "",
    unit_dimension: p ? p.unit_dimension ?? "" : DEFAULT_UNIT_DIMENSION,
    options: p?.options.length ? p.options.map(o => ({ ...o, sort_order: String(o.sort_order) })) : [optionForm()],
  };
}

function optionFields(ctx: Context, form: ParameterForm, changed: () => void) {
  function add() {
    form.options.push(optionForm());
    ctx.redraw();
  }
  function remove(index: number) {
    form.options.splice(index, 1);
    if (!form.options.length) form.options.push(optionForm());
    ctx.redraw();
  }
  return section(2, "枚举选项",
    row(grow(muted("共 " + form.options.length + " 项")), button("添加选项", add)),
    ...form.options.map((option, index) => stack(
      index ? divider() : null,
      columns(
        editField("显示名称", option.label, v => { option.label = v; changed(); }),
        editField("代码", option.code, v => { option.code = v; changed(); }),
      ),
      row(
        grow(editField("排序", option.sort_order, v => { option.sort_order = v; })),
        button("删除选项", () => remove(index), "danger"),
      ),
    )),
  );
}

function migrationField(form: ParameterForm, label: string, input: MigrationInput, units: Option[]) {
  const unit = () => editSelect(label + "单位", input.unit_id ?? "",
    [{ value: "", label: "默认单位" }, ...units], id => { input.unit_id = id; });
  switch (form.data_type) {
    case "text": return editField(label, input.text ?? "", v => { input.text = v; });
    case "date": return editDateField(label, input.date ?? "", v => { input.date = v; });
    case "boolean": return editSelect(label, input.boolean ?? "", [
      clearOption, { label: "是", value: "true" }, { label: "否", value: "false" },
    ], v => { input.boolean = v; });
    case "number": return stack(
      editField(label, input.number ?? "", v => { input.number = v; }),
      unit(),
    );
    case "range": return stack(
      columns(
        editField(label + "起点", input.range_start ?? "", v => { input.range_start = v; }),
        editField(label + "终点", input.range_end ?? "", v => { input.range_end = v; }),
      ),
      unit(),
    );
    case "enum": return editSelect(label, input.option_code ?? "", [
      clearOption,
      ...form.options.filter(o => o.code.trim()).map(o => ({
        label: o.label.trim() || o.code.trim(), value: o.code.trim(),
      })),
    ], v => { input.option_code = v; });
  }
}

function editor(ctx: Context, path: string, units: Unit[], original?: Parameter) {
  const form = parameterForm(original);
  const inputs: Record<string, MigrationInput> = {};
  let stored: StoredValue[] | undefined;
  let reading = false;
  let failed = false;
  function migrating() { return !!original && original.data_type !== form.data_type; }
  function loadStored() {
    if (!original || stored || reading) return;
    const url = path + "/" + original.parameter_type_id + "/values";
    ctx.run(async () => {
      reading = true;
      failed = false;
      ctx.redraw();
      try {
        stored = await ctx.api.get<StoredValue[]>(url);
      } catch (error) {
        failed = true;
        throw error;
      } finally {
        reading = false;
        ctx.redraw();
      }
    });
  }
  function switchType(v: string) {
    form.data_type = v as DataType;
    if (numeric(form.data_type)) {
      form.unit_dimension ||= DEFAULT_UNIT_DIMENSION;
    } else {
      form.unit_dimension = "";
      form.default_unit_id = "";
    }
    if (migrating()) loadStored();
    ctx.redraw();
  }
  function chooseDimension(dimension: string) {
    form.unit_dimension = dimension;
    const allowed = (id?: string) => units.some(u => u.unit_id === id && u.dimension === dimension);
    if (!allowed(form.default_unit_id)) form.default_unit_id = "";
    for (const input of Object.values(inputs)) if (!allowed(input.unit_id)) input.unit_id = "";
    ctx.redraw();
  }
  function chooseUnit(id: string) {
    form.default_unit_id = id;
    const unit = units.find(u => u.unit_id === id);
    if (unit) chooseDimension(unit.dimension);
  }
  function save() {
    const payload = parameterPayload(form, original?.data_type, stored, inputs);
    return original
      ? ctx.api.patch(path + "/" + original.parameter_type_id, payload)
      : ctx.api.post(path, payload);
  }
  function migration(unitsForValues: Option[]) {
    if (failed) return stack(muted("读取现有参数值失败，无法保存。"), button("重新读取", loadStored));
    if (!stored) return muted("正在读取现有参数值…");
    if (!stored.length) return empty("该参数还没有录入值，可直接保存。");
    return stack(
      row(badge(stored.length + " 条待迁移", "warning"), muted("请逐条核对。留空会删除该资产上的旧值。")),
      ...stored.map((item, index) => {
        const input = inputs[item.value_id] ??= {};
        return stack(
          index ? divider() : null,
          row(grow(heading(item.asset_name, item.asset_model)), muted("原值"), text(describeValue(item, units))),
          migrationField(form, item.asset_name + "迁移后的值", input, unitsForValues),
        );
      }),
    );
  }
  openEditor(ctx, original ? "编辑资产参数" : "新建资产参数", "sliders", () => {
    const available = units.filter(u => !form.unit_dimension || u.dimension === form.unit_dimension)
      .map(u => ({ value: u.unit_id, label: u.name + " · " + u.symbol }));
    // Rebuild just the conversion choices while an enum option is being typed.
    const revision = signal(0);
    function targets() { revision(); return migration(available); }
    const details = numeric(form.data_type) ? section(2, "计量单位",
      columns(
        editSelect("单位维度", form.unit_dimension, dimensions, chooseDimension),
        editSelect("默认单位", form.default_unit_id, [{ value: "", label: "无默认单位" }, ...available], chooseUnit),
      ),
    ) : form.data_type === "enum" ? optionFields(ctx, form, () => revision.update(n => n + 1)) : null;
    return stack(
      section(1, "参数信息",
        columns(
          editField("参数名称", form.name, v => { form.name = v; }),
          editField("参数代码", form.code, v => { form.code = v; }),
        ),
        editSelect("数据类型", form.data_type, typeOptions, switchType),
        editField("描述", form.description, v => { form.description = v; }, "", false, true),
      ),
      details,
      migrating() ? section(details ? 3 : 2, "参数值迁移", <View>{targets()}</View>) : null,
    );
  }, () => saveBar(ctx, save, false, migrating() && (!stored || reading)));
}

export function parameters(ctx: Context): Page {
  const path = ctx.collection("asset-parameters");
  const list = searchList("资产参数");
  let items: Parameter[] = [];
  let units: Unit[] = [];
  let unitMap = new Map<string, Unit>();

  function searchTerms(p: Parameter) {
    const unit = unitMap.get(p.default_unit_id ?? "");
    return [
      p.code, p.name, p.description, p.data_type, dataTypes[p.data_type],
      p.unit_dimension, p.unit_dimension ? unitDimensionLabel(p.unit_dimension) : "无单位维度",
      unit?.name, unit?.symbol, ...p.options.map(o => o.label + " " + o.code),
    ];
  }
  function record(p: Parameter) {
    const unit = unitMap.get(p.default_unit_id ?? "");
    return entry(heading(p.name, p.code), [
      ["类型", row(badge(dataTypes[p.data_type], typeTone[p.data_type]))],
      ["默认单位", value(unit ? unit.name + " · " + unit.symbol : null)],
      ["更新时间", text(formatDate(p.updated_at))],
    ], editButtons(ctx, () => editor(ctx, path, units, p), path + "/" + p.parameter_type_id,
      "资产参数", "确认删除「" + p.name + "」？分类和资产的参数分配、已录入的参数值都会一起删除。"));
  }
  return {
    async load() {
      [items, units] = await Promise.all([ctx.api.get<Parameter[]>(path), ctx.api.get<Unit[]>(ctx.collection("units"))]);
      unitMap = new Map(units.map(u => [u.unit_id, u]));
    },
    render: () => list(items, searchTerms, button("新建参数", () => editor(ctx, path, units), "primary"),
      filtered => stack(...dimensionGroups(filtered, p => p.unit_dimension).map(group => stack(
        row(title(group.label), muted(group.dimension), badge(group.items.length + " 个参数")),
        listing(ctx, "参数", group.items.map(record)),
      )))),
  };
}
