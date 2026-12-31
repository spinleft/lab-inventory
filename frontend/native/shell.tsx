import { Scroll, Text, View, keymap, signal, token, type JSX } from "nsh";
import { Input } from "nsh/base";
import { inputFrame, inputInk, inputSurface } from "./controls";
import { icon, mark } from "./icons";
import { Binding, cloth, headingFace } from "./ledger";
import { canSelectAssetQueryLaboratory, describeRole } from "./permissions";
import { matchRoute, navigation, tabs, type Route } from "./routes";
import { laboratoryScopeKey, localLaboratoryScope, remoteLaboratoryScope } from "./scope";
import type { Context, Page } from "./types";
import { badge, button, card, divider, grow, muted, row, stack, text, title } from "./ui";

function navLink(ctx: Context, item: Route, mode: "rail" | "tab" | "list") {
  const active = item.path === matchRoute(ctx.path)?.path;
  const rail = mode === "rail";
  const tab = mode === "tab";
  const ink = rail ? (active ? token("copper") : "#f1ebd7") : token(active ? "primary" : "foreground");
  const style = rail ? "flex-row items-center gap-3 h-10 px-3 rounded " + (active ? "bg-ivory" : "hover:bg-ivory/10")
    : tab ? "flex-1 items-center justify-center gap-1 h-[62px] active:bg-accent" : "flex-row items-center px-2 py-3 gap-3 rounded hover:bg-muted";
  return <View role="button" accessibilityLabel={item.title} accessibilityState={{ selected: active }}
    style={active && rail ? {boxShadow:"inset 4px 0 0 #be6941, 0 2px 4px #0d251b70"} : undefined}
    testID={"nav:" + item.path} class={style} onPress={() => ctx.go(item.path)}>
    {icon(item.icon, ink, tab ? 21 : 18)}
    <Text class={tab ? "text-[11px] font-medium" : "text-sm font-medium"} style={{ color: ink }}>{item.title}</Text>
    {mode === "list" && <View class="flex-1 items-end">{icon("next")}</View>}
  </View>;
}

function profile(ctx: Context, logout: () => void) {
  return stack(
    row(grow(title(ctx.user.username)), badge(describeRole(ctx.user), "success")), divider(),
    ...navigation(ctx.user).filter(r => r.group === "账号设置").map(r => navLink(ctx, r, "list")),
    button("退出登录", logout, "danger"));
}

export function directory(ctx: Context, logout: () => void): Page {
  return { render() {
    const items = navigation(ctx.user);
    const groups = ctx.path === "/more" ? ["工作台", "实验室管理"] : ["实验室管理"];
    return stack(
      ...groups.map(group => {
        const links = items.filter(r => r.group === group);
        return links.length > 0 && card(title(group), ...links.map(r => navLink(ctx, r, "list")));
      }),
      ctx.path === "/more" && card(profile(ctx, logout)));
  }};
}

export function commands(ctx: Context) {
  const items = navigation(ctx.user);
  ctx.modal("搜索页面", () => {
    const query = signal("");
    const hits = () => items.filter(r => (r.title + " " + r.path + " " + r.keywords).includes(query().trim().toLowerCase()));
    return <View class="gap-3">
      <Input autoFocus testID="搜索指令" accessibilityLabel="搜索指令" placeholder="搜索页面、操作或设置"
        class={"h-11 px-3 " + inputFrame + " " + inputInk} {...inputSurface()} onChange={e => query.set(e.value)}
        onSubmit={() => { const first = hits()[0]; if (first) ctx.go(first.path); }} />
      {hits().length ? hits().map(r => navLink(ctx, r, "list")) : muted("没有匹配的操作")}
    </View>;
  });
}

function chooseLab(ctx: Context) {
  const options = [
    ...ctx.labs.map(l => ({ name: l.name, scope: localLaboratoryScope(l.laboratory_id) })),
    ...ctx.trusts.map(t => ({ name: t.remote_laboratory_name || t.remote_laboratory_id,
      scope: remoteLaboratoryScope(t.remote_node_id, t.remote_laboratory_id) })),
  ];
  ctx.modal("切换实验室", () => stack(
    ...options.map(item => <View class="flex-row items-center gap-3 py-3 px-2 rounded hover:bg-muted" role="button"
      onPress={() => {
        const path = matchRoute(ctx.path)!.path;
        const target = item.scope.kind === "remote" && path.startsWith("/admin") ? "/assets" : path;
        ctx.go(target, item.scope);
      }}>
      {badge(item.scope.kind === "remote" ? "联邦" : "本地", item.scope.kind === "remote" ? "info" : "success")}
      {grow(text(item.name))}
      {laboratoryScopeKey(ctx.scope) === laboratoryScopeKey(item.scope) && icon("check", token("primary"))}
    </View>),
    !options.length && muted("还没有可选实验室。")));
}

