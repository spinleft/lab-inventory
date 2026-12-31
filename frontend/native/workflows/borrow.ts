import { formatDate } from "../date";
import { editNote, editorActions, openEditor } from "../editor";
import { roleLabel } from "../permissions";
import { laboratoryCollectionPath } from "../scope";
import { lineage, type Location } from "../stock/model";
import type { Context, Page, Tone } from "../types";
import { badge, button, card, divider, empty, grow, muted, row, stack, text, title } from "../ui";
import { applicantScopes, cancelPath, loadRequests, type MyRequest, type Request } from "./contracts";

const states: Record<Request["status"], [string, Tone]> = {
  pending: ["待审批", "warning"],
  approved: ["已批准", "success"],
  rejected: ["已拒绝", "danger"],
  cancelled: ["已撤销", "default"],
};

interface Pending extends Request {
  requester_username: string;
  requester_user_type: string;
  inventory_item_title: string;
}

interface Loan {
  asset: { name: string };
  inventory_item_id: string;
  serial_number: string | null;
  batch_number: string | null;
  location_id: string | null;
  updated_at: string;
}

export function borrow(ctx: Context, item: { inventory_item_id: string; asset: { name: string } }) {
  let note = "";
  const path = laboratoryCollectionPath(ctx.scope, "inventory-items/" + item.inventory_item_id + "/borrow-requests");
  openEditor(ctx, "申请借用", "swap", () => stack(
    title(item.asset.name),
    muted("提交后由「" + ctx.labName + "」的成员审批。"),
    editNote("备注", note, v => note = v, "选填，可说明用途和预计归还时间"),
  ), () => editorActions(ctx, () => ctx.run(async () => {
    await ctx.api.post(path, { request_note: note.trim() || undefined });
    ctx.close();
    await ctx.refresh();
  }, "已提交借用申请"), "提交申请"));
}

export function mine(ctx: Context): Page {
  const scopes = applicantScopes(ctx.user, ctx.trusts);
  let requests: MyRequest[] = [];
  let failures: string[] = [];
  let pendingOnly = false;
  function cancel(request: MyRequest) {
    ctx.confirm("撤销借用申请", "确认撤销对「" + request.asset_name + "」的申请？撤销后库存将重新开放申请。", async () => {
      await ctx.api.post(cancelPath(request));
      ctx.notice("已撤销借用申请");
      await ctx.refresh();
    });
  }
  return {
    async load() {
      ({ requests, failures } = await loadRequests(ctx.api, scopes));
    },
    render() {
      const pending = requests.filter(r => r.status === "pending");
      const list = pendingOnly ? pending : requests;
      return card(
        row(grow(title("我发起的申请"), muted("来自 " + scopes.length + " 个实验室，按申请时间排列")),
          button("刷新", ctx.refresh, "ghost")),
        ...(failures.length ? [text("暂时无法访问 " + failures.join("、") + "，请稍后刷新。")] : []),
        row(button("全部 " + requests.length, () => { pendingOnly = false; ctx.redraw(); }, pendingOnly ? "ghost" : "default"),
          button("待审批 " + pending.length, () => { pendingOnly = true; ctx.redraw(); }, pendingOnly ? "default" : "ghost")),
        ...list.map(request => stack(
          divider(),
          row(grow(title(request.asset_name), muted([request.asset_model, request.name].filter(Boolean).join(" · "))),
            badge(...states[request.status])),
          row(grow(muted((request.scope.kind === "remote" ? "远程实验室" : "本地实验室") + " · " + formatDate(request.created_at)),
            text("申请备注  " + (request.request_note || "无")),
            text("审批意见  " + (request.decision_note || "无"))),
            ...(request.status === "pending" ? [button("撤销", () => cancel(request), "danger")] : [])),
        )),
        ...(!list.length ? [empty(failures.length ? "暂无可显示的申请" : pendingOnly ? "暂无待审批的申请" : "你还没有发起过借用申请")] : []),
      );
    },
  };
}

export function approvals(ctx: Context): Page {
  let pending: Pending[] = [];
  let loans: Loan[] = [];
  let locations: Location[] = [];
  let total = 0;
  let offset = 0;
  let error = "";
  const limit = 50;
  function location(id: string | null) {
    return lineage(id, locations).map(l => l.name).join(" / ") || id || "未设置";
  }
  function review(request: Pending, decision: "approved" | "rejected") {
    const approve = decision === "approved";
    const verb = approve ? "批准" : "拒绝";
    ctx.confirm(verb + "借用申请",
      verb + "「" + request.requester_username + "」对「" + request.inventory_item_title + "」的申请？"
        + (approve ? "此库存项将标记为借出。" : ""), async () => {
        await ctx.api.patch("/local/borrow-requests/" + request.borrow_request_id, { decision });
        ctx.notice("已" + verb + "借用申请");
        await ctx.refresh();
      });
  }
  return {
    async load() {
      const [review, stock] = await Promise.allSettled([
        ctx.api.get<Pending[]>("/local/borrow-requests", { status: "pending" }),
        ctx.api.get<{ items: Loan[]; total: number }>(ctx.collection("inventory-items"), { status: "borrowed", limit, offset }),
      ]);
      if (review.status === "rejected") throw review.reason;
      pending = review.value;
      error = stock.status === "rejected" ? "无法读取借出库存，请稍后刷新。" : "";
      loans = stock.status === "fulfilled" ? stock.value.items : [];
      total = stock.status === "fulfilled" ? stock.value.total : 0;
      if (loans.some(item => item.location_id)) {
        locations = await ctx.api.get<Location[]>(ctx.collection("locations")).catch(() => []);
      }
    },
    render() {
      return stack(
        card(
          row(grow(title("待审批申请"), muted(ctx.user.laboratory?.name ?? "本实验室")),
            badge(pending.length + " 条待处理", pending.length ? "warning" : "success"),
            button("刷新", ctx.refresh, "ghost")),
          ...pending.map(request => stack(
            divider(),
            row(grow(title(request.inventory_item_title), muted(request.asset_name)), badge(...states.pending)),
            row(grow(text(request.requester_username + " · " + roleLabel(request.requester_user_type)),
              muted(formatDate(request.created_at)), text("备注  " + (request.request_note || "无"))),
              row(button("拒绝", () => review(request, "rejected"), "danger"),
                button("批准", () => review(request, "approved"), "primary"))),
          )),
          ...(!pending.length ? [empty("当前没有待审批的借用申请")] : []),
        ),
        card(
          row(grow(title("已借出库存"), muted(ctx.labName)), badge(total + " 项", "info")),
          ...loans.map(item => stack(divider(),
            row(grow(title(item.serial_number ?? item.batch_number ?? item.inventory_item_id), muted(item.asset.name),
              muted("位置  " + location(item.location_id) + " · " + formatDate(item.updated_at))),
              button("查看", () => ctx.go("/inventory/" + item.inventory_item_id)))),
          ),
          ...(!loans.length ? [empty(error || "当前没有借出的库存项")] : []),
          ...(total > limit || offset > 0 ? [row(
            button("上一页", () => { offset -= limit; void ctx.refresh(); }, "default", offset === 0),
            muted("第 " + (1 + offset / limit) + " 页"),
            button("下一页", () => { offset += limit; void ctx.refresh(); }, "default", offset + limit >= total),
          )] : []),
        ),
      );
    },
  };
}
