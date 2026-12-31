import { Text, View } from "nsh";
import { formatDate } from "../date";
import { icon } from "../icons";
import { canPrintLabels } from "../permissions";
import type { Context, Page } from "../types";
import { badge, button, card, divider, empty, grow, muted, pair, row, stack, text, title } from "../ui";
import { attachments, borrow, canBorrow, printLabels, type LabelSubject } from "../workflows/index";
import { editAsset, editItem, splitItem } from "./editors";
import { categoryPath, itemName, locationPath, modeName, states, stateTone, unitSymbol } from "./fields";
import { formatValue, lineage, numberText, type Asset, type ReferenceData, type StockItem } from "./model";

const typeNames = {
  text:"文本",number:"数字",range:"范围",date:"日期",boolean:"布尔",enum:"枚举",
};

export function labelFor(record: Asset | StockItem): LabelSubject {
  if ("inventory_item_id" in record) return {
    type:"item", resourceId:record.inventory_item_id, title:record.asset.name,
    subtitle:record.asset.model ?? record.asset.name, code:record.serial_number ?? record.batch_number,
  };
  return {
    type:"asset",resourceId:record.asset_id,title:record.name,subtitle:record.model ?? record.manufacturer,
  };
}

export function breadcrumbs(ctx: Context, ref: ReferenceData, category: string | null, location: string | null,
  filter?: (key: "category_id" | "location_id", id: string) => void) {
  const categories = lineage(category,ref.categories);
  const locations = lineage(location,ref.locations);
  if (!categories.length && !locations.length) return null;
  return row(
    categories.length ? icon("tree") : null,
    filter && categories.length ? button("全部分类", () => filter("category_id", ""), "ghost") : null,
    ...categories.map(c => button(c.name, () => filter
      ? filter("category_id", c.category_id) : ctx.go("/assets?category_id=" + c.category_id), "ghost")),
    locations.length ? icon("pin") : null,
    filter && locations.length ? button("全部位置", () => filter("location_id", ""), "ghost") : null,
    ...locations.map(l => button(l.name, () => filter
      ? filter("location_id", l.location_id) : ctx.go("/inventory?location_id=" + l.location_id), "ghost")),
  );
}

function stats(label: string, value: number, unit: string) {
  return <View class="flex-1 min-w-0 bg-muted rounded-md p-3 gap-1">
    <Text class="text-xs text-muted-foreground">{label}</Text>
    <Text class="text-lg font-semibold text-foreground">{numberText(value)}</Text>
    {unit ? muted(unit) : null}
  </View>;
}

function parameters(asset: Asset, ref: ReferenceData) {
  const params = asset.parameters ?? [];
  return card(
    row(title("参数信息"), badge(String(params.length))),
    params.length ? params.map(p => stack(
      divider(),
      row(grow(text(p.name),muted(p.code)),badge(typeNames[p.data_type]),
        grow(title(formatValue(p,ref.units)),muted(formatDate(p.updated_at)))),
    )) : muted("暂无参数值"),
  );
}

