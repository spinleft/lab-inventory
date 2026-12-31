import { decode } from "fast-png";
import jsQR from "jsqr";
import qrCode from "qrcode-generator";
import { packPixels } from "./media";

// Keep module edges on whole printer dots and reserve a quiet zone on all sides.
export function drawCode(payload: string, x: number, y: number, size: number,
  drawDot: (x: number, y: number, side: number) => void) {
  const code = qrCode(0, "M");
  code.addData(payload);
  code.make();
  const count = code.getModuleCount();
  const scale = Math.floor(size / (count + 2));
  if (!scale) throw Error("二维码无法放入标签，请选择更大的纸张。");
  const pad = Math.floor((size - count * scale) / 2);
  for (let row = 0; row < count; row++) {
    for (let col = 0; col < count; col++) {
      if (code.isDark(row, col)) drawDot(x + pad + col * scale, y + pad + row * scale, scale);
    }
  }
}

export function wrapText(value: string, max: number, width: (s: string) => number) {
  const lines: string[] = [];
  let line = "";
  for (const char of value) {
    if (line && width(line + char) > max) {
      if (lines.length) {
        const chars = Array.from(line);
        while (chars.length && width(chars.join("") + "…") > max) chars.pop();
        return [...lines, chars.join("") + "…"];
      }
      lines.push(line);
      line = "";
    }
    line += char;
  }
  return line ? [...lines, line] : lines;
}

export function packLabel(png: Uint8Array, size: { widthDots: number; heightDots: number }) {
  const { width, height, channels, data, depth } = decode(png);
  if (width !== size.widthDots || height !== size.heightDots) throw Error("标签位图尺寸与打印机设置不符。");
  if (depth !== 8 || data instanceof Uint16Array) throw Error("标签位图颜色格式不受支持。");
  const bytes = packPixels(data, width, height, channels);
  return { width_dots: width, height_dots: height, bitmap_base64: Buffer.from(bytes).toString("base64") };
}

// Only local canvas crops are decoded. Reject oversized images before inflating.
export function readFrame(png: Uint8Array) {
  if (png.byteLength < 24 || png.byteLength > 2_000_000) return null;
  const view = new DataView(png.buffer, png.byteOffset);
  if (view.getUint32(16) > 640 || view.getUint32(20) > 640) return null;
  const { data, width, height, channels, depth } = decode(png);
  if (depth !== 8 || (channels !== 3 && channels !== 4)) return null;
  const pixels = new Uint8ClampedArray(width * height * 4);
  if (channels === 4) pixels.set(data);
  else {
    for (let i = 0, j = 0; i < data.length; i += 3, j += 4) {
      pixels[j] = data[i];
      pixels[j + 1] = data[i + 1];
      pixels[j + 2] = data[i + 2];
      pixels[j + 3] = 255;
    }
  }
  return jsQR(pixels, width, height, { inversionAttempts: "dontInvert" })?.data ?? null;
}
