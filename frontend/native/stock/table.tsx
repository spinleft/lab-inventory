import { type JSX, Scroll, Text, View } from "nsh";
import { formatDate } from "../date";
import { icon } from "../icons";
import { paper } from "../ledger";
import { badge, card, grow, muted, row, stack } from "../ui";
import { categoryPath, itemName, locationPath, states, stateTone, unitSymbol } from "./fields";
import { formatValue, numberText, type Asset, type ReferenceData, type Section, type StockItem } from "./model";

export type RecordRow = StockItem | Asset;
export type ViewMode = "basic" | "params";
export type Column = { key: string; label: string; width: number; locked?: boolean };

export function itemId(record: RecordRow) {
  return "inventory_item_id" in record ? record.inventory_item_id : record.asset_id;
}

export function columns(section: Section, view: ViewMode, ref: ReferenceData) {
  const inventory = section === "inventory";
  const cols: Column[] = [{key:"asset",label:"资产",width:144,locked:true}];
  if (inventory) cols.push({key:"item",label:"库存",width:124,locked:true});
  cols.push({key:"category",label:"分类",width:90});
  if (inventory) cols.push({key:"status",label:"状态",width:90}, {key:"location",label:"位置",width:102});
  if (view === "params") {
    for (const p of ref.parameters) cols.push({key:"p/" + p.parameter_type_id,label:p.name,width:112});
  } else if (inventory) {
    cols.push({key:"batch",label:"批号",width:90},{key:"serial",label:"序列号",width:118});
  } else {
    cols.push({key:"manufacturer",label:"厂商 / 型号",width:140},{key:"inventory",label:"库存",width:150});
  }
  cols.push({key:"updated_at",label:"更新时间",width:132});
  return cols;
}

export function defaultColumns(section: Section, view: ViewMode, all: Column[]) {
  const hidden = view === "params" && section === "inventory" ? ["category","updated_at"] : ["serial"];
  let n = 0;
  return new Set(all.filter(col => !hidden.includes(col.key) && (!col.key.startsWith("p/") || ++n <= 5)).map(c => c.key));
}

type Cell = { value: string; secondary?: string; sort?: string | number; status?: string };
function data(record: RecordRow, key: string, ref: ReferenceData, details: Map<string,Asset>): Cell {
  const isItem = "inventory_item_id" in record;
  const asset = isItem ? record.asset : record;
  const unit = unitSymbol(ref, asset.inventory_unit_id);
  if (key.startsWith("p/")) {
    const parent = isItem ? details.get(record.asset_id) : record;
    const param = parent?.parameters?.find(p => p.parameter_type_id === key.slice(2));
    return {value:param ? formatValue(param, ref.units) : ""};
  }
  if (key === "asset") return {
    value:asset.name, secondary:asset.model ?? asset.manufacturer ?? record.asset_id,
    sort:isItem ? [asset.name,asset.model,asset.manufacturer].join(" ") : asset.name,
  };
  if (key === "category") return {value:categoryPath(ref,asset.category_id)};
  if (key === "updated_at") return {value:formatDate(record.updated_at),sort:Date.parse(record.updated_at)};
  if (key === "manufacturer") return {
    value:asset.manufacturer || "—", secondary:asset.model ?? "", sort:[asset.manufacturer,asset.model].join(" "),
  };
  if (isItem) {
    switch (key) {
      case "item": {
        const amount = (n: number) => (numberText(n) + " " + unit).trim();
        return record.tracking_mode === "quantity"
          ? {
            value: amount(record.quantity_on_hand), sort: record.quantity_on_hand,
            secondary: "已分配 " + amount(record.quantity_allocated),
          }
          : {value:itemName(record), secondary:record.batch_number ? "批号 " + record.batch_number : amount(record.quantity_on_hand)};
      }
      case "status": return {value:states[record.status] ?? record.status,status:record.status,sort:record.status};
      case "location": return {value:locationPath(ref,record.location_id)};
      case "batch": return {value:record.batch_number ?? ""};
      case "serial": return {value:record.serial_number ?? ""};
    }
  } else if (key === "inventory") {
    const s = record.inventory_summary;
    return {
      value:(numberText(s.quantity_on_hand) + " " + unit).trim(),sort:s.quantity_on_hand,
      secondary:s.item_count + " 项 · 已分配 " + numberText(s.quantity_allocated),
    };
  }
  return {value:""};
}

function cell(c: Cell, strong: boolean) {
  if (c.status) return <View class="items-start">{badge(c.value,stateTone(c.status))}</View>;
  return <View class="gap-1 min-w-0">
    <Text class={strong ? "font-semibold text-foreground text-sm" : "text-sm text-foreground"} style={{numberOfLines:2}}>
      {c.value || "—"}
    </Text>
    {c.secondary ? <Text style={{numberOfLines:1}} class="text-xs text-muted-foreground">{c.secondary}</Text> : null}
  </View>;
}

