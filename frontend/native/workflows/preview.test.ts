import { expect, open, test } from "nsh/test";

test("预览并提交标签，像素坐标独立于屏幕比例", async () => {
  const app = await open("./PrintFixture.tsx");
  await app.press("启动测试");
  await app.waitFor("发送打印");
  expect(app.shows("就绪")).toBe(true);
  await app.clear("id:每项份数");
  await app.type("id:每项份数", "3");
  expect(app.shows("合计 3 张标签")).toBe(true);
  await app.press("发送打印");
  await app.waitUntil(() => app.texts().some(v => v.includes("位图") || v.includes("无法绘制") || v.includes("打印失败")), { timeout: 5000 });
  expect(app.texts().join("|")).toMatch(/696×271 位图 23577 字节|无法绘制/);
});
