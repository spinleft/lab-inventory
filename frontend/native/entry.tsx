import { Canvas, Path2D, Scroll, Text, View, signal, windowSize } from "nsh";
import { ApiError, normalize } from "./api";
import { icon, mark } from "./icons";
import { cloth, frontPage, headingFace } from "./ledger";
import { button, field, grow, muted, row, stack } from "./ui";

export interface Entry {
  path: string;
  base: string;
  defaultBase: string;
  cancel?: () => void;
  busy(): boolean;
  code?: string;
  run(task: () => Promise<void>): Promise<void>;
  connect(url: string): Promise<void>;
  reset(): Promise<void>;
  login(username: string, password: string): Promise<void>;
  register(data: Record<string, string | null>): Promise<void>;
  go(path: string): void;
}

// Project a three-level storage rack in isometric view, using the same faces
// as the small cube in the app icon. All dimensions are in logical points.
function Rack() {
  return <Canvas class="w-full h-[320px]" draw={(cx, size) => {
    const s = Math.min(size.width / 420, size.height / 310);
    cx.translate(size.width / 2, size.height / 2 - 2);
    cx.scale(s, s);
    cx.lineWidth = 1;
    cx.lineJoin = "round";
    const point = (x: number, y: number, z: number) => [x - y, (x + y) * 0.48 - z];
    const line = (a: number[], b: number[], tint: string) => {
      cx.strokeStyle = tint;
      cx.beginPath(); cx.moveTo(a[0], a[1]); cx.lineTo(b[0], b[1]); cx.stroke();
    };
    for (let i = -240; i <= 240; i += 36) {
      line(point(i, -230, 0), point(i, 230, 0), "#405f51");
      line(point(-230, i, 0), point(230, i, 0), "#405f51");
    }
    const block = (x: number, y: number, z: number, width: number, depth: number, h: number, bright = false) => {
      const top = [[x,y],[x+width,y],[x+width,y+depth],[x,y+depth]].map(([u,v]) => point(u,v,z+h));
      const face = (p: number[][], color: string) => {
        const path = new Path2D("M" + p.map(([u,v]) => u + " " + v).join("L") + "Z");
        cx.fillStyle = color; cx.fill(path); cx.strokeStyle = bright ? "#ffebbb" : "#98ab92"; cx.stroke(path);
      };
      const bottom = top.map(([u,v]) => [u,v+h]);
      face([top[3], top[2], bottom[2], bottom[3]], bright ? "#c58442" : "#36564b");
      face([top[2], top[1], bottom[1], bottom[2]], bright ? "#935431" : "#223e36");
      face(top, bright ? "#efc77f" : "#547266");
      if (h > 10) line(point(x+7,y+depth,z+h-8),point(x+20,y+depth,z+h-8),bright ? "#fff5d9" : "#e0ddbc");
    };
    for (const level of [-68, -12, 44]) {
      block(-97,-54,level,194,108,5);
      for (let r = 0; r < 2; r++) for (let c = 0; c < 4; c++) {
        if ((level === 44 && c === 3) || (level === -12 && c === 1 && r === 1)) continue;
        block(-90 + c*46,-47 + r*49,level+5,40,43,30,level === 44 && c === 2 && r === 1);
      }
    }
    block(48,-47,83,40,43,30,true);
  }} />;
}

export function entryForm(app: Entry) {
  let address = app.base, username = "", password = "", email = "", phone = "", note = "", code = app.code ?? "";
  const setup = app.path === "/server-settings";
  const registration = app.path === "/register";
  const label = setup ? "连接服务端" : registration ? "注册访客账号" : "登录";
  const complete = signal(false);
  function required(set: (value: string) => void) {
    return (value: string) => {
      set(value);
      complete.set(registration ? [username, password, code, email, phone].every(v => !!v.trim())
        : !!username.trim() && !!password);
    };
  }
  const submit = () => app.run(async () => {
    if (setup) return app.connect(normalize(address));
    if (!username.trim() || !password) throw Error("请填写用户名和密码。");
    if (!registration) return app.login(username, password);
    if (![code, email, phone, password].every(v => v.trim())) throw Error("请填写所有必填项。");
    try {
      await app.register({ username: username.trim(), password, email: email.trim(), phone_number: phone.trim(),
        description: note.trim() || null, registration_code: code.trim() });
    } catch (error) {
      if (error instanceof ApiError && error.status === 429) throw Error("尝试过于频繁，请稍后再试。");
      throw error;
    }
  });

  return () => {
    const wide = windowSize().width >= 920;
    const form = setup ? stack(
      field("后端 API 地址", address, v => address = v, app.defaultBase, {glyph: "link", onSubmit: submit}),
      muted("可填写服务器域名或完整 API 地址。保存前会检查服务是否可用。"),
      row(button("重置", () => app.run(app.reset)), grow(button("保存并继续", submit, "primary"))),
      app.cancel && button("取消", app.cancel, "ghost"))
      : stack(
        registration && field("注册码", code, required(v => code = v), "由实验室成员提供", {glyph: "scan"}),
        field("用户名", username, required(v => username = v), "输入用户名", {glyph: "user"}),
        field("密码", password, required(v => password = v), "输入密码", {glyph: "lock", secure: true, onSubmit: submit}),
        registration && field("邮箱", email, required(v => email = v), "", {glyph: "mail"}),
        registration && field("手机号", phone, required(v => phone = v), "", {glyph: "phone"}),
        registration && field("备注", note, v => note = v, "选填", {glyph: "pen"}),
        <View>{button(registration ? "注册" : "登录", submit, "primary", !complete() || app.busy(), registration ? "check" : "login")}</View>,
        row(grow(button(registration ? "返回登录" : "注册访客账号",
          () => app.go(registration ? "/login" : "/register"), "ghost")),
          !registration && button("服务端设置", () => app.go("/server-settings"), "ghost")));
    return <View class="flex-1 bg-background flex-row">
      {wide && <View class="w-[45%] bg-bookcloth px-10 py-12 justify-between" style={cloth}>
        <View class="flex-row items-center gap-2">{mark(40)}<Text class="text-ivory text-xl font-semibold" style={headingFace}>Lab Inventory</Text></View>
        <View class="gap-3">
          <Rack />
          <Text class="text-3xl text-ivory font-semibold" style={headingFace}>实验室库存管理</Text>
          <Text class="text-base text-[#d8d5bc]">从资产台账到每件实物，追踪位置、数量与借还。</Text>
        </View>
        <View class="flex-row items-center gap-2">{icon("box", "#e9c687")}<Text class="text-sm text-[#d8d5bc]">资产　 /　库存　 /　借用</Text></View>
      </View>}
      <Scroll class="flex-1" contentStyle={{ flexGrow: 1, justifyContent: "center", alignItems: "center", padding: 20 }}>
        <View class="w-full max-w-[424px] rounded-md border border-border bg-card p-6 md:p-8 gap-6" style={frontPage()}>
          {!wide && row(mark(), <Text class="text-lg font-semibold text-foreground" style={headingFace}>Lab Inventory</Text>)}
          <View class="gap-2">
            <Text role="header" accessibilityLevel={1} class="font-semibold text-2xl text-foreground" style={headingFace}>{label}</Text>
            {muted(setup ? "设置当前设备使用的实验室服务器" : registration ? "注册后可浏览所属实验室的资产与库存。" : new URL(app.base).host)}
          </View>
          {form}
        </View>
      </Scroll>
    </View>;
  };
}