function box(selected: boolean, label: string, click: () => void) {
  return <View class="w-10 h-10 justify-center items-center" role="checkbox" accessibilityLabel={label}
    accessibilityState={{checked:selected}} onPress={click}>
    <View class={selected
      ? "w-5 h-5 rounded-md bg-primary items-center justify-center"
      : "w-5 h-5 rounded-md border border-input bg-card"}>
      {selected ? <Text class="text-xs text-primary-foreground">✓</Text> : null}
    </View>
  </View>;
}

type Props = {
  mobile: boolean;
  cols: Column[];
  ref: ReferenceData;
  records: RecordRow[];
  details: Map<string, Asset>;
  sort: string;
  descending: boolean;
  onSort: (key: string) => void;
  selected: Map<string, RecordRow>;
  toggle?: (record?: RecordRow) => void;
  open: (record: RecordRow) => void;
  actions: (record: RecordRow) => void;
};

export function table(props: Props) {
  const {cols, records, ref, details, sort, selected, descending, toggle} = props;
  const rows = records.map(record => {
    const cells = cols.map(col => data(record,col.key,ref,details));
    const index = cols.findIndex(c => c.key === sort);
    const order = index < 0 ? data(record,sort,ref,details) : cells[index];
    return {record,cells,order:order.sort ?? order.value};
  }).sort((a,b) => {
    const result = typeof a.order === "number" && typeof b.order === "number"
      ? a.order - b.order : String(a.order).localeCompare(String(b.order),"zh-CN",{numeric:true});
    return descending ? -result : result;
  });
  const all = records.every(record => selected.has(itemId(record)));
  const selectAll = toggle ? box(all,"选择本页", () => toggle()) : null;
  function actions(record: RecordRow) {
    const label = "inventory_item_id" in record ? "库存 " + itemName(record) : "资产 " + record.name;
    return <View class="h-10 w-10 items-center justify-center rounded hover:bg-muted active:bg-accent"
      role="button" accessibilityLabel={label + " 操作"} onPress={() => props.actions(record)}>
      {icon("more")}
    </View>;
  }
  if (props.mobile) {
    return stack(
      row(selectAll, muted("按" + (cols.find(c => c.key === sort)?.label ?? "更新时间") + (descending ? "降序" : "升序"))),
      ...rows.map(({record,cells}) => {
        const checked = selected.has(itemId(record));
        return card(
          row(toggle ? box(checked,"选择 " + cells[0].value, () => toggle(record)) : null,
            grow(<View role="button" onPress={() => props.open(record)}>{cell(cells[0],true)}</View>),
            actions(record)),
          <View role="button" class="gap-2" onPress={() => props.open(record)}>
            {cols.slice(1).map((col,i) => <View class="flex-row gap-2 items-center">
              <View class="w-20">{muted(col.label)}</View>
              <View class="flex-1 min-w-0">{cell(cells[i+1],!!col.locked)}</View>
            </View>)}
          </View>,
        );
      }),
    );
  }
  const field = (col: Column, content: JSX.Element) => <View
    class="px-2 justify-center" style={{width:col.width, flexGrow:col.locked ? 2 : 1}}>{content}</View>;
  return <View class="rounded-md border border-border bg-card overflow-hidden" style={paper()}>
    <Scroll horizontal>
      <View class="min-w-full">
        <View class="flex-row bg-muted items-center px-1 min-h-11">
          {selectAll}
          {cols.map(col => field(col,
            <View role="button" accessibilityLabel={"按" + col.label + "排序"} class="py-3"
              onPress={() => props.onSort(col.key)}>
              <Text class={sort === col.key ? "font-semibold text-primary text-xs" : "text-xs text-muted-foreground"}>
                {col.label + (sort === col.key ? descending ? " ↓" : " ↑" : "")}
              </Text>
            </View>))}
          <View class="w-10 items-center">{muted("操作")}</View>
        </View>
        {rows.map(({record,cells}) => {
          const checked = selected.has(itemId(record));
          return <View class={checked
            ? "flex-row px-1 border-t border-border items-center bg-accent"
            : "flex-row px-1 border-t border-border items-center hover:bg-muted"}>
            {toggle ? box(checked, "选择 " + cells[0].value, () => toggle(record)) : null}
            <View class="flex-row grow py-3" role="button" onPress={() => props.open(record)}>
              {cols.map((col,index) => field(col,cell(cells[index],!!col.locked)))}
            </View>
            {actions(record)}
          </View>;
        })}
      </View>
    </Scroll>
  </View>;
}
