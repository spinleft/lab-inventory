import { expect, test, type Page } from "@playwright/test";
import { existsSync, statSync } from "node:fs";
import { join } from "node:path";
import qrCode from "qrcode-generator";

const lab = "00000000-0000-4000-8000-000000000101";
const node = "00000000-0000-4000-8000-000000000102";
const item = "00000000-0000-4000-8000-000000000103";
const user = {
  username: "小林", user_id: "guest", user_type: { name: "guest", user_type_id: "5" },
  laboratory: { laboratory_id: lab, name: "光学实验室" },
};
const asset = { asset_id: "a1", name: "光功率计", inventory_unit_id: "u", model: "PM100" };
const inventory = {
  laboratory_id: lab, inventory_item_id: item, asset, asset_id: "a1", status: "available",
  tracking_mode: "serialized", serial_number: "OP-17", quantity_on_hand: 1, quantity_allocated: 0,
};

test("从摄像头画面识别库存二维码，跳转后关闭视频轨道", async ({ page }) => {
  await serve(page, true);
  const qr = qrCode(0, "M");
  qr.addData("https://inventory.test/scan?v=1&t=item&n=" + node + "&l=" + lab + "&i=" + item);
  qr.make();
  await page.addInitScript(data => {
    localStorage.setItem("labInventory.apiBaseUrl", "https://inventory.test/api/v1");
    navigator.mediaDevices.getUserMedia = async () => {
      const image = new Image();
      image.src = data;
      await image.decode();
      const source = document.createElement("canvas");
      source.width = source.height = image.width;
      const stream = source.captureStream();
      const track = stream.getVideoTracks()[0];
      const stop = track.stop.bind(track);
      track.stop = () => {
        stop();
        // The packaged NSH module runs in a same-origin child frame.
        window.top!.document.documentElement.dataset.camera = track.readyState;
      };
      source.getContext("2d")!.drawImage(image, 0, 0);
      return stream;
    };
  }, qr.createDataURL(7, 28));
  await page.goto("/scan");
  await page.getByRole("button", { name: "使用摄像头扫码" }).click();
  await expect(page).toHaveURL("https://inventory.test/inventory/" + item);
  await expect(page.locator("html")).toHaveAttribute("data-camera", "ended");
});

async function serve(page: Page, signedIn = false) {
  // Serve the actual NSH release files and model the production SPA fallback.
  await page.route("https://inventory.test/**", async route => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/config.js") return route.fulfill({
      contentType: "application/javascript",
      body: 'window.__LAB_INVENTORY_CONFIG__={apiBaseUrl:"/api/v1"}',
    });
    if (!path.startsWith("/api/v1/")) {
      const file = join("dist", path);
      return route.fulfill({ path: existsSync(file) && statSync(file).isFile() ? file : "dist/index.html" });
    }
    switch (path.slice(7)) {
      case "/auth/me": return signedIn ? route.fulfill({json: user}) : route.fulfill({status: 401});
      case "/auth/login": signedIn = true; return route.fulfill({json: {message: "ok"}});
      case "/auth/logout": signedIn = false; return route.fulfill({json: {message: "ok"}});
      case "/instance-identity": return route.fulfill({json: {node_id: node}});
      case "/health_check": return route.fulfill({body: "OK"});
      case "/local/assets":
      case "/local/inventory-items": return route.fulfill({json: {items: [], limit: 5, offset: 0, total: 0}});
      case "/local/inventory-items/" + item: return route.fulfill({json: inventory});
      case "/local/assets/a1": return route.fulfill({json: {...asset, parameters: []}});
      default: return route.fulfill({json: []});
    }
  });
}

