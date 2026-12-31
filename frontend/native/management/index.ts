import { matchRoute } from "../routes";
import type { Context, Page } from "../types";
import { empty } from "../ui";
import { audit } from "./audit";
import { federation } from "./federation";
import { parameters } from "./parameters";
import { laboratories, users } from "./people";
import { treePage } from "./trees";
import { units } from "./units";

export function createManagement(ctx: Context): Page {
  if (!matchRoute(ctx.path)?.allow(ctx.user)) return { render: () => empty("无法访问") };
  switch (ctx.path) {
    case "/admin/laboratories": return laboratories(ctx);
    case "/admin/users": return users(ctx);
    case "/admin/federation": return federation(ctx);
    case "/audit-logs": return audit(ctx);
  }
  if (!ctx.writable || !ctx.labId || ctx.scope.kind !== "local") {
    return { render: () => empty("请先选择有管理权限的本地实验室。") };
  }
  switch (ctx.path) {
    case "/admin/asset-categories": return treePage(ctx, true);
    case "/admin/locations": return treePage(ctx, false);
    case "/admin/units": return units(ctx);
    case "/admin/asset-parameters": return parameters(ctx);
    default: return { render: () => empty("无法访问") };
  }
}
