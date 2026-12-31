import { Text, View } from "nsh";
import { formatDate } from "../date";
import { columns, editField, editSelect, filterActions, openEditor, section } from "../editor";
import type { Context, Page, Tone } from "../types";
import { badge, button, card, empty, grow, muted, pair, row, stack, text } from "../ui";
import { editDateField, entry, heading, listing } from "./common";
import { auditQuery, pageSize, type AuditForm } from "./model";

interface Log {
  created_at: string;
  actor_username: string | null;
  actor_user_id: string | null;
  resource_id: string | null;
  resource_type: string;
  action: string;
  details: unknown;
}
interface Results { items: Log[]; total: number }

const initial: AuditForm = {
  action: "", actor_user_id: "", resource_id: "", resource_type: "", created_from: "", created_to: "",
};
const actions = [
  { value: "", label: "全部" },
  { value: "create", label: "创建" },
  { value: "update", label: "更新" },
  { value: "delete", label: "删除" },
];
const tones: Record<string, Tone> = { create: "success", update: "warning", delete: "danger" };

export function audit(ctx: Context): Page {
  let offset = 0;
  let filters = initial;
  let results: Results = { items: [], total: 0 };

  // Commit filters and page number together with their results, only after a
  // successful response. A failed refresh keeps the previous page navigable.
  async function read(next: AuditForm, start: number) {
    results = await ctx.api.get<Results>("/audit-logs", auditQuery(next, start));
    filters = next;
    offset = start;
  }
  function apply(next: AuditForm, start = 0, close = false) {
    ctx.run(async () => {
      await read(next, start);
      if (close) ctx.close();
      ctx.redraw();
    });
  }
  function editFilters() {
    const form = { ...filters };
    openEditor(ctx, "筛选审计日志", "sliders", () => stack(
      section(1, "操作与资源",
        columns(
          editSelect("动作", form.action, actions, v => { form.action = v; }),
          editField("资源类型", form.resource_type, v => { form.resource_type = v; }, "user / laboratory"),
        ),
        columns(
          editField("操作者 ID", form.actor_user_id, v => { form.actor_user_id = v; }),
          editField("资源 ID", form.resource_id, v => { form.resource_id = v; }),
        ),
      ),
      section(2, "时间范围",
        editDateField("开始时间", form.created_from, v => { form.created_from = v; }, true),
        editDateField("结束时间", form.created_to, v => { form.created_to = v; }, true),
      ),
    ), () => filterActions(ctx, () => apply(initial, 0, true), () => apply(form, 0, true), "应用筛选"));
  }
  function details(log: Log) {
    ctx.modal("日志详情", () => stack(
      pair("时间", formatDate(log.created_at)),
      pair("操作者", log.actor_username ?? "系统"),
      pair("操作者 ID", log.actor_user_id),
      pair("动作", log.action),
      pair("资源类型", log.resource_type),
      pair("资源 ID", log.resource_id),
      <View selectable class="bg-muted p-3 rounded">
        <Text class="font-mono text-sm text-foreground">{JSON.stringify(log.details, null, 2)}</Text>
      </View>,
    ));
  }
  function record(log: Log) {
    return entry(heading(log.actor_username ?? "系统", formatDate(log.created_at)), [
      ["动作", row(badge(log.action, tones[log.action]))],
      ["资源", stack(text(log.resource_type), muted(log.resource_id ?? "无"))],
    ], button("查看", () => details(log)));
  }
  function render() {
    const page = Math.floor(offset / pageSize) + 1;
    const pages = Math.max(1, Math.ceil(results.total / pageSize));
    const count = Object.values(filters).filter(v => v.trim()).length;
    return stack(
      card(
        row(
          grow(muted("第 " + page + " / " + pages + " 页 · 共 " + results.total + " 条")),
          count ? badge(count + " 项筛选", "info") : null,
          count ? button("重置", () => apply(initial), "ghost") : null,
          button("筛选", editFilters, "primary"),
        ),
        row(
          button("上一页", () => apply(filters, offset - pageSize), "default", offset === 0),
          button("下一页", () => apply(filters, offset + pageSize), "default", page >= pages),
        ),
      ),
      results.items.length ? listing(ctx, "操作者", results.items.map(record), 72) : empty("当前筛选条件下没有审计日志"),
    );
  }
  return { load: () => read(filters, offset), render };
}