test("初次连接时读取同源部署配置，登录后进入概览", async ({ page, hasTouch }) => {
  await serve(page);
  await page.goto("/");
  await expect(page.locator("input").and(page.getByLabel("后端 API 地址"))).toHaveValue("https://inventory.test/api/v1");
  const save = page.getByRole("button", {name: "保存并继续", exact: true});
  if (!hasTouch) {
    await expect(save).toHaveCSS("background-image", "none");
    const initial = await save.evaluate(el => getComputedStyle(el).backgroundColor);
    await save.hover();
    await expect(save).not.toHaveCSS("background-color", initial);
    await expect(save).toHaveCSS("background-image", "none");
  }
  await save.click();
  await page.locator("input").and(page.getByLabel("用户名", {exact: true})).fill("小林");
  await page.locator("input").and(page.getByLabel("密码", {exact: true})).fill("12345678");
  await page.getByRole("button", {name: "登录", exact: true}).click();
  await expect(page.getByText("最近更新的库存")).toBeVisible();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.reload();
  await expect(page.getByText("最近更新的库存")).toBeVisible();
});

test("浏览器前进后退切换业务页，退出后回退不能查看数据", async ({ page }, info) => {
  await serve(page, true);
  await page.addInitScript(() => localStorage.setItem("labInventory.apiBaseUrl", "https://inventory.test/api/v1"));
  await page.goto("/dashboard");
  await expect(page.getByText("最近更新的库存")).toBeVisible();
  const nav = (name: string) => page.getByRole("navigation").getByRole("button", {name, exact:true});
  await nav("库存").click();
  await expect(page).toHaveURL(/\/inventory$/);
  await page.goBack();
  await expect(page.getByText("最近更新的库存")).toBeVisible();
  await page.goForward();
  await expect(page.getByRole("heading", {name:"库存", exact:true})).toBeVisible();
  if (info.project.name === "phone") await nav("更多").click();
  else await page.getByRole("button", {name:"账号菜单"}).click();
  await page.getByRole("button", {name:"退出登录"}).click();
  await expect(page).toHaveURL(/\/login$/);
  await page.goBack();
  await expect(page.getByRole("button", {name:"登录", exact:true})).toBeVisible();
  await expect(page).toHaveURL(/\/login$/);
});

test("沿用旧版浏览器偏好，二维码深链接通过登录后打开库存详情", async ({page}) => {
  await serve(page);
  await page.addInitScript(() => localStorage.setItem("labInventory.apiBaseUrl", "https://inventory.test/api/v1"));
  await page.goto("/scan?v=1&t=item&n=" + node + "&l=" + lab + "&i=" + item);
  await page.locator("input").and(page.getByLabel("用户名", {exact: true})).fill("小林");
  await page.locator("input").and(page.getByLabel("密码", {exact: true})).fill("12345678");
  await page.getByRole("button", {name: "登录", exact: true}).click();
  await expect(page).toHaveURL("https://inventory.test/inventory/" + item);
  await expect(page.getByText("申请借用", {exact: true})).toBeVisible();
  await expect(page.getByText("编辑库存", {exact: true})).toHaveCount(0);
});

test("编辑库存时保存始终可见，公开和内部多行备注分别提交", async ({page}) => {
  await serve(page, true);
  await page.addInitScript(() => localStorage.setItem("labInventory.apiBaseUrl", "https://inventory.test/api/v1"));
  await page.route("**/api/v1/auth/me", route => route.fulfill({
    json: {...user, user_type:{name:"lab_admin", user_type_id:"3"}},
  }));
  const endpoint = "/api/v1/local/inventory-items/" + item;
  await page.route("**" + endpoint, route => route.fulfill({json:inventory}));
  await page.goto("/inventory/" + item);
  await page.getByRole("button", {name:"编辑库存", exact:true}).click();
  const save = page.getByRole("button", {name:"保存", exact:true});
  const note = (name: string) => page.locator("textarea").and(page.getByLabel(name, {exact:true}));
  await expect(save).toBeInViewport({ratio:1});
  await note("公开备注").fill("使用后归位\n轻拿轻放");
  await note("内部备注").fill("下月校准");
  await expect(save).toBeInViewport({ratio:1});
  const saved = page.waitForRequest(r => r.url().endsWith(endpoint) && r.method() === "PATCH");
  await save.click();
  expect((await saved).postDataJSON()).toMatchObject({
    serial_number:"OP-17", public_notes:"使用后归位\n轻拿轻放", internal_notes:"下月校准",
  });
  await expect(save).toBeHidden();
});
