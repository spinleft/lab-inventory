import { computed, signal, View, windowSize, type JSX } from "nsh";
import { DatePicker } from "nsh/base";
import { editorLine, inputFrame, inputSurface } from "../controls";
import { editorActions, editLine } from "../editor";
import { icon } from "../icons";
import type { Context } from "../types";
import { badge, button, card, divider, empty, field, grow, muted, row, stack, text, title } from "../ui";

type Element = JSX.Element;

// Keep the input mounted while filtering. A full refresh restores the current query.
export function searchList(label: string) {
  let current = "";
  return function render<T>(
    items: T[], searchTerms: (item: T) => unknown[], actions: Element, results: (filtered: T[]) => Element,
  ) {
    const query = signal(current);
    const matches = computed(() => {
      const term = query().trim().toLowerCase();
      return term ? items.filter(item => searchTerms(item).join(" ").toLowerCase().includes(term)) : items;
    });
    function count() {
      const total = matches().length;
      return badge(total + (total === items.length ? " 项" : " / " + items.length + " 项"), "info");
    }
    const input = field("搜索" + label, current, value => { current = value; query.set(value); }, "输入关键词", {glyph: "search"});
    const counter = <View>{count()}</View>;
    return stack(
      windowSize().width < 640
        ? card(input, row(grow(counter), actions))
        : card(<View class="flex-row items-end gap-3">
          {grow(input)}
          <View class="h-10 justify-center">{counter}</View>
          {actions}
        </View>),
      <View>{matches().length ? results(matches()) : empty(query().trim() ? "没有匹配的" + label : "暂无" + label)}</View>,
    );
  };
}

export function entry(leading: Element, columns: [string, Element][], actions: Element) {
  return { leading, columns, actions };
}

// Each desktop column keeps the same width across groups. On a phone its label
// travels with the value so fields do not disappear as the viewport narrows.
export function listing(ctx: Context, first: string, rows: ReturnType<typeof entry>[], actionWidth = 128) {
  if (ctx.mobile || windowSize().width < 900) {
    return card(...rows.map(({ leading, columns, actions }, index) => stack(
      index ? divider() : null,
      leading,
      ...columns.map(([label, content]) =>
        <View class="flex-row items-start gap-2">
          <View class="w-24">{muted(label)}</View>
          {grow(content)}
        </View>),
      actions,
    )));
  }
  const line = (cells: Element[], actions: Element) => <View class="flex-row items-center gap-3">
    {cells.map(cell => <View class="flex-1 min-w-0 gap-1">{cell}</View>)}
    <View class="items-end" style={{ width: actionWidth }}>{actions}</View>
  </View>;
  return card(
    line([muted(first), ...rows[0].columns.map(([label]) => muted(label))], muted("操作")),
    ...rows.flatMap(({ leading, columns, actions }) => [
      divider(), line([leading, ...columns.map(([, content]) => content)], actions),
    ]),
  );
}

export function heading(name: string, detail?: string | null) {
  return <View class="gap-1">{title(name)}{detail ? muted(detail) : null}</View>;
}

export function value(label?: string | null) {
  return label ? text(label) : muted("未设置");
}

export function editDateField(label: string, initial: string, update: (v: string) => void, withTime = false) {
  const current = signal(initial);
  return editLine(label, <DatePicker testID={label} accessibilityLabel={label} cleanable
    value={current() || null} onChange={e => {
      const next = typeof e.value === "string" ? e.value : "";
      current.set(next);
      update(next);
    }}
    previousAccessibilityLabel="上个月" nextAccessibilityLabel="下个月"
    clearButtonAccessibilityLabel={"清除" + label} clearButton={icon("close")}
    clearButtonClass="px-3 py-2"
    timePrecision={withTime ? "minute" : null} hourCycle="h23"
    timeAccessibilityLabel={label + "时分"} timeLabel={muted("时间")}
    timeClass="mt-2 pt-2 border-t border-border" timeFieldClass="bg-muted p-1 rounded-md"
    segmentClass="text-foreground text-sm p-1 focus:bg-accent" separatorClass="text-foreground pointer-events-none"
    popupClass="p-3 bg-card rounded-md border border-border shadow-lg"
    backdropClass="bg-black/35" calendarClass="gap-2" headerClass="gap-2"
    itemClass="min-w-9 h-9 text-sm text-foreground text-center rounded hover:bg-muted selected:bg-primary selected:text-primary-foreground disabled:opacity-40 data-outside:opacity-40"
    trigger={<View class={"flex-row gap-2 items-center " + inputFrame + " " + editorLine} {...inputSurface()}>
      {grow(current() ? text(current().replace("T", " ")) : muted(withTime ? "选择日期和时间" : "选择日期"))}
      {!current() && icon("calendar", undefined, 16)}
    </View>}
  />);
}

export function saveBar(ctx: Context, save: () => Promise<unknown>, refreshScope = false, disabled = false) {
  return editorActions(ctx, () => ctx.run(async () => {
    await save();
    ctx.close();
    if (refreshScope) await ctx.reloadLabs();
    await ctx.refresh();
  }, "已保存"), "保存", disabled);
}

export function editButtons(ctx: Context, edit: () => void, path: string | null,
  label: string, description: string, refreshScope = false) {
  return row(
    button("编辑", edit, "ghost"),
    path ? button("删除", () => ctx.confirm("删除" + label, description, async () => {
      await ctx.api.delete(path);
      if (refreshScope) await ctx.reloadLabs();
      await ctx.refresh();
      ctx.notice(label + "已删除");
    }), "danger") : null,
  );
}
