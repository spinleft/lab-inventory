import { Clipboard, Storage, Text, View, cleanup, setColorScheme, signal } from "nsh";
import { editField, section } from "./editor";
import { describeRole, describeScope, canCreateGuestRegistrationCode } from "./permissions";
import { badge, button, card, divider, muted, pair, row, stack, text, title } from "./ui";
import type { Context, Page } from "./types";

type Theme = "system" | "light" | "dark";
let preference: Theme = "system";

export function applyTheme(stored: string | null) {
  preference = stored === "light" || stored === "dark" ? stored : "system";
  setColorScheme(preference);
}

export function themeOptions(ctx: Context) {
  const options: [Theme, string][] = [["system", "跟随系统"], ["light", "浅色"], ["dark", "深色"]];
  return row(...options.map(([mode, label]) => button(label, () => ctx.run(async () => {
    await Storage.setItem("labInventory.theme", mode);
    applyTheme(mode);
    ctx.redraw();
  }), preference === mode ? "selected" : "default")));
}

function Countdown(props: { expires: string }) {
  const remaining = () => Math.max(0, Math.ceil((Date.parse(props.expires) - Date.now()) / 1000));
  const seconds = signal(remaining());
  const timer = setInterval(() => seconds.set(remaining()), 1000);
  cleanup(() => clearInterval(timer));
  return <Text class="text-sm text-muted-foreground">{seconds() ?
    "剩余有效时间 " + Math.floor(seconds() / 60) + ":" + String(seconds() % 60).padStart(2, "0")
    : "注册码已过期，请重新生成。"}</Text>;
}

export function inviteGuest(ctx: Context) {
  if (!canCreateGuestRegistrationCode(ctx.user)) return;
  type Code = { registration_code: string; expires_at: string };
  let code: Code | undefined;
  ctx.modal("邀请访客", () => stack(
    code && card(
      <View selectable><Text class="text-2xl text-primary font-semibold">{code.registration_code}</Text></View>,
      <Countdown expires={code.expires_at} />,
      button("复制注册码", () => ctx.run(async () => {
        if (await Clipboard.writeText(code!.registration_code) === "failed") throw Error("请手动选中注册码复制。");
      }, "注册码已复制"))),
    text("访客在登录页选择「注册访客账号」，填写注册码后即可加入本实验室。"),
    muted("注册码有效期 10 分钟。每个实验室只能有一个有效码，生成新码会让旧码立即失效。"),
    button(code ? "重新生成" : "生成注册码", () => ctx.run(async () => {
      code = await ctx.api.post<Code>("/local/guest-registration-codes");
      ctx.redraw();
    }), "primary"),
  ));
}

export function account(ctx: Context): Page {
  let current = "", password = "", repeat = "";
  const submit = () => ctx.run(async () => {
    if (!current || !password || !repeat) throw Error("请填写所有密码字段。");
    if (password !== repeat) throw Error("两次输入的新密码不一致。");
    await ctx.api.patch("/auth/password", {
      current_password: current, new_password: password, new_password_check: repeat,
    });
    current = password = repeat = "";
    ctx.redraw();
    await ctx.reloadLabs();
  }, "密码已更新");
  return { render() {
    const user = ctx.user;
    const content = ctx.path === "/settings/preferences"
      ? card(title("主题"), muted("选择应用的亮暗模式，偏好会保存在当前设备。"), themeOptions(ctx))
      : ctx.path === "/settings/password"
        ? card(section(1, "验证身份", editField("当前密码", current, v => current = v, "输入当前密码", true)),
            section(2, "设置新密码",
              editField("新密码", password, v => password = v, "输入新密码", true),
              editField("确认新密码", repeat, v => repeat = v, "再次输入新密码", true, false, submit)),
            <View class="items-end">{button("保存密码", submit, "primary")}</View>)
        : card(row(title(user.username), badge(describeRole(user), "success")), divider(),
            pair("用户名", user.username), pair("邮箱", user.email ?? "未设置"),
            pair("角色", describeRole(user)), pair("数据范围", describeScope(user)),
            row(button("修改密码", () => ctx.go("/settings/password")),
              button("偏好设置", () => ctx.go("/settings/preferences"))));
    return <View class="max-w-[600px] w-full">{content}</View>;
  }};
}
