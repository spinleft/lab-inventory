import { columns, editLine, editNote, editorActions, editSelect, inset, openEditor, quantityField, section } from "../editor";
import type { Context } from "../types";
import { badge, button, check, grow, muted, row, stack, text, title } from "../ui";
import { uploader, type Uploader } from "../workflows/index";
import {
  assignedIds, batchPayload, inventoryPayload, mergePayload, parameterPayloads, serials, splitPayload,
  type Asset, type Form, type ReferenceData, type Results, type StockItem,
} from "./model";
import {
  categoryOptions, defaultUnit, editControls, itemName, locationOptions, modeName,
  parameterFields, statusOptions, unitOptions, unitSymbol,
} from "./fields";

const {input, choice} = editControls;

function footer(ctx: Context, save: () => Promise<void>, label = "保存") {
  return editorActions(ctx, () => ctx.run(save), label);
}

function notes(form: Form) {
  return columns(
    editNote("公开备注", form.public_notes, v => form.public_notes = v, "如使用提示、适用场景", "eye"),
    editNote("内部备注", form.internal_notes, v => form.internal_notes = v, "如维护记录、交接事项", "lock"),
  );
}

export function editAsset(ctx: Context, ref: ReferenceData, asset?: Asset) {
  if (!ctx.writable) return;
  const form: Form = {
    name: asset?.name ?? "", category_id: asset?.category_id ?? "",
    tracking_mode: asset?.tracking_mode ?? "quantity",
    inventory_unit_id: asset?.inventory_unit_id ?? ref.units[0]?.unit_id ?? "",
    manufacturer: asset?.manufacturer ?? "", model: asset?.model ?? "",
    internal_notes: asset?.internal_notes ?? "", public_notes: asset?.public_notes ?? "",
  };
  const files = asset ? undefined : uploader(ctx);
  const values = new Map(asset?.parameters?.map(p => [p.parameter_type_id, p.value]));
  const inputs: Record<string, Form> = {};
  for (const p of ref.parameters) {
    const id = p.parameter_type_id;
    const v = values.get(id);
    inputs[id] = v
      ? Object.fromEntries(Object.entries(v).map(([k,value]) => [k,String(value ?? "")]))
      : {unit_id:defaultUnit(p, ref.units)};
  }
  const removed = new Set<string>();
  const inherited = assignedIds(form.category_id, ref.categories);
  const extras = new Set([...values.keys()].filter(id => !inherited.has(id)));

  const save = async () => {
    if (!form.name.trim()) throw Error("请填写资产名称");
    if (!form.inventory_unit_id) throw Error("请先选择默认单位");
    const visible = assignedIds(form.category_id, ref.categories);
    const changes = parameterPayloads(
      ref.parameters.filter(p => visible.has(p.parameter_type_id) || extras.has(p.parameter_type_id)),
      inputs, new Set(values.keys()), new Set([...removed].filter(id => !visible.has(id))),
    );
    const claims = files?.claims();
    const payload = {
      name: form.name.trim(), category_id: form.category_id || null,
      inventory_unit_id: form.inventory_unit_id, tracking_mode: form.tracking_mode,
      manufacturer: form.manufacturer.trim() || null, model: form.model.trim() || null,
      public_notes: form.public_notes.trim() || null, internal_notes: form.internal_notes.trim() || null,
      parameters: changes, attachments: claims?.length ? claims : undefined,
    };
    if (asset) {
      await ctx.api.patch(ctx.collection("assets/" + asset.asset_id), payload);
      ctx.close();
      ctx.notice("资产已更新");
      await ctx.refresh();
    } else {
      const created = await ctx.api.post<Asset>(ctx.collection("assets"), payload);
      files?.commit();
      ctx.close();
      ctx.go("/assets/" + created.asset_id);
    }
  };
  openEditor(ctx, asset ? "编辑资产" : "添加资产", "box", () => {
    const assigned = assignedIds(form.category_id, ref.categories);
    const available = ref.parameters.filter(p => !assigned.has(p.parameter_type_id) && !extras.has(p.parameter_type_id));
    const locked = asset && asset.inventory_summary.item_count > 0;
    return stack(
      section(1, "基本信息",
        columns(input(form, "name", "资产名称", "填写资产名称"),
          choice(ctx, form, "category_id", "资产分类", categoryOptions(ref), "无分类")),
        columns(input(form, "model", "型号", "选填"), input(form, "manufacturer", "厂商", "选填")),
      ),
      section(2, "库存管理",
        columns(locked ? editLine("管理模式", row(badge(modeName(asset.tracking_mode))))
          : choice(ctx, form, "tracking_mode", "管理模式", [
            {label:"数量管理",value:"quantity"}, {label:"序列号管理",value:"serialized"},
          ]),
          choice(ctx, form, "inventory_unit_id", "默认单位", unitOptions(ref.units))),
        locked ? muted("已有库存，无法更改管理模式") : null,
        !ref.units.length ? muted("请先为实验室添加计量单位") : null,
      ),
      ref.parameters.length ? section(3, "参数值",
        asset ? muted("清空已填写的值会删除该参数值") : null,
        ...ref.parameters.flatMap(p => {
          const id = p.parameter_type_id;
          if (!assigned.has(id) && !extras.has(id)) return [];
          return [inset(
            row(grow(muted(p.name + " · " + p.code)), assigned.has(id) ? badge("分类参数") :
              button("移除", () => {
                extras.delete(id);
                if (values.has(id)) removed.add(id);
                inputs[id] = {unit_id:defaultUnit(p,ref.units)};
                ctx.redraw();
              }, "ghost")),
            parameterFields(ctx, p, ref.units, inputs[id]),
          )];
        }),
        available.length ? editSelect("添加额外参数", "", [
          {label:"选择参数",value:""},
          ...available.map(p => ({label:p.name + " (" + p.code + ")",value:p.parameter_type_id})),
        ], id => {
          if (id) { extras.add(id); removed.delete(id); ctx.redraw(); }
        }) : null,
      ) : null,
      notes(form), files?.render(),
    );
  }, () => footer(ctx, save), () => files?.dispose());
}

