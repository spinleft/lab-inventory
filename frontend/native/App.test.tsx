import { expect, open, test } from "nsh/test";

const api = "https://lab.example/api/v1";
const storage = { "labInventory.apiBaseUrl": api };
const guest = {
  username: "陈青", user_id: "guest", user_type: { name: "guest", user_type_id: "5" },
  laboratory: { laboratory_id: "lab", name: "光学实验室" },
};
const root = { ...guest, username: "root", user_type: { name: "root", user_type_id: "1" }, laboratory: null };
const summary = { items: [], total: 23, offset: 0, limit: 5 };

test("安卓系统返回从偏好设置回到更多和概览", async () => {
  const app = await open("./App.tsx", { platform: "android", storage, network: {
    ["GET " + api + "/auth/me"]: { body: guest },
    ["GET " + api + "/local/*"]: { body: summary },
  }});
  await app.waitFor("最近更新的库存");
  await app.press("更多");
  await app.press("偏好设置");
  expect(app.shows("跟随系统")).toBe(true);
  await app.back();
  expect(app.shows("退出登录")).toBe(true);
  await app.back();
  await app.waitFor("最近更新的库存");
});

test("已登录用户可取消更换服务端，保留原有实验室", async () => {
  const app = await open("./App.tsx", { storage, network: {
    ["GET " + api + "/auth/me"]: { body: guest },
    ["GET " + api + "/local/*"]: { body: summary },
  }});
  await app.waitFor("最近更新的库存");
  await app.press("更多");
  await app.press("服务端设置");
  await app.press("取消");
  expect(app.shows("光学实验室")).toBe(true);
  expect(app.shows("退出登录")).toBe(true);
});

test("首次设置先检查连接，认证后 Android 复用会话，访客仅能看到授权入口", async () => {
  let session = false;
  const app = await open("./App.tsx", { platform: "android", network: {
    ["GET " + api + "/health_check"]: { body: "ok" },
    ["GET " + api + "/auth/me"]: () => session ? { body: guest } : { status: 401 },
    ["POST " + api + "/auth/login"]: () => {
      session = true;
      return { headers: { "set-cookie": "session_id=unique; Path=/; Secure; HttpOnly" }, body: { message: "ok" } };
    },
    ["GET " + api + "/local/*"]: { body: summary },
  }});
  await app.clear("id:后端 API 地址");
  await app.type("id:后端 API 地址", "https://lab.example/");
  await app.press("保存并继续");
  await app.type("id:用户名", "陈青");
  await app.type("id:密码", "password");
  await app.press("id:登录");
  await app.waitFor("光学实验室");
  expect(app.shows("我的借用")).toBe(true);
  expect(app.shows("借用管理")).toBe(false);
  expect(app.shows("邀请访客")).toBe(false);
  expect(JSON.stringify(app.requests().at(-1)?.headers)).toContain("session_id=unique");
  await app.press("更多");
  expect(app.shows("用户")).toBe(false);
  await app.press("退出登录");
  expect(app.shows("注册访客账号")).toBe(true);
});

test("桌面概览请求选中实验室数据，命令菜单可访问偏好设置", async () => {
  const app = await open("./App.tsx", { storage, width: 1280, height: 860, platform: "macos", network: {
    ["GET " + api + "/auth/me"]: { body: root },
    ["GET " + api + "/admin/laboratories"]: { body: [guest.laboratory] },
    ["GET " + api + "/admin/laboratories/lab/*"]: { body: summary },
  }});
  await app.waitFor("23");
  expect(app.shows("审计日志")).toBe(true);
  expect(app.shows("我的借用")).toBe(false);
  await app.press("id:搜索页面");
  await app.type("id:搜索指令", "偏好");
  await app.press("偏好设置");
  await app.press("深色");
  expect(app.shows("跟随系统")).toBe(true);
});

test("登录按钮要求非空用户名和密码，认证失败后保留表单供重试", async () => {
  const app = await open("./App.tsx", { storage, network: {
    ["GET " + api + "/auth/me"]: { status: 401 },
    ["POST " + api + "/auth/login"]: { status: 401, body: { error: "用户名或密码错误" } },
  }});
  expect(app.enabled("id:登录")).toBe(false);
  await app.type("id:用户名", "   ");
  await app.type("id:密码", "password");
  expect(app.enabled("id:登录")).toBe(false);
  await app.clear("id:用户名");
  await app.type("id:用户名", "sam");
  expect(app.enabled("id:登录")).toBe(true);
  await app.press("id:登录");
  expect(app.shows("用户名或密码错误")).toBe(true);
  expect(app.enabled("id:登录")).toBe(true);
  await app.clear("id:密码");
  expect(app.enabled("id:登录")).toBe(false);
});

