import { Text, View, token } from "nsh";
import { inviteGuest } from "./account";
import { buttonFaces, buttonSurface } from "./controls";
import { formatDate } from "./date";
import { icon } from "./icons";
import { frontPage, headingFace, paper } from "./ledger";
import { canAccessAssets, canCreateGuestRegistrationCode, describeRole } from "./permissions";
import { navigation } from "./routes";
import { states, stateTone } from "./stock/fields";
import type { Context, Page } from "./types";
import { badge, button, card, divider, empty, grow, muted, row, stack, text, title } from "./ui";

interface Recent {
  inventory_item_id: string;
  asset: { name: string; model?: string };
  status: string;
  serial_number?: string;
  batch_number?: string;
  updated_at: string;
}

export function dashboard(ctx: Context): Page {
  let assets: number | undefined, stock: number | undefined, available: number | undefined;
  let items: Recent[] | undefined;
  const showStock = canAccessAssets(ctx.user) && !!ctx.labId;
  const details = (item: Recent, index: number) => <View class="flex-row items-center gap-3 rounded py-3 px-2 hover:bg-muted active:bg-accent"
    style={index ? {boxShadow: "inset 0 1px 0 " + token("border")} : undefined}
    role="button" onPress={() => ctx.go("/inventory/" + item.inventory_item_id)}>
    <View class="bg-muted p-2 rounded">{icon("box", token("accent-foreground"))}</View>
    {grow(text(item.asset.name), muted([item.serial_number || item.batch_number, item.asset.model].filter(Boolean).join(" · ") || "未标记批次"))}
    {!ctx.mobile && muted(formatDate(item.updated_at))}
    {badge(states[item.status] ?? item.status, stateTone(item.status))}
    {icon("next", token("muted-foreground"), 16)}
  </View>;
  const metric = (name: string, glyph: string, value: number | undefined, path: string) =>
    <View class="flex-1 gap-3 bg-card rounded-md border border-border p-3 md:p-5 hover:border-primary/50 active:bg-accent" style={paper()}
      role="button" accessibilityLabel={name} onPress={() => ctx.go(path)}>
      <View class="flex-row items-center justify-between">
        {muted(name)}{!ctx.mobile && icon(glyph, token("primary"), 20)}
      </View>
      <Text class="text-2xl md:text-3xl font-semibold text-foreground" style={headingFace}>{value?.toLocaleString("zh-CN") ?? "—"}</Text>
    </View>;

  return {
    async load() {
      if (!showStock) return;
      const results = await Promise.allSettled([
        ctx.api.get<{ total: number }>(ctx.collection("assets"), { limit: 1, offset: 0 }),
        ctx.api.get<{ total: number; items: Recent[] }>(ctx.collection("inventory-items"), { limit: 5, offset: 0 }),
        ctx.api.get<{ total: number }>(ctx.collection("inventory-items"), { status: "available", limit: 1, offset: 0 }),
      ]);
      const [catalog, inventory, usable] = results;
      assets = catalog.status === "fulfilled" ? catalog.value.total : undefined;
      stock = inventory.status === "fulfilled" ? inventory.value.total : undefined;
      items = inventory.status === "fulfilled" ? inventory.value.items : undefined;
      available = usable.status === "fulfilled" ? usable.value.total : undefined;
    },
    render() {
      const common = navigation(ctx.user).filter(r =>
        ["/admin/laboratories", "/admin/users", "/audit-logs", "/borrow-requests", "/borrow-requests/mine"].includes(r.path));
      const quick = card(title("常用入口"), ...common.map(r =>
        <View class="flex-row items-center py-2 gap-3 rounded hover:bg-muted" role="button" onPress={() => ctx.go(r.path)}>
          {icon(r.icon, token("primary"))}{grow(text(r.title))}{icon("next")}
        </View>),
        canCreateGuestRegistrationCode(ctx.user) && button("邀请访客", () => inviteGuest(ctx)),
        button("个人资料", () => ctx.go("/settings/profile")));
      const recent = card(row(grow(title("最近更新的库存")), button("查看全部", () => ctx.go("/inventory"), "ghost")),
        divider(), items?.length ? <View>{items.map(details)}</View> :
        empty(items ? "当前实验室还没有库存记录。" : "暂时无法读取库存，请刷新重试。"));
      return <View class="gap-4">
        <View class="bg-card rounded-md p-5 md:p-6 gap-4" style={frontPage()}>
          <View class="flex-row items-center gap-2">
            <View class="bg-accent-foreground h-2 w-2 rounded-full" />
            <Text class="text-accent-foreground text-[13px]">在线</Text>
            <Text class="text-muted-foreground text-[13px]">{ctx.user.username + "   /   " + describeRole(ctx.user)}</Text>
          </View>
          <View class="flex-row gap-3 items-center">
            {grow(<Text class="text-xl md:text-2xl font-semibold text-foreground" style={headingFace}>{ctx.labName || "全部实验室"}</Text>,
              <Text class="text-sm text-muted-foreground">{ctx.scope.kind === "remote" ? "联邦实验室 · 只读访问" : ctx.writable ? "本地实验室 · 可管理资产与库存" : "当前数据范围"}</Text>)}
            {canAccessAssets(ctx.user) && <View role="button" onPress={() => ctx.go("/scan")}
              class={"flex-row items-center gap-2 rounded-[10px] px-3 py-3 " + buttonFaces.primary.box} {...buttonSurface()}>
              {icon("scan", token("action-foreground"), 20)}<Text class="text-action-foreground text-sm font-semibold">扫码查找</Text>
            </View>}
          </View>
        </View>
        {showStock && <View class="flex-row gap-2 md:gap-4">
          {metric("资产种类", "box", assets, "/assets")}
          {metric("库存条目", "stock", stock, "/inventory")}
          {metric("可用条目", "check", available, "/inventory?status=available")}
        </View>}
        {showStock && (assets == null || stock == null || available == null) && muted("部分统计暂时无法获取。")}
        {showStock ? <View class="gap-4 lg:flex-row lg:items-start">
          <View class="lg:flex-1">{recent}</View><View class="lg:w-64">{quick}</View>
        </View> : stack(muted("选择实验室后可以查看库存统计。"), quick)}
      </View>;
    },
  };
}
