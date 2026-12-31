import { expect, open, test } from "nsh/test";

test("库存表格各列与标题对齐，表头和操作列在 1024pt 内可见", async () => {
  const app = await open("./tableFixture.tsx", {width:1024,height:720, platform:"macos"});
  const cell = app.layout("A 架")!;
  const heading = app.layout("位置")!;
  expect(Math.abs(cell.x - heading.x) < 1).toBe(true);
  const more = app.layout("label:库存 P-1 操作")!;
  expect(more.x + more.width <= 1024).toBe(true);
  expect(more.x > 900).toBe(true);
  await app.press("按位置排序");
  expect(app.shows("位置 ↑")).toBe(true);
  await app.press("选择本页");
  expect(app.shows("已选 1")).toBe(true);
});
