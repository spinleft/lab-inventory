export interface Layout {
  dpi: number;
  printable_width_dots: number;
  printable_length_dots: number;
  min_length_dots: number;
  max_length_dots: number;
}

export interface Printer {
  printer_id: string;
  name: string;
  host: string;
  port: number;
  model: string;
  auto_cut: boolean;
  media_kind: string;
  media_width_mm: number;
  media_length_mm: number | null;
  updated_at: string;
  layout: Layout | null;
}

export interface PrinterStatus {
  faults: string[];
  media_kind: string | null;
  media_width_mm: number;
  media_length_mm: number;
  media_matches_configuration: boolean;
  ready: boolean;
}

export const faults: Record<string, string> = {
  cancel_key: "已按下取消键",
  cannot_feed_media: "无法走纸",
  communication_buffer_full: "通信缓冲区已满",
  communication_error: "通信错误",
  cover_open: "机盖未合上",
  cutter_jam: "切刀卡住",
  end_of_media: "标签纸已用完",
  expansion_buffer_full: "缓冲区已满",
  fan_error: "风扇故障",
  high_voltage_adapter: "电源适配器异常",
  main_unit_in_use: "打印机正忙",
  no_media: "未装入标签纸",
  printer_turned_off: "打印机已关闭",
  replace_media: "请更换标签纸",
  system_error: "系统错误",
};

export function describeMedia(m: Printer | PrinterStatus) {
  if (!m.media_kind) return "未装入标签纸";
  return m.media_kind === "die_cut"
    ? m.media_width_mm + "×" + m.media_length_mm + " mm 模切"
    : m.media_width_mm + " mm 连续纸";
}

// These are the stock sizes in backend label_printing::media::SUPPORTED_MEDIA.
export const media = [
  ...[62, 50, 38, 29].map(w => ({ label: w + " mm 连续纸", value: "continuous:" + w + ":" })),
  ...[[62, 29], [62, 100], [29, 90], [23, 23], [17, 54]].map(([w,l]) => ({
    label: w + "×" + l + " mm 模切", value: "die_cut:" + w + ":" + l,
  })),
];

export function printerPayload(form: {
  auto_cut: boolean; host: string; media: string; model: string; name: string; port: string;
}) {
  const [kind, width, length] = form.media.split(":");
  const port = Number(form.port);
  if (!form.name.trim() || !form.host.trim()) throw Error("请填写打印机名称和地址。");
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error("端口范围为 1 至 65535。");
  if (!media.some(m => m.value === form.media)) throw Error("请选择支持的标签纸规格。");
  return {
    auto_cut: form.auto_cut, host: form.host.trim(), model: form.model.trim(), name: form.name.trim(),
    media_kind: kind, media_width_mm: Number(width), media_length_mm: length ? Number(length) : null, port,
  };
}

export function validateCopies(value: string) {
  const copies = Number(value);
  if (!Number.isInteger(copies) || copies < 1 || copies > 20) throw Error("份数应为 1 至 20 的整数。");
  return copies;
}

export function labelSize(layout: Layout) {
  return {
    heightDots: layout.printable_length_dots || Math.min(Math.max(300, layout.min_length_dots), layout.max_length_dots),
    widthDots: layout.printable_width_dots,
  };
}

// The print head accepts rows padded to full bytes. Set the high bit for
// the leftmost black dot, after compositing the platform's pixels over paper.
export function packPixels(data: Uint8Array | Uint8ClampedArray, width: number, height: number, channels = 4) {
  const stride = Math.ceil(width / 8);
  const bytes = new Uint8Array(stride * height);
  if (channels < 1 || channels > 4 || data.length !== width * height * channels) throw Error("标签像素格式错误。");
  for (let y = 0, i = 0; y < height; y++) {
    for (let x = 0; x < width; x++, i += channels) {
      const alpha = channels % 2 === 0 ? data[i + channels - 1] / 255 : 1;
      const grey = channels <= 2 ? data[i] : 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
      if (grey * alpha + 255 * (1 - alpha) <= 127) bytes[y * stride + (x >> 3)] |= 0x80 >> (x & 7);
    }
  }
  return bytes;
}
