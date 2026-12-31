import { localLaboratoryScope, remoteLaboratoryScope } from "../scope";
import type { Trust } from "../types";

export interface Identity {
  node_id: string;
  public_web_url: string;
}

export interface LabelSubject {
  type: "asset" | "item";
  title: string;
  resourceId: string;
  code?: string | null;
  subtitle?: string | null;
}

export function buildScanPayload(
  origin: string,
  target: Pick<LabelSubject, "type" | "resourceId"> & { laboratoryId: string; nodeId: string },
) {
  const query = new URLSearchParams({
    v: "1", n: target.nodeId, l: target.laboratoryId, t: target.type, i: target.resourceId,
  });
  return origin.replace(/\/+$/, "") + "/scan?" + query.toString();
}

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Never navigate to a scanned origin. Only IDs from a recognised v1 label
// may select a local laboratory or an existing, active federation trust.
export function scanRoute(raw: string, instance: string, trusts: Trust[]) {
  const input = raw.trim().split("#")[0];
  const query = new URLSearchParams(input.slice(input.indexOf("?") + 1));
  const node = query.get("n") ?? "";
  const lab = query.get("l") ?? "";
  const item = query.get("i") ?? "";
  const kind = query.get("t");
  if (query.get("v") !== "1" || !uuid.test(node) || !uuid.test(lab) || !uuid.test(item)
    || (kind !== "asset" && kind !== "item")) {
    throw Error("无法识别这个二维码，它可能不是本系统生成的。");
  }
  const path = (kind === "asset" ? "/assets/" : "/inventory/") + item;
  if (node === instance) return { path, scope: localLaboratoryScope(lab) };
  if (trusts.some(t => t.status === "active" && t.remote_node_id === node && t.remote_laboratory_id === lab)) {
    return { path, scope: remoteLaboratoryScope(node, lab) };
  }
  throw Error("这个二维码所属实验室尚未建立联邦互信，请联系管理员。");
}
