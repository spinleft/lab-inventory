import { Text, View } from "nsh";
import { formatDate } from "../date";
import { columns, editField, editSelect, openEditor, section } from "../editor";
import { icon } from "../icons";
import type { Context, Page } from "../types";
import { badge, button, check, divider, empty, grow, muted, row, stack, text } from "../ui";
import { editButtons, entry, listing, saveBar } from "./common";
import {
  assignmentsPayload, branches, named, parentChoices,
  type Assignment, type AssignmentForm, type Parameter,
} from "./model";

interface NodeData {
  name: string;
  code: string;
  path: string;
  description: string | null;
  updated_at: string;
}
interface Category extends NodeData {
  category_id: string;
  parent_category_id: string | null;
  parameter_assignments: Assignment[];
}
interface Location extends NodeData {
  location_id: string;
  parent_location_id: string | null;
}
interface TreeNode extends NodeData {
  id: string;
  parent: string | null;
  assignments: Assignment[];
}

function assignmentFields(ctx: Context, assignments: AssignmentForm[], parameters: Parameter[]) {
  const next = parameters.find(p => !assignments.some(a => a.parameter_type_id === p.parameter_type_id));
  function add() {
    if (!next) return;
    assignments.push({
      parameter_type_id: next.parameter_type_id,
      is_required: true, applies_to_descendants: true, sort_order: "0",
    });
    ctx.redraw();
  }
  return section(2, "附带参数",
    row(
      grow(muted(assignments.length ? "已绑定 " + assignments.length + " 项"
        : parameters.length ? "未绑定参数" : "请先在资产参数中建立参数。")),
      button("添加参数", add, "default", !next),
    ),
    ...assignments.map((item, index) => {
      const available = parameters.filter(p => !assignments.some(a =>
        a !== item && a.parameter_type_id === p.parameter_type_id));
      return stack(
        index ? divider() : null,
        columns(
          editSelect("参数", item.parameter_type_id, available.map(p => ({
            value: p.parameter_type_id, label: p.name + " · " + p.code,
          })), v => { item.parameter_type_id = v; ctx.redraw(); }),
          editField("排序", item.sort_order, v => { item.sort_order = v; }),
        ),
        row(
          check("必填", item.is_required, v => { item.is_required = v; }),
          check("适用于子分类", item.applies_to_descendants, v => { item.applies_to_descendants = v; }),
          button("删除附带参数", () => { assignments.splice(index, 1); ctx.redraw(); }, "danger"),
        ),
      );
    }),
  );
}

export function treePage(ctx: Context, category: boolean): Page {
  const label = category ? "分类" : "位置";
  const fullName = category ? "资产分类" : label;
  const path = ctx.collection(category ? "asset-categories" : "locations");
  const expanded = new Set<string>();
  let nodes: TreeNode[] = [];
  let parameters: Parameter[] = [];

  async function load() {
    if (category) {
      const [items, definitions] = await Promise.all([
        ctx.api.get<Category[]>(path), ctx.api.get<Parameter[]>(ctx.collection("asset-parameters")),
      ]);
      nodes = items.map(n => ({
        ...n, id: n.category_id, parent: n.parent_category_id, assignments: n.parameter_assignments ?? [],
      }));
      parameters = definitions;
    } else {
      const items = await ctx.api.get<Location[]>(path);
      nodes = items.map(n => ({ ...n, id: n.location_id, parent: n.parent_location_id, assignments: [] }));
    }
  }

  function editor(node?: TreeNode, parentId?: string) {
    const form = {
      name: node?.name ?? "", code: node?.code ?? "", description: node?.description ?? "",
      parent: node?.parent ?? parentId ?? "",
    };
    const assignments = (node?.assignments ?? []).map(a => ({ ...a, sort_order: String(a.sort_order) }));
    const parents = [
      { value: "", label: "无上级" + label },
      ...branches(parentChoices(nodes, node?.path)).map(n => ({
        value: n.id, label: "　".repeat(n.depth) + n.name + " · " + n.path,
      })),
    ];
    async function save() {
      const common = named(form.name, form.code, form.description);
      const payload = category
        ? { ...common, parent_category_id: form.parent || null, parameter_assignments: assignmentsPayload(assignments) }
        : { ...common, parent_location_id: form.parent || null };
      if (node) await ctx.api.patch(path + "/" + node.id, payload);
      else await ctx.api.post(path, payload);
      if (form.parent) expanded.add(form.parent);
    }
    openEditor(ctx, (node ? "编辑" : "新建") + fullName, category ? "tree" : "pin", () => stack(
      section(1, label + "信息",
        editSelect("上级" + label, form.parent, parents, v => { form.parent = v; }),
        columns(
          editField(label + "名", form.name, v => { form.name = v; }),
          editField(label + "代码", form.code, v => { form.code = v; }, "同级下唯一"),
        ),
        editField("描述", form.description, v => { form.description = v; }, "", false, true),
      ),
      category ? assignmentFields(ctx, assignments, parameters) : null,
    ), () => saveBar(ctx, save));
  }

  function render() {
    const visible = branches(nodes, expanded);
    const allOpen = visible.length === nodes.length;
    function toggleAll() {
      if (allOpen) expanded.clear();
      else for (const n of nodes) if (n.parent) expanded.add(n.parent);
      ctx.redraw();
    }
    return stack(
      row(
        grow(badge(nodes.length + " 个" + label, "info")),
        nodes.some(n => !!n.parent) ? button(allOpen ? "全部收起" : "全部展开", toggleAll, "ghost") : null,
        button("新建" + label, () => editor(), "primary"),
      ),
      !visible.length ? empty("当前实验室还没有" + fullName) : listing(ctx, label, visible.map(n => {
        const open = expanded.has(n.id);
        const descendants = n.hasChildren ? nodes.length - parentChoices(nodes, n.path).length - 1 : 0;
        function toggle() {
          if (open) expanded.delete(n.id);
          else expanded.add(n.id);
          ctx.redraw();
        }
        const target = category
          ? "/assets?category_id=" + encodeURIComponent(n.id) + "&exact_category=true"
          : "/inventory?location_id=" + encodeURIComponent(n.id);
        const leading = <View class="flex-row items-start gap-1" style={{ paddingLeft: Math.min(n.depth, 4) * 10 }}>
          {n.hasChildren && <View class="h-9 w-9 items-center justify-center rounded hover:bg-muted"
            role="button" onPress={toggle} accessibilityState={{ expanded: open }}
            accessibilityLabel={(open ? "收起" : "展开") + label}>{icon(open ? "down" : "next")}</View>}
          <View role="button" onPress={() => ctx.go(target)}
            accessibilityLabel={"查看" + n.name + (category ? "分类资产" : "位置库存")}
            class="flex-1 min-w-0 py-1 gap-1 rounded hover:bg-muted">
            <Text class="text-primary font-semibold text-base">{n.name}</Text>
            {muted(n.path)}
            {category && badge(n.assignments.length + " 个参数")}
          </View>
        </View>;
        const message = "确认删除「" + n.name + "」？" + (descendants ? "将一并删除 " + descendants + " 个子" + label + "。" : "");
        return entry(leading, [
          ["代码", text(n.code)],
          ["说明", stack(text(n.description || "—"), muted(formatDate(n.updated_at)))],
        ], row(
          button("新增子" + label, () => editor(undefined, n.id)),
          editButtons(ctx, () => editor(n), path + "/" + n.id, fullName, message),
        ));
      }), 244),
    );
  }

  return { load, render };
}