function sidebar(ctx: Context, links: Route[], logout: () => void) {
  return <View role="navigation" class="w-[204px] xl:w-[228px] bg-bookcloth px-3 py-4 gap-4" style={cloth}>
    <View class="flex-row items-center px-1 gap-2">
      {mark(35)}<Text class="text-lg font-semibold text-ivory" style={headingFace}>Lab Inventory</Text>
    </View>
    <View role="button" testID="搜索页面" accessibilityLabel="搜索页面" class="mx-1 px-3 flex-row items-center gap-2 rounded-[10px] bg-ivory/10 h-10 hover:bg-ivory/15 active:bg-ivory/20 focus-visible:bg-ivory/20"
      onPress={() => commands(ctx)}>
      {icon("search", "#d8d5bc", 16)}
      {grow(<Text class="text-[13px] text-[#e7e1c9]">搜索页面</Text>)}
      <Text class="text-xs text-[#d8d5bc]">{keymap.label("mod+k")}</Text>
    </View>
    <Scroll class="flex-1" testID="侧边导航">
      {["工作台", "实验室管理"].map(group => {
        const groupItems = links.filter(r => r.group === group);
        return groupItems.length > 0 && <View class="mb-3 gap-0.5">
          <Text class="text-xs font-medium text-foil px-3 py-2">{group}</Text>
          {groupItems.map(r => navLink(ctx, r, "rail"))}
        </View>;
      })}
    </Scroll>
    <View role="button" testID="账号菜单" accessibilityLabel="账号菜单" onPress={() => ctx.modal("账号", () => profile(ctx, logout))}
      class="flex-row items-center gap-3 p-2 rounded hover:bg-ivory/10">
      <View class="w-9 h-9 rounded-full bg-foil items-center justify-center">
        <Text class="text-base font-semibold text-bookcloth" style={headingFace}>{ctx.user.username.slice(0, 1).toUpperCase()}</Text>
      </View>
      {grow(<Text class="text-sm font-semibold text-ivory" style={{numberOfLines: 1}}>{ctx.user.username}</Text>,
        <Text class="text-xs text-[#d8d5bc]">{describeRole(ctx.user)}</Text>)}
      {icon("more", "#d8d5bc")}
    </View>
  </View>;
}

export function workspace(ctx: Context, logout: () => void, page: () => JSX.Element) {
  const links = navigation(ctx.user);
  const mobile = ctx.mobile;
  const entry = matchRoute(ctx.path)!;
  const mainTabs = [...tabs(links), matchRoute("/more")!];
  const showBack = ctx.path !== entry.path || (mobile && !mainTabs.some(tab => tab.path === ctx.path));
  const canSwitch = canSelectAssetQueryLaboratory(ctx.user);
  return <View class="flex-1 flex-row bg-background">
    {!mobile && sidebar(ctx, links, logout)}
    <View class="flex-1 min-w-0">
      <View class="flex-row px-3 md:px-7 gap-2 md:gap-3 items-center h-14 md:h-[68px] bg-card border-b border-border"
        style={{backgroundImage:"linear-gradient(0deg, transparent 2px, #96734861 2px 3px, transparent 3px)"}}>
        {showBack && <View role="button" accessibilityLabel="返回" class="p-2 rounded hover:bg-muted" onPress={ctx.back}>{icon("back")}</View>}
        <Text class="text-lg md:text-xl font-semibold text-foreground" style={headingFace} role="header" accessibilityLevel={1}>{entry.title}</Text>
        <View class="flex-1" />
        <View class="flex-row items-center gap-2 rounded py-2 px-2 max-w-[52%] hover:bg-muted" testID="当前实验室"
          role={canSwitch ? "button" : "group"} onPress={canSwitch ? () => chooseLab(ctx) : undefined}>
          {icon(ctx.scope.kind === "remote" ? "link" : "lab", token("primary"))}
          <Text class="text-[13px] text-foreground shrink" style={{ numberOfLines: 1 }}>{ctx.labName || "选择实验室"}</Text>
          {canSwitch && icon("down", token("muted-foreground"), 15)}
        </View>
        <View role="button" accessibilityLabel="刷新页面" testID="刷新页面" class="p-2 rounded hover:bg-muted" onPress={() => ctx.refresh()}>{icon("refresh")}</View>
      </View>
      <Scroll class="flex-1" testID="内容区">
        <View class="p-3 md:p-6 lg:p-7 pb-10 w-full max-w-[1500px] self-center">{page()}</View>
      </Scroll>
      {mobile && <View class="flex-row bg-card border-t border-border" role="navigation">
        {mainTabs.map(r => navLink(ctx, r, "tab"))}
      </View>}
      {!mobile && <Binding />}
    </View>
  </View>;
}
