import { Canvas, OffscreenCanvas, View, signal, type CanvasRenderingContext2D } from "nsh";
import { canManageLabelPrinters, canPrintLabels } from "../permissions";
import type { Context } from "../types";
import { button, field, muted, row, select, stack, text } from "../ui";
import { describeMedia, labelSize, validateCopies, type Layout, type Printer, type PrinterStatus } from "./media";
import { buildScanPayload, type Identity, type LabelSubject } from "./payload";
import { statusView } from "./printers";
import { drawCode, packLabel, wrapText } from "./raster";

type Sheet = ReturnType<typeof labelSize>;
type Content = LabelSubject & { payload: string };

// Preview and print use the same drawing commands. Rotate the artwork on narrow
// die-cut rolls while retaining the head's original raster dimensions.
function drawLabel(cx: CanvasRenderingContext2D, sheet: Sheet, label: Content) {
  let { widthDots: width, heightDots: height } = sheet;
  cx.save();
  cx.fillStyle = "#ffffff";
  cx.fillRect(0, 0, width, height);
  if (height > width) {
    cx.translate(width, 0);
    cx.rotate(Math.PI / 2);
    [width, height] = [height, width];
  }
  const padding = Math.min(16, Math.floor(height * 0.06));
  const side = Math.min(height - padding * 2, Math.floor(width * 0.46));
  cx.fillStyle = "#000000";
  drawCode(label.payload, padding, Math.floor((height - side) / 2), side, (x, y, scale) => cx.fillRect(x, y, scale, scale));
  const x = 2 * padding + side;
  const space = width - x - padding;
  const base = Math.max(12, Math.floor(Math.min((height - 2 * padding) * 0.21, space / 4)));
  const lines = [
    { value: label.title, size: base, family: "sans-serif", weight: "bold" },
    { value: label.subtitle, size: Math.floor(base * 0.72), family: "sans-serif", weight: "normal" },
    { value: label.code, size: Math.floor(base * 0.68), family: "monospace", weight: "normal" },
  ];
  cx.textBaseline = "top";
  let y = padding;
  for (const { value, size, weight, family } of lines) {
    if (!value) continue;
    cx.font = weight + " " + size + "px " + family;
    for (const part of wrapText(value, space, s => cx.measureText(s).width)) {
      if (y + size > height - padding) break;
      cx.fillText(part, x, y);
      y += Math.floor(size * 1.24);
    }
  }
  cx.restore();
}

async function rasterize(layout: Layout, content: Content) {
  const sheet = labelSize(layout);
  const canvas = new OffscreenCanvas(sheet.widthDots, sheet.heightDots);
  drawLabel(canvas.getContext("2d"), sheet, content);
  // Device pixel ratio must never alter the number of dots sent to the printer.
  const image = await canvas.convertToBlob({ type: "image/png", scale: 1 });
  return packLabel(new Uint8Array(await image.arrayBuffer()), sheet);
}

function preview(layout: Layout, content: Content) {
  const sheet = labelSize(layout);
  return <View class="h-44 bg-muted rounded-md overflow-hidden p-3">
    <Canvas class="flex-1" draw={(cx, size) => {
      const scale = Math.min(size.width / sheet.widthDots, size.height / sheet.heightDots);
      cx.translate((size.width - sheet.widthDots * scale) / 2, (size.height - sheet.heightDots * scale) / 2);
      cx.scale(scale, scale);
      drawLabel(cx, sheet, content);
    }} />
  </View>;
}

export function printLabels(ctx: Context, subjects: LabelSubject[]) {
  if (ctx.scope.kind !== "local" || !canPrintLabels(ctx.user) || !subjects.length) return;
  const path = ctx.collection("label-printers");
  let printers: Printer[] = [];
  let selected: Printer | undefined;
  let identity: Identity;
  let status: PrinterStatus | undefined;
  let problem = "";
  let copies = "1";
  let closed = false;
  let loading = true;
  let statusRequest = 0;

  function content(subject: LabelSubject): Content {
    return {
      ...subject,
      payload: buildScanPayload(identity.public_web_url, {
        ...subject, nodeId: identity.node_id, laboratoryId: ctx.labId,
      }),
    };
  }
  function choose(printer: Printer) {
    selected = printer;
    status = undefined;
    problem = "";
    const request = ++statusRequest;
    ctx.redraw();
    ctx.api.get<PrinterStatus>(path + "/" + printer.printer_id + "/status").then(
      data => { if (request === statusRequest) status = data; },
      e => { if (request === statusRequest) problem = e.message || "请检查设备"; },
    ).finally(() => { if (!closed && request === statusRequest) ctx.redraw(); });
  }
  function submit() {
    return ctx.run(async () => {
      const printer = selected;
      if (!printer?.layout) return;
      const count = validateCopies(copies);
      const pages = [];
      for (const subject of subjects) {
        pages.push(await rasterize(printer.layout, content(subject)));
        if (closed) return;
      }
      const result = await ctx.api.post<{ labels_printed: number }>(
        path + "/" + printer.printer_id + "/print", { copies: count, pages },
      );
      if (!closed) ctx.close();
      ctx.notice("已发送打印，共 " + result.labels_printed + " 张标签。");
    });
  }

  ctx.modal("打印标签", () => {
    if (loading) return muted("正在获取打印机…");
    if (!selected) return text(problem || (canManageLabelPrinters(ctx.user)
      ? "请先在「标签打印机」中添加设备。" : "请联系实验室管理员添加打印机。"));
    const layout = selected.layout;
    const count = signal(Number(copies));
    function summary() {
      if (!Number.isInteger(count()) || count() < 1 || count() > 20) return "份数应为 1 至 20 的整数";
      return "合计 " + count() * subjects.length + " 张标签";
    }
    return stack(
      text(subjects.length > 1 ? "已选择 " + subjects.length + " 项，预览第一张标签。" : subjects[0].title),
      select("打印机", selected.printer_id, printers.map(p => ({
        value: p.printer_id, label: p.name + " · " + describeMedia(p),
      })), id => { const next = printers.find(p => p.printer_id === id); if (next) choose(next); }),
      statusView(status, problem),
      layout ? preview(layout, content(subjects[0])) : text("标签纸规格不受支持，请检查打印机设置。"),
      field("每项份数", copies, v => { copies = v; count.set(Number(v)); }, "1 至 20 份"),
      <View>{muted(summary())}</View>,
      row(button("取消", ctx.close), button("发送打印", submit, "primary", !layout)),
    );
  }, () => closed = true);
  Promise.all([ctx.api.get<Printer[]>(path), ctx.api.get<Identity>("/instance-identity")]).then(([list, deployment]) => {
    if (closed) return;
    loading = false;
    printers = list;
    identity = deployment;
    if (list.length) choose(list[0]);
    else ctx.redraw();
  }, error => {
    loading = false;
    problem = error.message || "无法加载标签设置。";
    if (!closed) ctx.redraw();
  });
}
