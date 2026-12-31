import { expect, open, test } from "nsh/test";

test("标签链接直接进入本实验室资产详情，扫码页不重复打开同一标签", async () => {
  const api = "https://lab.example/api/v1";
  const id = "50000000-0000-4000-8000-000000000000";
  const path = "/scan?v=1&n=" + id + "&l=" + id + "&t=asset&i=" + id;
  const app = await open("../App.tsx", {
    width: 1180, height: 900, platform: "macos",
    storage: { "labInventory.apiBaseUrl": api },
    modules: { nsh: { "UrlScheme.url": "https://lab.example" + path } },
    network: {
      [api + "/auth/me"]: { body: {
        user_id: "me", username: "li", user_type: { name: "guest", user_type_id: "guest" },
        laboratory: { laboratory_id: id, name: "光学组" },
      } },
      [api + "/instance-identity"]: { body: { node_id: id, public_web_url: "https://lab.example" } },
      [api + "/local/locations"]: { body: [] },
      [api + "/local/units"]: { body: [] },
      [api + "/local/asset-categories"]: { body: [] },
      [api + "/local/asset-parameters"]: { body: [] },
      [api + "/local/assets/" + id + "?*"]: { body: {
        name: "聚焦镜", asset_id: id, laboratory_id: id, tracking_mode: "quantity",
        inventory_summary: { item_count: 0, quantity_allocated: 0, quantity_on_hand: 0 },
      } },
      [api + "/local/assets/" + id + "/attachments"]: { body: [] },
    },
  });
  expect(app.shows("聚焦镜")).toBe(true);
  await app.press("返回");
  expect(app.shows("使用摄像头扫码")).toBe(true);
  expect(app.requests().filter(r => r.url.includes("/local/assets/" + id + "?")).length).toBe(1);
});