function itemForm(item?: StockItem): Form {
  return {
    batch_number: item?.batch_number ?? "", location_id: item?.location_id ?? "", status: item?.status ?? "available",
    internal_notes: item?.internal_notes ?? "", public_notes: item?.public_notes ?? "",
    quantity_on_hand: String(item?.quantity_on_hand ?? ""), quantity_allocated: String(item?.quantity_allocated ?? 0),
    serial_mode: "serials", serial_number: item?.serial_number ?? "", count: "1", serial_numbers: "",
  };
}

function inventoryFields(ctx: Context, ref: ReferenceData, form: Form) {
  return stack(
    section(2, "存放与状态",
      columns(choice(ctx, form, "status", "状态", statusOptions(form.status === "borrowed")),
        choice(ctx, form, "location_id", "位置", locationOptions(ref), "未设置")),
      input(form, "batch_number", "批号", "选填"),
    ),
    notes(form),
  );
}

export function editItem(ctx: Context, ref: ReferenceData, item?: StockItem, fixedAsset?: Asset) {
  if (!ctx.writable) return;
  const form = itemForm(item);
  const search: Form = {};
  const files = item ? undefined : uploader(ctx);
  const uploads = new Map<string, Uploader>();
  let selected = fixedAsset;
  let matches: Asset[] = [];
  const findAssets = async () => {
    matches = [];
    try {
      const result = await ctx.api.get<Results<Asset>>(ctx.collection("assets"),
        { keyword: search.keyword?.trim(), limit: 50, offset: 0 });
      matches = result.items;
    } finally {
      // Saving must use the same current search result that the picker displays.
      selected = matches.find(a => a.asset_id === selected?.asset_id);
      ctx.redraw();
    }
  };
  const picker = () => stack(
    row(grow(input(search, "keyword", "搜索资产", "名称或型号")), button("查找", () => ctx.run(findAssets))),
    editSelect("资产", selected?.asset_id ?? "", [
      {label:"选择资产", value:""},
      ...matches.map(a => ({label: [a.name,a.model,a.manufacturer].filter(Boolean).join(" · "), value:a.asset_id})),
    ], id => {
      selected = matches.find(a => a.asset_id === id);
      ctx.redraw();
    }),
  );
  const showSerialUploads = () => {
    const ids = new Set(serials(form.serial_numbers));
    if (!ids.size) return ctx.notice("请先输入序列号", true);
    for (const id of ids) if (!uploads.has(id)) uploads.set(id, uploader(ctx));
    ctx.redraw();
  };
  const fields = () => {
    const source = item ?? selected;
    if (!source) return null;
    const unit = unitSymbol(ref, item?.asset.inventory_unit_id ?? selected!.inventory_unit_id);
    const name = item ? item.asset.name : selected!.name;
    const manual = source.tracking_mode === "serialized" && !item && form.serial_mode === "serials";
    return stack(
      section(1, name + " · " + modeName(source.tracking_mode),
        source.tracking_mode === "quantity"
          ? columns(
            quantityField("库存数量", form.quantity_on_hand, v => form.quantity_on_hand = v, unit),
            quantityField("已分配数量", form.quantity_allocated, v => form.quantity_allocated = v, unit),
          )
          : item ? input(form, "serial_number", "序列号")
          : stack(
            choice(ctx, form, "serial_mode", "创建方式", [
              {label:"输入序列号",value:"serials"}, {label:"自动生成 #N",value:"count"},
            ]),
            manual ? stack(
              input(form, "serial_numbers", "序列号", "每行一个，或用逗号分隔", true),
              button("按序列号添加附件", showSerialUploads),
              ...Array.from(uploads, ([sn, upload]) => inset(title(sn), upload.render())),
            ) : input(form, "count", "创建数量"),
          )),
      inventoryFields(ctx, ref, form), manual ? null : files?.render(),
    );
  };

  const save = async () => {
    const source = item ?? selected;
    if (!source) throw Error("请选择资产");
    const manual = source.tracking_mode === "serialized" && form.serial_mode === "serials" && !item;
    const ids = new Set(manual ? serials(form.serial_numbers) : []);
    for (const [id, upload] of uploads) {
      if (upload.count() && !ids.has(id)) throw Error("请移除序列号 " + id + " 的附件，或恢复序列号");
    }
    if (manual && files?.count()) throw Error("请先从原创建方式中移除共用附件");
    const bySerial = new Map(Array.from(uploads, ([sn, upload]) => [sn,upload.claims()] as const));
    const payload = inventoryPayload(form, source.tracking_mode, !!item, files?.claims(), bySerial);
    if (item) await ctx.api.patch(ctx.collection("inventory-items/" + item.inventory_item_id), payload);
    else await ctx.api.post(ctx.collection("assets/" + source.asset_id + "/inventory-items"), payload);
    files?.commit();
    for (const upload of uploads.values()) upload.commit();
    ctx.close();
    ctx.notice(item ? "库存已更新" : "库存已创建");
    await ctx.refresh();
  };
  const needsAsset = !item && !fixedAsset;
  openEditor(ctx, item ? "编辑库存" : "添加库存", "stock", () => stack(
    needsAsset ? picker() : null, fields(),
  ), () => footer(ctx, save), () => {
    files?.dispose();
    for (const upload of uploads.values()) upload.dispose();
  });
  if (needsAsset) void ctx.run(findAssets);
}