test("访客注册清理输入，保留密码空格，限流提示后仍可重试", async () => {
  const app = await open("./App.tsx", { storage, height: 1080, network: {
    ["GET " + api + "/auth/me"]: { status: 401 },
    ["POST " + api + "/auth/guest-registration"]: { status: 429 },
  }});
  await app.press("注册访客账号");
  expect(app.enabled("id:注册")).toBe(false);
  for (const [label, value] of Object.entries({ "注册码": " 00123 ", "用户名": "sam", "密码": " 12345678 ", "邮箱": "test@example.net", "手机号": "18000000000" })) {
    await app.type("id:" + label, value);
  }
  await app.press("注册");
  expect(JSON.parse(app.requests().at(-1)!.body!)).toEqual({
    registration_code: "00123", username: "sam", email: "test@example.net", phone_number: "18000000000", description: null, password: " 12345678 ",
  });
  expect(app.shows("尝试过于频繁，请稍后再试。")).toBe(true);
  expect(app.enabled("id:注册")).toBe(true);
});

test("输错当前密码仍能在原表单重试，改密成功后清空字段", async () => {
  let attempts = 0;
  const app = await open("./App.tsx", { storage, width: 1280, height: 960, network: {
    [api + "/auth/me"]: {body: guest},
    [api + "/local/*"]: {body: summary},
    ["PATCH " + api + "/auth/password"]: () => ++attempts === 1
      ? {status: 401, body: {error: "Current password is incorrect"}} : {body: {message: "ok"}},
  }});
  await app.press("id:账号菜单");
  await app.press("修改密码");
  expect(app.layout("id:当前密码")!.x > app.layout("text:当前密码")!.x).toBe(true);
  await app.type("id:当前密码", "wrong");
  await app.type("id:新密码", "new-password");
  await app.type("id:确认新密码", "new-password");
  await app.press("保存密码");
  expect(app.shows("当前密码不正确。")).toBe(true);
  await app.clear("id:当前密码");
  await app.type("id:当前密码", "correct");
  await app.press("保存密码");
  expect(app.shows("密码已更新")).toBe(true);
  await app.press("保存密码");
  expect(attempts).toBe(2);
});

test("切换到另一台服务器后重新验证身份，Android 不携带前一台会话", async () => {
  let signedIn = false;
  const app = await open("./App.tsx", { platform: "android", width: 1280, height: 960, storage, network: {
    [api + "/auth/me"]: () => signedIn ? {body: guest} : {status: 401},
    ["POST " + api + "/auth/login"]: () => { signedIn = true; return {headers: {"set-cookie": "session_id=unique; Secure"},body:{}}; },
    [api + "/local/*"]: {body: summary},
    "https://next.test/api/v1/health_check": {body: "ok"},
    "https://next.test/api/v1/auth/me": {status: 401},
  }});
  await app.type("id:用户名", "陈青");
  await app.type("id:密码", "pwd");
  await app.press("id:登录");
  await app.press("id:账号菜单");
  await app.press("服务端设置");
  await app.clear("id:后端 API 地址");
  await app.type("id:后端 API 地址", "https://next.test");
  await app.press("保存并继续");
  expect(app.shows("注册访客账号")).toBe(true);
  expect(JSON.stringify(app.requests().filter(r => r.url.includes("next.test"))).includes("session_id")).toBe(false);
});

test("管理员实验室列表暂时不可用时仍可进入工作台并重试", async () => {
  let failed = true;
  const app = await open("./App.tsx", { width: 1024, height: 768, storage, network: {
    [api + "/auth/me"]: {body: root},
    [api + "/admin/laboratories"]: () => failed ? {status: 503} : {body: [guest.laboratory]},
    [api + "/admin/laboratories/lab/*"]: {body:summary},
  }});
  expect(app.shows("概览")).toBe(true);
  failed = false;
  await app.press("重试加载实验室");
  expect(app.shows("光学实验室")).toBe(true);
});

test("会话过期后重登，验证权限后恢复所选实验室与页面", async () => {
  const other = {laboratory_id:"other",name:"材料实验室"};
  let expired = true;
  const app = await open("./App.tsx", {width: 1300, height: 960,
    storage: {...storage, "labInventory.selectedLaboratoryScope": "local:other"}, network: {
      [api + "/auth/me"]: {body: root},
      [api + "/admin/laboratories"]: {body: [guest.laboratory, other]},
      [api + "/admin/laboratories/*"]: {body: summary},
      [api + "/audit-logs*"]: () => expired ? {status:401} : {body:summary},
      ["POST " + api + "/auth/login"]: () => { expired = false; return {body:{message:"ok"}}; },
    }});
  await app.press("id:nav:/audit-logs");
  await app.type("id:用户名", "root");
  await app.type("id:密码", "pwd");
  await app.press("id:登录");
  expect(app.shows("审计日志")).toBe(true);
  expect(app.shows("材料实验室")).toBe(true);
});
