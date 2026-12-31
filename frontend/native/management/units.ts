import { formatDate } from "../date";
import { columns, editField, editSelect, openEditor, section } from "../editor";
import type { Context, Page } from "../types";
import { badge, button, check, muted, row, stack, text, title } from "../ui";
import { editButtons, entry, heading, listing, saveBar, searchList } from "./common";
import { dimensionGroups, unitPayload, type Unit, type UnitForm } from "./model";
import { DEFAULT_UNIT_DIMENSION, UNIT_DIMENSION_OPTIONS, unitDimensionLabel } from "./unitDimensions";

export function units(ctx: Context): Page {
  const path = ctx.collection("units");
  const list = searchList("单位");
  let items: Unit[] = [];

  function editor(unit?: Unit) {
    const form: UnitForm = {
      name: unit?.name ?? "", code: unit?.code ?? "", symbol: unit?.symbol ?? "",
      dimension: unit?.dimension ?? DEFAULT_UNIT_DIMENSION,
      scale_to_base: String(unit?.scale_to_base ?? 1), allow_decimal: unit?.allow_decimal ?? true,
    };
    openEditor(ctx, unit ? "编辑单位" : "新建单位", "ruler", () => stack(
      section(1, "基本信息",
        editField("单位名称", form.name, v => { form.name = v; }),
        columns(
          editField("单位代码", form.code, v => { form.code = v; }),
          editField("显示符号", form.symbol, v => { form.symbol = v; }),
        ),
      ),
      section(2, "换算规则",
        columns(
          editSelect("单位维度", form.dimension, UNIT_DIMENSION_OPTIONS, v => { form.dimension = v; }),
          editField("基础换算系数", form.scale_to_base, v => { form.scale_to_base = v; }),
        ),
        muted("例如 1 mm = 0.001 m，毫米的换算系数为 0.001。"),
        check("允许小数数量", form.allow_decimal, v => { form.allow_decimal = v; }),
      ),
    ), () => saveBar(ctx, () => unit
      ? ctx.api.patch(path + "/" + unit.unit_id, unitPayload(form))
      : ctx.api.post(path, unitPayload(form))));
  }

  function record(u: Unit) {
    return entry(heading(u.name, u.code), [
      ["符号", text(u.symbol)], ["基础换算系数", text(String(u.scale_to_base))],
      ["数量精度", row(badge(u.allow_decimal ? "允许小数" : "仅整数", u.allow_decimal ? "info" : "default"))],
      ["创建时间", text(formatDate(u.created_at))],
    ], editButtons(ctx, () => editor(u), path + "/" + u.unit_id,
      "单位", "确认删除「" + u.name + "」？资产或库存引用的单位无法删除。"));
  }
  return {
    async load() { items = await ctx.api.get<Unit[]>(path); },
    render: () => list(
      items, u => [u.name, u.code, u.symbol, u.dimension, unitDimensionLabel(u.dimension)],
      button("新建单位", () => editor(), "primary"),
      filtered => stack(...dimensionGroups(filtered, u => u.dimension).map(group =>
        stack(
          row(title(group.label), muted(group.dimension), badge(group.items.length + " 个单位")),
          listing(ctx, "单位", group.items.map(record)),
        ),
      )),
    ),
  };
}