export function splitItem(ctx: Context, ref: ReferenceData, item: StockItem) {
  const form = itemForm(item);
  openEditor(ctx, "拆分库存", "stock", () => stack(
    section(1, item.asset.name + " · " + itemName(item),
      input(form, "quantity", "拆分数量", "最多 " + (item.quantity_on_hand - item.quantity_allocated)),
      muted("请修改批号、位置或状态。若有相同条件的库存，数量将合并到已有记录。")),
    inventoryFields(ctx, ref, form),
  ), () => footer(ctx, async () => {
    await ctx.api.post(ctx.collection("inventory-items/" + item.inventory_item_id + "/split"), splitPayload(item,form));
    ctx.close();
    ctx.notice("库存已拆分");
    await ctx.refresh();
  }, "确认拆分"));
}

export function batchEdit(ctx: Context, ref: ReferenceData, items: StockItem[], done: () => void) {
  const fields = { location_id:"位置", batch_number:"批号", status:"状态", public_notes:"公开备注", internal_notes:"内部备注" };
  const form: Form = {};
  openEditor(ctx, "批量修改库存", "stock", () => stack(
    text("已选择 " + items.length + " 项库存"),
    muted("仅修改勾选的字段。勾选后留空会清除原值。"),
    ...Object.entries(fields).map(([key, label]) => stack(
      check("修改" + label, key in form, selected => {
        if (!selected) delete form[key];
        else form[key] = key === "status" ? "available" : "";
        ctx.redraw();
      }),
      !(key in form) ? null : key === "location_id"
        ? choice(ctx, form, key, label, locationOptions(ref), "未设置")
        : key === "status" ? choice(ctx, form, key, label, statusOptions(false)) : input(form, key, label),
    )),
  ), () => footer(ctx, async () => {
    await ctx.api.patch(ctx.collection("inventory-items/batch"), batchPayload(items,form));
    done();
    ctx.close();
    await ctx.refresh();
  }, "保存修改"));
}

export function mergeItems(ctx: Context, items: StockItem[], done: () => void) {
  const form = {target:items[0].inventory_item_id};
  openEditor(ctx, "合并库存", "stock", () => stack(
    text(items[0].asset.name + " · " + items.length + " 项"),
    choice(ctx, form, "target", "保留库存项", items.map(i => ({
      label: itemName(i) + " · " + i.quantity_on_hand + " · " + i.inventory_item_id.slice(-8), value:i.inventory_item_id,
    }))),
    muted("其余库存项将被删除，数量、已分配数量及附件会转入保留项。"),
  ), () => footer(ctx, async () => {
    await ctx.api.post(ctx.collection("inventory-items/merge"), mergePayload(items,form.target));
    done();
    ctx.close();
    await ctx.refresh();
  }, "确认合并"));
}
