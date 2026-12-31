import { mount, signal, View } from "nsh";
import { muted } from "../ui";
import type { ReferenceData, StockItem } from "./model";
import { table, columns, defaultColumns } from "./table";
const ref: ReferenceData = {parameters:[],locations:[{location_id:"loc",name:"A 架",parent_location_id:null}],categories:[],units:[]};
const all = columns("inventory","basic",ref);
const visible = defaultColumns("inventory","basic",all);
const cols = all.filter(c => visible.has(c.key));
const item = {
  inventory_item_id:"i",asset_id:"a",status:"available",quantity_on_hand:1,serial_number:"P-1",location_id:"loc",
  asset:{name:"真空泵",model:"VT-6"},updated_at:"2026-12-11T12:00:00Z",
} as StockItem;
mount(() => {
  const selected = signal(false);
  const sort = signal("asset");
  const draw = () => table({
    mobile:false, cols, ref, records:[item], details:new Map(), sort:sort(), descending:false,
    onSort:key=>sort.set(key), selected:selected() ? new Map([["i",item]]) : new Map(),
    toggle:()=>selected.set(!selected()), open:()=>{},actions:()=>{},
  });
  return <View class="flex-1 p-4 gap-4 bg-background">{muted(selected() ? "已选 1" : "未选择")}{draw()}</View>;
});
