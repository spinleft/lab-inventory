import { canRequestBorrow, canRequestRemoteBorrow } from "../permissions";
import {
  laboratoryCollectionPath, localLaboratoryScope, remoteLaboratoryScope,
  type LaboratoryDataScope,
} from "../scope";
import type { Client, Context, CurrentUser, Trust } from "../types";

export function canBorrow(
  { user, scope }: Pick<Context, "user" | "scope">,
  item: { status: string; laboratory_id: string },
) {
  if (item.status !== "available") return false;
  if (scope.kind === "remote") return canRequestRemoteBorrow(user);
  return canRequestBorrow(user) && (
    user.user_type.name === "guest" || user.laboratory?.laboratory_id !== item.laboratory_id
  );
}

export interface Request {
  asset_name: string;
  asset_model: string | null;
  borrow_request_id: string;
  inventory_item_id: string;
  created_at: string;
  request_note: string | null;
  decision_note: string | null;
  status: "pending" | "approved" | "rejected" | "cancelled";
}

interface Origin {
  name: string;
  scope: LaboratoryDataScope;
}

export function applicantScopes(user: CurrentUser, trusts: Trust[]): Origin[] {
  if (!user.laboratory) return [];
  const result: Origin[] = [{
    name: user.laboratory.name,
    scope: localLaboratoryScope(user.laboratory.laboratory_id),
  }];
  if (canRequestRemoteBorrow(user)) {
    for (const trust of trusts) {
      if (trust.status === "active") result.push({
        name: trust.remote_laboratory_name?.trim() || trust.remote_laboratory_id,
        scope: remoteLaboratoryScope(trust.remote_node_id, trust.remote_laboratory_id),
      });
    }
  }
  return result;
}

export type MyRequest = Request & Origin;

export function cancelPath(request: MyRequest) {
  return laboratoryCollectionPath(request.scope, "borrow-requests/" + request.borrow_request_id + "/cancel");
}

// A partner's proxy identifies the caller, so its own list already means "mine".
export async function loadRequests(api: Client, scopes: Origin[]) {
  const results = await Promise.allSettled(scopes.map(async origin => {
    const path = origin.scope.kind === "local" ? "borrow-requests/mine" : "borrow-requests";
    const rows = await api.get<Request[]>(laboratoryCollectionPath(origin.scope, path));
    return rows.map(row => ({ ...row, ...origin }));
  }));
  const requests: MyRequest[] = [];
  const failures: string[] = [];
  results.forEach((result, index) => {
    if (result.status === "fulfilled") requests.push(...result.value);
    else failures.push(scopes[index].name);
  });
  requests.sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  return { requests, failures };
}

export interface Draft {
  id: string;
  name: string;
  description: string;
  display: string;
  visibility: string;
}

export interface AttachmentClaim {
  description: string | null;
  display_name: string;
  upload_id: string;
  is_public: boolean;
}

export function toClaim(file: Draft): AttachmentClaim {
  if (file.visibility !== "internal" && file.visibility !== "public") {
    throw Error("请为每个附件选择可见性。");
  }
  return {
    description: file.description.trim() || null,
    display_name: file.display.trim() || file.name,
    is_public: file.visibility === "public",
    upload_id: file.id,
  };
}
