import { mount, platform, signal, View, Text, type JSX } from "nsh";
import { printLabels } from "./index";
import { button } from "../ui";
import type { Context } from "../types";

mount(() => {
  const state = signal<() => JSX.Element>(() => button("启动测试", start));
  const message = signal("");
  const lab = "10000000-0000-4000-8000-000000000000";
  function start() {
    let render = () => null as JSX.Element;
    const ctx = {
      user: { user_type: { name: "root" } },
      scope: { kind: "local", laboratoryId: lab },
      labId: lab,
      collection: (name: string) => "/" + name,
      modal(_header: string, view: () => JSX.Element) { render = view; state.set(() => render()); },
      redraw() { state.set(() => render()); },
      close() { state.set(() => null); },
      run(task: () => Promise<void>) {
        return task().catch(error => {
          message.set(platform.os === "ios" && error.code === "ERR_FEATURE_UNAVAILABLE_ON_PLATFORM"
            ? "无头环境无法绘制" : "打印失败 " + error.message);
        });
      },
      notice() {},
      api: {
        async get(path: string) {
          if (path.endsWith("/status")) return { ready: true, faults: [], media_kind: "die_cut", media_width_mm: 62,
            media_length_mm: 29, media_matches_configuration: true };
          if (path === "/instance-identity") return { node_id: lab, public_web_url: "https://lab.example" };
          return [{ printer_id: "one", name: "工作台", media_width_mm: 62, media_length_mm: 29,
            media_kind: "die_cut", layout: { printable_width_dots: 696, printable_length_dots: 271, dpi: 300 } }];
        },
        async post(_path: string, data: { pages: { width_dots: number; height_dots: number; bitmap_base64: string }[] }) {
          const page = data.pages[0];
          const bytes = atob(page.bitmap_base64);
          if (!bytes.includes(String.fromCharCode(255))) throw Error("二维码为空");
          message.set(page.width_dots + "×" + page.height_dots + " 位图 " + bytes.length + " 字节");
          return { labels_printed: 1 };
        },
      },
    } as unknown as Context;
    printLabels(ctx, [{ type: "asset", title: "显微镜", resourceId: lab }]);
  }
  return <View class="flex-1 bg-card p-4"><Text>{message()}</Text>{state()()}</View>;
});
