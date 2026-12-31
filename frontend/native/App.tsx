import {
  cleanup, computed, host, keymap, mount, platform, Scroll, signal, Storage,
  Text, UrlScheme, View, windowSize, type JSX,
} from "nsh";
import { Dialog } from "nsh/base";
import { BackHandler } from "nsh/mobile";
import { Head } from "nsh/web";
import { account, applyTheme } from "./account";
import { ApiError, client, normalize, resolveDefault } from "./api";
import { dashboard } from "./dashboard";
import { defaultApi } from "./defaults";
import { editorHeader } from "./editor";
import { entryForm } from "./entry";
import { icon } from "./icons";
import { createManagement } from "./management";
import { canManageLaboratoryAssets, canRequestRemoteBorrow, isSystemAdmin } from "./permissions";
import { authorizedScope, matchRoute, parseAddress } from "./routes";
import {
  laboratoryCollectionPath, laboratoryScopeId, laboratoryScopeKey, localLaboratoryScope,
  parseLaboratoryScopeValue, type LaboratoryDataScope,
} from "./scope";
import { commands, directory, workspace } from "./shell";
import { createStock } from "./stock";
import type { Client, Context, CurrentUser, EditorOptions, Lab, Page, Trust } from "./types";
import { button, card, grow, muted, row, stack, text, title } from "./ui";
import { createWorkflows } from "./workflows";

const keys = {
  base: "labInventory.apiBaseUrl", scope: "labInventory.selectedLaboratoryScope",
  lab: "labInventory.selectedLaboratoryId", theme: "labInventory.theme",
};
const server = "/server-settings";
const login = "/login";
const home = "/dashboard";
const publicPages = [server, login, "/register"];

function modulePage(ctx: Context, logout: () => void): Page {
  const route = matchRoute(ctx.path)!;
  if (!route.allow(ctx.user)) {
    return { render: () => card(title("无法访问"), muted("当前账号没有访问该页面的权限。"),
      button("返回概览", () => ctx.go(home))) };
  }
  switch (route.path) {
    case "/dashboard": return dashboard(ctx);
    case "/admin":
    case "/more": return directory(ctx, logout);
    case "/assets":
    case "/inventory":
      if (!ctx.labId) return { render: () => card(title("尚未选择实验室"), muted("请先创建或选择实验室。")) };
      return createStock(ctx);
    case "/borrow-requests":
    case "/borrow-requests/mine":
    case "/scan":
    case "/admin/label-printers": return createWorkflows(ctx);
    default: return ctx.path.startsWith("/settings/") ? account(ctx) : createManagement(ctx);
  }
}

type Overlay = { title: string; render(): JSX.Element; dispose?(): void; editor?: EditorOptions };
type Notice = { message: string; error: boolean };
type BrowserConfig = { preferences?: Record<string, string>; apiBaseUrl?: string; origin?: string };
const describe = (error: unknown) => error instanceof Error ? error.message : String(error);

