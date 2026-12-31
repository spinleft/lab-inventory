import { expect, test } from "nsh/test";
import {
  type Category, type Parameter, type StockItem,
  assignedIds, parameterPayloads, formatValue, searchQuery, inventoryPayload,
  mergePayload, splitPayload, batchPayload, lineage, serials,
} from "./model";

const parameters: Parameter[] = (["number", "range", "boolean", "enum", "text", "date"] as const)
  .map(data_type => ({ data_type, name: data_type, parameter_type_id: data_type,
    code: data_type, unit_dimension: null, default_unit_id: null, options: [] }));
const categories: Category[] = [
  { category_id: "x", name: "器材", path: "x", parent_category_id: null, parameter_assignments: [
    { parameter_type_id: "number", applies_to_descendants: true },
    { parameter_type_id: "date", applies_to_descendants: false },
  ] },
  { category_id: "y", name: "电源", path: "x.y", parent_category_id: "x", parameter_assignments: [
    { parameter_type_id: "enum", applies_to_descendants: false },
  ] },
];

test("asset parameters follow category inheritance and preserve explicit removals", () => {
  expect([...assignedIds("y", categories)]).toEqual(["number", "enum"]);
  expect(lineage("y", categories).map(row => row.name)).toEqual(["器材","电源"]);
  expect(parameterPayloads(parameters, {
    number: { number: "0", unit_id: "V" }, range: {range_start:"1",range_end:"2"},
    boolean: { boolean: "false" }, enum: { option_id: "green" }, text: {text: " "},
  }, new Set(["text","old"]), new Set(["old"]))).toEqual([
    {parameter_type_id:"old",value:null}, {parameter_type_id:"number",value:{number:0,unit_id:"V"}},
    {parameter_type_id:"range",value:{range_start:1,range_end:2}},
    {parameter_type_id:"boolean",value:{boolean:false}}, {parameter_type_id:"enum",value:{option_id:"green"}},
    {parameter_type_id:"text",value:null},
  ]);
  expect(() => parameterPayloads(parameters, { range: { range_start: "5" } })).toThrow();
  expect(formatValue({data_type:"number", value:{number:42, unit_id:"u"}}, [{unit_id:"u",symbol:"pcs"}])).toBe("42 pcs");
});

test("asset and inventory filters retain false, zero, scope breadcrumbs and offset", () => {
  const query = searchQuery("assets", { category_id:"x", exact_category:"true", has_inventory:"false", keyword:"  显微镜  " },
    [{ parameter_type_id:"number", number_min:"0", unit_id:"mV" }, { parameter_type_id:"boolean",boolean:"false"}], parameters, 30);
  expect(query).toMatchObject({ category_id:"x", exact_category:true, has_inventory:false, keyword:"显微镜", limit:30, offset:30, include:"parameters" });
  expect(JSON.parse(String(query.parameter_filters))).toEqual([
    {parameter_type_id:"number",number_min:0,unit_id:"mV"}, {parameter_type_id:"boolean",boolean:false},
  ]);
  expect(searchQuery("inventory", { has_batch:"false", location_id:"l",status:"reserved" }, [], parameters, 0))
    .toEqual({has_batch:false, location_id:"l",status:"reserved",limit:30,offset:0});
  expect(() => searchQuery("inventory", {}, [{parameter_type_id:"date",date_start:"2026-08-06",date_end:"2026-02-01"}], parameters, 0)).toThrow();
  expect(() => searchQuery("assets", {}, [{parameter_type_id:"number",number_min:"a"}], parameters, 0)).toThrow();
});

test("serialized inventory binds attachments to serials in input order, never a shared batch", () => {
  const values = {serial_numbers:" A, B\nC ", status:"available"};
  expect(serials(values.serial_numbers)).toEqual(["A","B","C"]);
  const claim = {upload_id:"file",is_public:false,display_name:"attachment.pdf",description:null};
  expect(inventoryPayload(values, "serialized", false, [], new Map([["B", [claim]]]))).toMatchObject({
    serial_items:[{serial_number:"A"},{serial_number:"B",attachments:[claim]},{serial_number:"C"}],
  });
  expect(inventoryPayload(values,"serialized",false)).toMatchObject({serial_numbers:["A","B","C"]});
  expect(() => inventoryPayload(values,"serialized",false,[claim])).toThrow();
  expect(() => inventoryPayload({serial_mode:"count",count:"1.5"},"serialized",false)).toThrow();
  expect(inventoryPayload({serial_number:" A-1 "},"serialized",true)).toMatchObject({serial_number:"A-1"});
  expect(() => inventoryPayload({serial_number:""},"serialized",true)).toThrow();
});

test("quantity writes, split, merge and batch changes obey the laboratory inventory contract", () => {
  expect(inventoryPayload({quantity_on_hand:"12",batch_number:" B-99 "},"quantity",false))
    .toMatchObject({quantity_on_hand:12,quantity_allocated:0,batch_number:"B-99",location_id:null});
  expect(() => inventoryPayload({quantity_on_hand:"1",quantity_allocated:"2"},"quantity",true)).toThrow();
  const item = {inventory_item_id:"a", laboratory_id:"lab", asset_id:"asset", tracking_mode:"quantity",
    status:"available",location_id:"shelf",batch_number:"batch",quantity_on_hand:12,quantity_allocated:2} as StockItem;
  const second = {...item, inventory_item_id:"b"};
  expect(mergePayload([item,second],"b")).toEqual({target_inventory_item_id:"b",source_inventory_item_ids:["a"]});
  expect(() => mergePayload([item,{...second,asset_id:"other"}],"a")).toThrow();
  expect(() => splitPayload(item,{quantity:"11",status:"reserved"})).toThrow();
  expect(() => splitPayload(item,{quantity:"2"})).toThrow();
  expect(splitPayload(item,{quantity:"2",status:"reserved"})).toMatchObject({quantity:2,status:"reserved"});
  expect(batchPayload([item,second],{batch_number:"", location_id:"shelf"}))
    .toEqual({inventory_item_ids:["a","b"],batch_number:null,location_id:"shelf"});
});
