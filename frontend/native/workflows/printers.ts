import { columns, editField, editorActions, editSelect, openEditor, section } from "../editor";
import { formatDate } from "../date";
import { canManageLabelPrinters } from "../permissions";
import type { Context, Page } from "../types";
import { badge, button, card, check, divider, empty, grow, muted, row, stack, text, title } from "../ui";
import { describeMedia, faults, media, printerPayload, type Printer, type PrinterStatus } from "./media";

export function statusView(status: PrinterStatus | undefined, problem: string) {
  if (problem) return text("无法连接打印机，" + problem);
  if (!status) return muted("正在读取打印机状态…");
  const ready = status.ready && !status.faults.length;
  return stack(
    row(badge("已连接", "success"), badge(ready ? "就绪" : "未就绪", ready ? "success" : "danger"),
      badge(status.media_matches_configuration ? "纸张一致" : "纸张不符", status.media_matches_configuration ? "success" : "warning")),
    text("实际装入  " + describeMedia(status)),
    ...(status.faults.length ? [text(status.faults.map(key => faults[key] ?? key).join("、"))] : []),
    ...(!status.media_matches_configuration ? [muted("请更换纸卷或修改打印机配置，否则打印会被拒绝。")] : []),
  );
}

function testConnection(ctx: Context, printer: Printer) {
  let status: PrinterStatus | undefined;
  let error = "";
  let open = true;
  ctx.modal(printer.name + " · 测试连接", () => stack(statusView(status, error), button("关闭", ctx.close)), () => open = false);
  ctx.api.get<PrinterStatus>(ctx.collection("label-printers/" + printer.printer_id + "/status"))
    .then(data => status = data, e => error = e.message || "请检查地址")
    .finally(() => { if (open) ctx.redraw(); });
}

function edit(ctx: Context, printer?: Printer) {
  const form = {
    name: printer?.name ?? "",
    host: printer?.host ?? "",
    port: String(printer?.port ?? 9100),
    model: printer?.model ?? "QL-820NWBc",
    media: printer ? [printer.media_kind, printer.media_width_mm, printer.media_length_mm ?? ""].join(":") : "die_cut:62:29",
    auto_cut: printer?.auto_cut ?? true,
  };
  function save() {
    return ctx.run(async () => {
      const payload = printerPayload(form);
      if (printer) await ctx.api.patch(ctx.collection("label-printers/" + printer.printer_id), payload);
      else await ctx.api.post(ctx.collection("label-printers"), payload);
      ctx.close();
      await ctx.refresh();
    }, printer ? "打印机已更新" : "打印机已添加");
  }
  openEditor(ctx, printer ? "编辑标签打印机" : "添加标签打印机", "print", () => stack(
    section(1, "设备与连接",
      columns(editField("名称", form.name, v => form.name = v, "如前台标签机"),
        editField("型号", form.model, v => form.model = v)),
      columns(editField("IP 地址或主机名", form.host, v => form.host = v, "192.168.1.50"),
        editField("端口", form.port, v => form.port = v)),
      muted("请输入服务器可连接的地址，省略协议和端口。")),
    section(2, "纸张与裁切",
      editSelect("标签纸规格", form.media, media, v => { form.media = v; ctx.redraw(); }),
      check("打印后自动切纸", form.auto_cut, v => { form.auto_cut = v; ctx.redraw(); })),
  ), () => editorActions(ctx, save));
}

export function printers(ctx: Context): Page {
  let list: Printer[] = [];
  const canManage = canManageLabelPrinters(ctx.user) && ctx.scope.kind === "local" && !!ctx.labId;
  function remove(printer: Printer) {
    ctx.confirm("删除打印机", "确认删除「" + printer.name + "」？已打印的标签不受影响。", async () => {
      await ctx.api.delete(ctx.collection("label-printers/" + printer.printer_id));
      ctx.notice("打印机已删除");
      await ctx.refresh();
    });
  }
  return {
    async load() {
      if (canManage) list = await ctx.api.get<Printer[]>(ctx.collection("label-printers"));
    },
    render() {
      if (!canManage) return empty("请选择有管理权限的本地实验室。");
      return card(
        row(grow(title("网络打印机"), muted(ctx.labName + " · " + list.length + " 台")), button("添加打印机", () => edit(ctx), "primary")),
        ...list.map(printer => stack(
          divider(),
          row(grow(title(printer.name), muted(printer.model + " · " + printer.host + ":" + printer.port)),
            printer.layout ? badge(describeMedia(printer), "info") : badge("规格不受支持", "danger")),
          row(grow(muted((printer.auto_cut ? "自动切纸" : "手动切纸") + " · 更新于 " + formatDate(printer.updated_at))),
            row(button("测试连接", () => testConnection(ctx, printer)), button("编辑", () => edit(ctx, printer)),
              button("删除", () => remove(printer), "danger"))),
        )),
        ...(!list.length ? [empty("添加网络标签打印机后，即可在资产和库存页面打印标签。")] : []),
      );
    },
  };
}
