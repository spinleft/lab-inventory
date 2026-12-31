import type { Context, Page } from "../types";
import { canPrintLabels } from "../permissions";
import { badge, button, card, check, divider, empty, field, grow, muted, row, select, stack, text, title } from "../ui";
import { borrow, canBorrow, printLabels } from "../workflows/index";
import { breadcrumbs, detail, labelFor } from "./detail";
import { batchEdit, editAsset, editItem, mergeItems, splitItem } from "./editors";
import { filtersDialog, filterSummary, itemName, states } from "./fields";
import {
  PAGE_SIZE, searchQuery, type Asset, type Form, type ReferenceData, type Results, type Section, type StockItem,
} from "./model";
import { columns, defaultColumns, itemId, table, type Column, type RecordRow, type ViewMode } from "./table";

function browse(ctx: Context, ref: ReferenceData, section: Section): Page {
  const stock = section === "inventory";
  const name = stock ? "库存" : "资产";
  const endpoint = stock ? "inventory-items" : "assets";
  const canPrint = ctx.scope.kind === "local" && canPrintLabels(ctx.user);
  const writable = ctx.writable && ctx.scope.kind === "local";
  const selected = new Map<string,RecordRow>();
  const shown = new Map<ViewMode,Set<string>>();
  let results: Results<RecordRow> = {items:[],total:0};
  let details = new Map<string,Asset>();
  let view: ViewMode = "basic";
  let offset = 0;
  let sort = stock ? "updated_at" : "asset";
  let descending = false;
  let keyword = ctx.params.keyword ?? "";
  let form: Form = {
    keyword, category_id:ctx.params.category_id ?? "", exact_category:ctx.params.exact_category === "true" ? "true" : "",
    location_id:ctx.params.location_id ?? "",
  };
  if (stock && Object.hasOwn(states, ctx.params.status)) form.status = ctx.params.status;
  let filters: Form[] = [];
  let version = 0;
  let loading = false;
  let failure = "";

  async function load() {
    const request = ++version;
    loading = true;
    failure = "";
    try {
      await fetchPage(request);
    } catch (error) {
      if (request === version) failure = error instanceof Error ? error.message : "查询失败";
    } finally {
      if (request === version) loading = false;
    }
  }

  async function fetchPage(request: number): Promise<void> {
    const query = searchQuery(section,form,filters,ref.parameters,offset);
    const next = await ctx.api.get<Results<RecordRow>>(ctx.collection(endpoint),query);
    if (request !== version) return;
    if (!next.items.length && offset > 0 && offset >= next.total) {
      offset = Math.max(0, Math.ceil(next.total / PAGE_SIZE) - 1) * PAGE_SIZE;
      return fetchPage(request);
    }
    // An inventory row contains only the asset summary. Load parameters once
    // per asset on this page, and only while the parameter columns are shown.
    const byId = new Map<string,Asset>();
    if (stock && view === "params") {
      const ids = new Set(next.items.map(i => i.asset_id));
      await Promise.allSettled(Array.from(ids, async id => {
        const asset = await ctx.api.get<Asset>(ctx.collection("assets/" + id),{include:"parameters"});
        byId.set(id,asset);
      }));
    }
    if (request !== version) return;
    results = next;
    details = byId;
    for (const record of next.items) {
      if (selected.has(itemId(record))) selected.set(itemId(record), record);
    }
  }

  function reload() {
    // A newer read supersedes an in-flight search. Don't lock the whole
    // application or leave the previous page actionable under new criteria.
    void load().then(ctx.redraw);
    ctx.redraw();
  }

  function update(formValues: Form, params: Form[]) {
    // Validate the complete draft before closing the filter sheet.
    searchQuery(section,formValues,params,ref.parameters,0);
    form = formValues;
    filters = params;
    offset = 0;
    const link: Form = {};
    if (form.category_id) {
      link.category_id = form.category_id;
      if (form.exact_category === "true") link.exact_category = "true";
    }
    if (form.location_id) link.location_id = form.location_id;
    if (form.status) link.status = form.status;
    if (form.keyword) link.keyword = form.keyword;
    ctx.replaceParams(link);
    reload();
  }

  function changeView(next: ViewMode) {
    if (view === next) return;
    view = next;
    if (stock && next === "params") reload();
    else ctx.redraw();
  }

  function toggle(record?: RecordRow) {
    const targets = record ? [record] : results.items;
    const remove = targets.every(r => selected.has(itemId(r)));
    for (const r of targets) {
      if (remove) selected.delete(itemId(r));
      else selected.set(itemId(r),r);
    }
    ctx.redraw();
  }

  function erase(record: RecordRow) {
    const label = "inventory_item_id" in record ? itemName(record) : record.name;
    const warning = stock ? "此操作无法撤销。" : "关联的库存项和参数值也会被删除。";
    ctx.confirm("删除" + name, "确认删除「" + label + "」？" + warning, async () => {
      await ctx.api.delete(ctx.collection(endpoint + "/" + itemId(record)));
      selected.delete(itemId(record));
      ctx.notice(name + "已删除");
      await ctx.refresh();
    });
  }

  function open(record: RecordRow) {
    ctx.go("/" + section + "/" + itemId(record));
  }

  function actions(record: RecordRow) {
    const isItem = "inventory_item_id" in record;
    const label = isItem ? itemName(record) : record.name;
    const action = (task: () => void) => () => { ctx.close(); task(); };
    ctx.modal(label, () => stack(
      button("查看详情", action(() => open(record))),
      isItem && canBorrow(ctx,record) ? button("申请借用", action(() => borrow(ctx,record)), "primary") : null,
      canPrint ? button("打印标签",action(() => printLabels(ctx,[labelFor(record)]))) : null,
      writable ? stack(
        button("编辑" + name,action(() => isItem ? editItem(ctx,ref,record) : editAsset(ctx,ref,record))),
        !isItem ? button("添加库存项",action(() => editItem(ctx,ref,undefined,record))) : null,
        isItem && record.tracking_mode === "quantity"
          ? button("拆分库存",action(() => splitItem(ctx,ref,record))) : null,
        button("删除" + name,action(() => erase(record)), "danger"),
      ) : null,
    ));
  }

  function batchActions() {
    const records = Array.from(selected.values());
    const items = records.filter((r): r is StockItem => "inventory_item_id" in r);
    const clear = () => { selected.clear(); ctx.redraw(); };
    return row(
      badge("已选 " + selected.size + " 项","info"),
      canPrint ? button("打印标签", () => printLabels(ctx,records.map(labelFor))) : null,
      writable && stock ? row(
        button("批量修改", () => batchEdit(ctx,ref,items,clear)),
        items.length > 1 && items.every(i => i.tracking_mode === "quantity")
          ? button("合并库存", () => mergeItems(ctx,items,clear)) : null,
        button("批量删除", () => ctx.confirm("批量删除", "确认删除已选的 " + items.length + " 项库存？此操作无法撤销。", async () => {
          await ctx.api.post(ctx.collection("inventory-items/batch-delete"), {inventory_item_ids:items.map(itemId)});
          clear();
          await ctx.refresh();
        }), "danger"),
      ) : null,
      button("清空选择",clear,"ghost"),
    );
  }

  function configure(all: Column[], current: Set<string>) {
    let draft = new Set(current);
    let key = sort;
    let desc = descending;
    ctx.modal("显示与排序", () => stack(
      select("排序字段",key,all.map(c => ({label:c.label,value:c.key})), value => { key = value; }),
      check("降序",desc, value => { desc = value; }),
      divider(),title("显示列"),
      ...all.map(col => col.locked ? row(text(col.label),badge("固定")) :
        check(col.label,draft.has(col.key), enabled => {
          if (enabled) draft.add(col.key); else draft.delete(col.key);
        })),
      row(
        button("恢复默认", () => {
          draft = defaultColumns(section,view,all);
          key = stock ? "updated_at" : "asset"; desc = false; ctx.redraw();
        }),
        button("应用", () => {
          shown.set(view,draft); sort = key; descending = desc;
          ctx.close(); ctx.redraw();
        }, "primary"),
      ),
    ));
  }

  function render() {
    const all = columns(section,view,ref);
    const visible = shown.get(view) ?? defaultColumns(section,view,all);
    const cols = all.filter(col => col.locked || visible.has(col.key));
    const count = filters.length + Object.entries(form).filter(([key,value]) =>
      key !== "keyword" && key !== "exact_category" && value).length;
    const pages = Math.max(1, Math.ceil(results.total / PAGE_SIZE));
    const page = Math.floor(offset / PAGE_SIZE) + 1;
    const search = () => update({...form,keyword:keyword.trim()},filters);
    const pager = row(
      muted("第 " + page + " / " + pages + " 页"),
      button("上一页", () => {offset -= PAGE_SIZE; reload();}, "default", page <= 1),
      button("下一页", () => {offset += PAGE_SIZE; reload();}, "default", page >= pages),
    );
    const searchField = field("", keyword, value => { keyword = value; }, "搜索" + name, {glyph: "search", onSubmit: search});
    const controls = row(
      button(count ? "过滤条件 · " + count : "过滤条件", () => filtersDialog(ctx,ref,section,form,filters,update)),
      button("显示与排序", () => configure(all,visible)),
    );
    function content() {
      if (loading) return muted("正在查询" + name + "…");
      if (failure) return card(title("查询失败"), text(failure), button("重试",reload));
      return stack(
        row(grow(muted("共 " + results.total + " 项" + name)), pages > 1 ? pager : null),
        stock && view === "params" && results.items.some(item => !details.has(item.asset_id))
          ? row(badge("部分资产参数未加载", "warning"), button("重试", reload)) : null,
        selected.size ? batchActions() : null,
        results.items.length ? table({
          mobile:ctx.mobile, records:results.items, ref, cols, details, selected, sort, descending,
          toggle:canPrint || (stock && writable) ? toggle : undefined, open, actions,
          onSort: key => {
            descending = sort === key ? !descending : false;
            sort = key;
            ctx.redraw();
          },
        }) : empty(count || form.keyword ? "没有符合条件的" + name : "当前实验室暂无" + name),
      );
    }
    return stack(
      card(
        row(button("基本信息", () => changeView("basic"), view === "basic" ? "selected" : "ghost"),
          button("参数信息", () => changeView("params"), view === "params" ? "selected" : "ghost"),
          grow(),writable ? button("添加" + name,() => stock ? editItem(ctx,ref) : editAsset(ctx,ref), "primary") : null),
        row(grow(searchField),button("查询",search),
          form.keyword ? button("清空", () => { keyword = ""; search(); }, "ghost") : null,
          !ctx.mobile ? controls : null),
        ctx.mobile ? controls : null,
        breadcrumbs(ctx,ref,form.category_id,form.location_id,(key,id) => {
          const next = {...form, [key]:id};
          if (key === "category_id") delete next.exact_category;
          update(next,filters);
        }),
        count ? row(...filterSummary(ref,form,filters).map(label => badge(label,"info")),
          button("清除过滤", () => update({keyword:form.keyword},[]), "ghost")) : null,
      ),
      content(),
    );
  }

  return { load, render, dispose: () => { version++; selected.clear(); } };
}

export function createStock(ctx: Context): Page {
  if (!ctx.labId) return {render: () => empty("请先选择实验室")};
  const [,section,id] = ctx.path.split("/");
  const ref: ReferenceData = {categories:[],locations:[],parameters:[],units:[]};
  const page = id ? detail(ctx,ref,id,section === "inventory") : browse(ctx,ref,section as Section);
  let missing = "";
  async function lookup<K extends keyof ReferenceData>(key: K, path: string, label: string) {
    try {
      ref[key] = await ctx.api.get<ReferenceData[K]>(ctx.collection(path));
      return "";
    } catch {
      // Keep the last successful lookup so a partial outage doesn't blank the list.
      return label;
    }
  }
  return {
    async load() {
      const failures = await Promise.all([
        lookup("categories","asset-categories","分类"),
        lookup("locations","locations","位置"),
        lookup("parameters","asset-parameters","参数"),
        lookup("units","units","单位"),
      ]);
      missing = failures.filter(Boolean).join("、");
      await page.load?.();
    },
    render: () => missing ? stack(
      row(badge("部分信息未更新","warning"),button("重试加载" + missing,ctx.refresh)),
      page.render(),
    ) : page.render(),
    dispose:page.dispose,
  };
}
