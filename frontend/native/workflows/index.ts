import type { Context, Page } from "../types";
import { approvals, mine } from "./borrow";
import { printers } from "./printers";
import { scan } from "./scan";

export { attachments, uploader, type Uploader } from "./attachments";
export { canBorrow, type AttachmentClaim } from "./contracts";
export { borrow } from "./borrow";
export { printLabels } from "./print";
export type { LabelSubject } from "./payload";

export function createWorkflows(ctx: Context): Page {
  switch (ctx.path) {
    case "/borrow-requests": return approvals(ctx);
    case "/borrow-requests/mine": return mine(ctx);
    case "/admin/label-printers": return printers(ctx);
    case "/scan": return scan(ctx);
    default: throw Error("未找到页面。");
  }
}