export function detail(ctx: Context, ref: ReferenceData, id: string, isItem: boolean): Page {
  const local = ctx.scope.kind === "local";
  const files = local ? attachments(ctx, isItem ? "item" : "asset", id) : null;
  let asset: Asset;
  let item: StockItem | undefined;
  function relatedItems() {
    const list = asset.inventory_items ?? [];
    const unit = unitSymbol(ref,asset.inventory_unit_id);
    return card(
      row(title("库存项"),badge(String(list.length))),
      list.length ? list.map(record => stack(
        divider(),
        <View class="flex-row items-center gap-3 hover:bg-muted py-1 rounded-md" role="button"
          onPress={() => ctx.go("/inventory/" + record.inventory_item_id)}>
          {grow(text(itemName(record)),muted(locationPath(ref,record.location_id)),
            record.batch_number && record.serial_number ? muted("批号 " + record.batch_number) : null)}
          {grow(text(numberText(record.quantity_on_hand) + " " + unit),
            muted("已分配 " + numberText(record.quantity_allocated)),muted(formatDate(record.updated_at)))}
          {badge(states[record.status] || record.status,stateTone(record.status))}
          {icon("next")}
        </View>,
      )) : muted("暂无库存项"),
    );
  }
  function render() {
    if (!asset) return empty("正在加载详情");
    const record = item ?? asset;
    const writable = ctx.writable && record.laboratory_id === ctx.labId;
    const unit = ref.units.find(unit => unit.unit_id === asset.inventory_unit_id);
    const symbol = unit?.symbol || "";
    const stock = item ?? asset.inventory_summary;
    const summary = card(
      row(grow(title(item ? itemName(item) : asset.name),
        muted(item ? item.asset.name : [asset.manufacturer,asset.model].filter(Boolean).join(" · "))),
        item ? badge(states[item.status] || item.status,stateTone(item.status)) : null,
        badge(modeName(record.tracking_mode))),
      row(stats("在库",stock.quantity_on_hand,symbol),stats("已分配",stock.quantity_allocated,symbol),
        stats("未分配",stock.quantity_on_hand - stock.quantity_allocated,symbol)),
      row(
        item ? button("查看资产", () => ctx.go("/assets/" + asset.asset_id)) : null,
        writable ? item
          ? button("编辑库存", () => editItem(ctx,ref,item), "primary")
          : button("编辑资产/参数", () => editAsset(ctx,ref,asset)) : null,
        writable && !item ? button("添加库存项", () => editItem(ctx,ref,undefined,asset), "primary") : null,
        writable && item?.tracking_mode === "quantity" ? button("拆分库存", () => splitItem(ctx,ref,item!)) : null,
        item && canBorrow(ctx,item) ? button("申请借用", () => borrow(ctx,item!), "primary") : null,
        local && canPrintLabels(ctx.user) ? button("打印标签", () => printLabels(ctx,[labelFor(record)])) : null,
      ),
    );
    const metadata = card(
      title("基本信息"),
      item ? pair("库存项 ID",item.inventory_item_id) : pair("资产 ID",asset.asset_id),
      pair("分类",categoryPath(ref,asset.category_id)),
      item ? stack(pair("序列号",item.serial_number),pair("批号",item.batch_number),
        pair("位置",locationPath(ref,item.location_id)),pair("最近盘点",formatDate(item.last_stocktake_at)))
        : pair("库存项",asset.inventory_summary.item_count),
      pair("公开备注",record.public_notes),
      writable ? pair("内部备注",record.internal_notes) : null,
      pair("创建时间",formatDate(record.created_at)),pair("更新时间",formatDate(record.updated_at)),
      divider(),item ? title("关联资产") : null,
      item ? pair("资产名称",asset.name) : null,
      pair("厂商",asset.manufacturer),pair("型号",asset.model),
      pair("默认单位",unit ? unit.name + " (" + symbol + ")" : "未知单位"),
    );
    const first = stack(metadata,files?.render());
    const second = stack(item ? null : relatedItems(),parameters(asset,ref));
    return stack(
      row(button(item ? "返回库存" : "返回资产", () => ctx.go(item ? "/inventory" : "/assets")),
        breadcrumbs(ctx,ref,asset.category_id,item?.location_id ?? null)),
      summary,
      ctx.mobile ? stack(first,second) :
        <View class="flex-row items-start gap-3">{grow(first)}{grow(second)}</View>,
    );
  }
  return {
    async load() {
      if (isItem) item = await ctx.api.get<StockItem>(ctx.collection("inventory-items/" + id));
      [asset] = await Promise.all([
        ctx.api.get<Asset>(ctx.collection("assets/" + (item?.asset_id ?? id)),{include:"parameters"}),
        files?.load(),
      ]);
    },
    render,
    dispose: () => files?.dispose(),
  };
}