function App() {
  const mobile = computed(() => windowSize().width < 768);
  const scene = signal<() => JSX.Element>(() => <View class="flex-1 items-center justify-center">{muted("正在连接…")}</View>);
  const content = signal(0);
  const overlay = signal<Overlay | null>(null);
  const feedback = signal<Notice | null>(null);
  const busy = signal(false);
  const currentTitle = signal("Lab Inventory");
  const dialogs: Overlay[] = [];
  const previous: { address: string; scope: LaboratoryDataScope }[] = [];
  let timer: ReturnType<typeof setTimeout>;
  let current: Context | undefined;
  let page: Page | undefined;
  let user: CurrentUser | undefined;
  let base = "http://127.0.0.1:8000/api/v1";
  let defaultBase = base;
  let api: Client;
  let labs: Lab[] = [], trusts: Trust[] = [];
  let scope: LaboratoryDataScope = localLaboratoryScope("");
  let preferredScope: LaboratoryDataScope | null = null;
  let scopeWarning = "";
  let address = parseAddress(UrlScheme.url()).address;
  let destination = address;
  let epoch = 0;
  let configured = false;

  function notice(message: string, error = false) {
    clearTimeout(timer);
    feedback.set({ message, error });
    timer = setTimeout(() => feedback.set(null), error ? 6500 : 3200);
  }

  async function run(task: () => Promise<void>, success?: string) {
    if (busy()) return;
    busy.set(true);
    feedback.set(null);
    try {
      await task();
      if (success) notice(success);
    } catch (e) { notice(describe(e), true); }
    finally { busy.set(false); }
  }

  function close() {
    dialogs.pop()?.dispose?.();
    overlay.set(dialogs.at(-1) ?? null);
  }
  function modal(name: string, render: () => JSX.Element, dispose?: () => void, editor?: EditorOptions) {
    const dialog = { title: name, render, dispose, editor };
    dialogs.push(dialog);
    overlay.set(dialog);
  }
  function resetPage() {
    epoch++;
    while (dialogs.length) close();
    page?.dispose?.();
    page = current = undefined;
    feedback.set(null);
  }
  function bindClient() {
    const bound = client(base, () => {
      if (!user || api !== bound) return;
      destination = address;
      clearAccount();
      bindClient();
      openPage(login, "replace");
      notice("会话已过期，请重新登录。", true);
    });
    api = bound;
  }
  function clearAccount() {
    user = undefined;
    labs = [];
    trusts = [];
    scopeWarning = "";
    scope = localLaboratoryScope("");
    previous.length = 0;
  }
  async function loadUser() {
    const source = api;
    const me = await source.get<CurrentUser>("/auth/me");
    if (!me?.user_id || !me.username || !["root", "super_admin", "lab_admin", "user", "guest"].includes(me.user_type?.name))
      throw Error("服务端返回了无效的账号信息。");
    const [local, remote] = await Promise.allSettled([
      isSystemAdmin(me) ? source.get<Lab[]>("/admin/laboratories") : Promise.resolve(me.laboratory ? [me.laboratory] : []),
      canRequestRemoteBorrow(me) ? source.get<Trust[]>("/local/federation/trusts") : Promise.resolve([]),
    ]);
    if (source !== api) return;
    for (const request of [local, remote]) {
      if (request.status === "rejected" && request.reason instanceof ApiError && request.reason.status === 401)
        throw request.reason;
    }
    user = me;
    labs = local.status === "fulfilled" ? local.value : [];
    trusts = remote.status === "fulfilled" ? remote.value.filter(t => t.status === "active") : [];
    scopeWarning = local.status === "rejected" ? "暂时无法获取实验室列表。"
      : remote.status === "rejected" ? "联邦实验室暂时不可用。" : "";
    scope = authorizedScope(preferredScope, labs, trusts);
  }

  function saveScope(next: LaboratoryDataScope) {
    preferredScope = next;
    scope = next;
    void Storage.setItem(keys.scope, laboratoryScopeKey(scope)).catch(e => notice(describe(e), true));
    void (scope.kind === "local" ? Storage.setItem(keys.lab, scope.laboratoryId)
      : Storage.removeItem(keys.lab)).catch(e => notice(describe(e), true));
  }

  function updateAddress(url: string, mode: "push" | "replace") {
    address = url;
    if (platform.os === "web") UrlScheme.setUrl(url, { history: mode });
  }
  function back() {
    if (dialogs.length) { close(); return; }
    const last = previous.pop();
    openPage(last?.address ?? home, "replace", last?.scope);
  }

  async function authenticate() {
    try {
      await loadUser();
      openPage(publicPages.includes(parseAddress(destination).path) ? home : destination, "replace");
    } catch (error) {
      openPage(login, "replace");
      if (!(error instanceof ApiError && error.status === 401)) throw error;
    }
  }
  function logout() {
    void run(async () => {
      try { await api.post("/auth/logout"); }
      finally {
        clearAccount();
        destination = home;
        bindClient();
        openPage(login, "replace");
      }
    });
  }

  function showEntry(path: string, code?: string) {
    const form = entryForm({
      path, base, defaultBase, code, run, busy, go: target => openPage(target),
      cancel: configured ? () => user ? back() : openPage(login, "replace") : undefined,
      async connect(value) {
        await client(value).get("/health_check");
        await Storage.setItem(keys.base, value);
        if (value !== base) { clearAccount(); preferredScope = null; base = value; bindClient(); }
        configured = true;
        if (parseAddress(destination).path === "/register") openPage(destination, "replace");
        else await authenticate();
      },
      async reset() {
        await Storage.removeItem(keys.base);
        configured = false;
        base = defaultBase;
        clearAccount();
        bindClient();
        openPage(server, "replace");
      },
      async login(username, password) {
        await api.post("/auth/login", { username, password });
        await authenticate();
      },
      async register(data) {
        await api.post("/auth/guest-registration", data);
        openPage(login, "replace");
        notice("注册成功，请使用新账号登录。");
      },
    });
    scene.set(form);
  }

  function openPage(url: string, mode: "push" | "replace" = "push", nextScope?: LaboratoryDataScope) {
    let target = parseAddress(url);
    if (!configured && target.path !== server) target = parseAddress(server);
    if (!user && !publicPages.includes(target.path)) {
      destination = target.address;
      target = parseAddress(login);
    } else if (user && target.path === login) target = parseAddress(home);
    if (current && mode === "push" && (address !== target.address || nextScope)) {
      previous.push({ address, scope });
      if (previous.length > 60) previous.shift();
    }
    resetPage();
    updateAddress(target.address, mode);
    const route = matchRoute(target.path)!;
    currentTitle.set(route.title + " · Lab Inventory");
    if (!user || publicPages.includes(target.path)) {
      showEntry(target.path, target.params.code);
      return;
    }
    if (nextScope) saveScope(authorizedScope(nextScope, labs, trusts));
    if ((target.path.startsWith("/admin") || target.path === "/borrow-requests") && scope.kind === "remote")
      saveScope(authorizedScope(null, labs, trusts));
    const active = epoch;
    let loading = true;
    let failure = "";
    let pending: Promise<void> | undefined;
    function redraw() {
      if (active === epoch) content.update(n => n + 1);
    }
    async function refresh() {
      if (active !== epoch || !page) return;
      if (pending) return pending;
      const view = page;
      pending = (async () => {
        failure = "";
        try { await view.load?.(); }
        catch (e) { failure = describe(e); }
        finally { loading = false; pending = undefined; redraw(); }
      })();
      return pending;
    }
    const ctx: Context = {
      user, api, baseUrl: base, path: target.path, params: target.params,
      get labId() { return laboratoryScopeId(this.scope); },
      get labName() {
        const s = this.scope;
        return s.kind === "local" ? this.labs.find(l => l.laboratory_id === s.laboratoryId)?.name ?? ""
          : this.trusts.find(t => t.remote_node_id === s.remoteNodeId && t.remote_laboratory_id === s.remoteLaboratoryId)?.remote_laboratory_name || s.remoteLaboratoryId;
      },
      get mobile() { return mobile(); },
      get writable() { return this.scope.kind === "local" && canManageLaboratoryAssets(this.user, this.labId); },
      scope, labs, trusts, collection: name => laboratoryCollectionPath(ctx.scope, name, isSystemAdmin(ctx.user)),
      go: (url, next) => { if (active === epoch) openPage(url, "push", next); },
      back, redraw, refresh, close: () => { if (active === epoch) close(); },
      modal: (...args) => { if (active === epoch) modal(...args); },
      notice: (...args) => { if (active === epoch) notice(...args); },
      run: (task, success) => active === epoch ? run(task, success) : Promise.resolve(),
      async reloadLabs() {
        await loadUser();
        if (active !== epoch || !user) return;
        if (!route.allow(user) || laboratoryScopeKey(scope) !== laboratoryScopeKey(ctx.scope)) {
          openPage(route.path, "replace");
          return;
        }
        Object.assign(ctx, { user, labs, trusts, scope });
        scene.set(() => workspace(ctx, logout, render));
      },
      replaceParams(params) {
        if (active !== epoch) return;
        ctx.params = params;
        const search = new URLSearchParams(params).toString();
        updateAddress(ctx.path + (search ? "?" + search : ""), "replace");
      },
      confirm(name, description, action) {
        ctx.modal(name, () => stack(text(description), row(
          button("取消", ctx.close), button("确认", () => { ctx.close(); void ctx.run(action); }, "danger"))));
      },
    };
    current = ctx;
    page = modulePage(ctx, logout);
    function render() {
      content();
      if (loading) return muted("正在加载…");
      if (failure) return card(title("加载失败"), text(failure), button("重试", refresh));
      if (!scopeWarning) return page?.render();
      return stack(card(row(grow(muted(scopeWarning)), button("重试加载实验室", () => ctx.run(async () => {
        await loadUser();
        if (active === epoch) openPage(address, "replace");
      })))), page?.render());
    }
    scene.set(() => workspace(ctx, logout, render));
    void refresh();
  }

  async function init() {
    const config = platform.os === "web" && host.available()
      ? await host.call<BrowserConfig>("inventory.config").catch(() => ({} as BrowserConfig)) : {};
    const origin = config.origin ?? (platform.os === "web" && UrlScheme.url() ? new URL(UrlScheme.url()!).origin : undefined);
    defaultBase = resolveDefault(config.apiBaseUrl, origin, defaultApi);
    if (config.preferences && !await Storage.getItem("labInventory.migrated")) {
      for (const [name, value] of Object.entries(config.preferences)) {
        const key = "labInventory." + name;
        if (value && !await Storage.getItem(key)) await Storage.setItem(key, value);
      }
      await Storage.setItem("labInventory.migrated", "1");
    }
    const [stored, storedScope, lab, theme] = await Promise.all([keys.base, keys.scope, keys.lab, keys.theme].map(k => Storage.getItem(k)));
    applyTheme(theme);
    preferredScope = parseLaboratoryScopeValue(storedScope ?? "") ?? localLaboratoryScope(lab ?? "");
    base = defaultBase;
    if (stored) {
      try { base = normalize(stored); configured = true; }
      catch { await Storage.removeItem(keys.base); }
    }
    bindClient();
    if (!configured || [server, "/register"].includes(parseAddress(address).path)) openPage(address, "replace");
    else await authenticate();
  }

  function message() {
    const info = feedback();
    if (!info && !busy()) return null;
    return <View role="status" class={"absolute self-center top-3 mx-4 max-w-[90%] rounded-md px-4 py-3 shadow-md " +
      (info?.error ? "bg-[#902d24]" : "bg-[#25473c]")} onPress={() => feedback.set(null)}>
      <Text class="text-sm text-ivory">{info?.message ?? "正在处理…"}</Text>
    </View>;
  }
  function dialogBody(item: Overlay) {
    content();
    return item.render();
  }
  function dialogActions(editor: EditorOptions) {
    content();
    return editor.actions();
  }
  function dialog() {
    const item = overlay();
    if (!item) return message();
    const editor = item.editor;
    // Reserve the 56 pt header and the 64 pt action bar outside the editor's scroll area.
    const bodyHeight = () => editor
      ? Math.max(64, Math.floor(windowSize().height * 0.88) - 56 - 64)
      : Math.max(120, windowSize().height * 0.88 - 64);
    return <Dialog accessibilityLabel={item.title} animation="fade" backdropClass="bg-[#18261c]/50"
      class="bg-card rounded-md shadow-lg max-h-[88%] w-[94%] max-w-[660px] self-center my-auto overflow-hidden"
      onOpenChange={e => { if (!e.open && overlay() === item) close(); }}>
      {editor ? editorHeader(item.title, editor.glyph, close) : <View class="px-5 py-3 flex-row items-center bg-muted border-b border-border">
        {grow(title(item.title))}
        <View role="button" testID="关闭" accessibilityLabel="关闭" class="p-2 hover:bg-card rounded" onPress={close}>{icon("close")}</View>
      </View>}
      <Scroll style={{ maxHeight: bodyHeight() }} testID="弹窗内容">
        <View class={editor ? "p-4 sm:px-6 sm:py-5" : "p-5"}>{dialogBody(item)}</View>
      </Scroll>
      {editor && <View class="h-16 justify-center bg-muted border-t border-border px-4 sm:px-6">{dialogActions(editor)}</View>}
      {message()}
    </Dialog>;
  }

  cleanup(keymap.bind("mod+k", () => {
    if (overlay()?.title === "搜索页面") close();
    else if (current && !dialogs.length) commands(current);
  }));
  if (platform.os === "android") {
    BackHandler.on("press", () => {
      if (!previous.length && address !== "/register" && !(configured && address === server)) return false;
      back();
      return true;
    });
  }
  cleanup(UrlScheme.on("change", e => {
    const target = parseAddress(e.url).address;
    const last = e.reason === "back" ? previous.pop() : undefined;
    openPage(target, "replace", last?.address === target ? last.scope : undefined);
  }));
  cleanup(() => { clearTimeout(timer); resetPage(); });
  void init().catch(e => {
    if (!api) { bindClient(); openPage(server, "replace"); }
    notice(describe(e), true);
  });
  return <View class="flex-1 bg-background pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)]">
    <Head title={currentTitle()} lang="zh-CN" />
    {scene()()}
    {dialog()}
  </View>;
}
mount(App);
