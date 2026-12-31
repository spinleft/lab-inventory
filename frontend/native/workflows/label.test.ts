import { test, expect } from "nsh/test";
import { encode } from "fast-png";
import { drawCode, packLabel, readFrame, wrapText } from "./raster";
import { buildScanPayload } from "./payload";

test("真实二维码经过 PNG 打包与相机解码后保持 v1 链接", () => {
  const size = 300;
  const data = new Uint8ClampedArray(size * size * 4).fill(255);
  const payload = buildScanPayload("https://lab.example", {
    laboratoryId: "00000000-0000-4000-8000-000000000001",
    nodeId: "00000000-0000-4000-8000-000000000002",
    resourceId: "00000000-0000-4000-8000-000000000003", type: "item",
  });
  drawCode(payload, 20, 20, size - 40, (x, y, side) => {
    for (let r = y; r < y + side; r++) {
      for (let c = x; c < x + side; c++) data.fill(0, (r * size + c) * 4, (r * size + c) * 4 + 3);
    }
  });
  const png = encode({ width: size, height: size, data });
  expect(readFrame(png)).toBe(payload);
  const page = packLabel(png, { widthDots: size, heightDots: size });
  const bytes = atob(page.bitmap_base64);
  expect(bytes.length).toBe(38 * size);
  expect(bytes.includes(String.fromCharCode(255))).toBe(true);
  expect(() => packLabel(png, { widthDots: 600, heightDots: 600 })).toThrow("尺寸");
});

test("标签文本按字宽换行，最多两行且末尾标出省略", () => {
  expect(wrapText("标定透镜", 2, s => s.length)).toEqual(["标定", "透镜"]);
  expect(wrapText("标定透镜组", 2, s => s.length)).toEqual(["标定", "透…"]);
});
