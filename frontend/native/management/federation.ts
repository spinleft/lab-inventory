import { Clipboard } from "nsh";
import { formatDate } from "../date";
import { columns, editField, openEditor, section } from "../editor";
import type { Context, Page, Trust } from "../types";
import {
  badge, button, card, empty, grow, muted, pair, row, stack, text, title,
} from "../ui";
import { entry, heading, listing, saveBar } from "./common";
import { trustPayload } from "./model";

interface PairingCode {
  pairing_code: string;
  expires_at: string;
  local_node_id: string;
  local_base_url: string;
  local_laboratory_id: string;
}
interface TrustInfo extends Trust {
  trust_id: string;
  created_at: string;
}
interface GuestLink {
  link_id: string;
  remote_username: string;
  remote_user_id: string;
  remote_user_type: string;
  local_guest_username: string;
  local_guest_user_id: string;
  last_seen_at: string;
}

const trustsPath = "/local/federation/trusts";
const linksPath = "/local/federation/guest-links";

export function federation(ctx: Context): Page {
  let pairing: PairingCode | undefined;
  let trusts: TrustInfo[] = [];
  let links: GuestLink[] = [];
  function generate() {
    ctx.run(async () => {
      pairing = await ctx.api.post<PairingCode>("/local/federation/pairing-codes");
      ctx.redraw();
    }, "配对码已生成");
  }
  function copy(value: string) {
    ctx.run(async () => {
      if (await Clipboard.writeText(value) === "failed") throw new Error("无法访问剪贴板");
    }, "配对码已复制");
  }
  function addTrust() {
    const form = { remote_base_url: "", remote_laboratory_id: "", pairing_code: "", tls_certificate_sha256: "" };
    openEditor(ctx, "添加联邦实验室", "link", () => stack(
      section(1, "远程实验室",
        editField("远程节点地址", form.remote_base_url, v => { form.remote_base_url = v; }, "https://lab.example"),
        editField("远程实验室 ID", form.remote_laboratory_id, v => { form.remote_laboratory_id = v; }),
      ),
      section(2, "配对验证",
        editField("配对码", form.pairing_code, v => { form.pairing_code = v; }),
        editField("TLS SHA-256 指纹", form.tls_certificate_sha256, v => { form.tls_certificate_sha256 = v; }, "可选，64 位十六进制"),
        muted("使用私有证书或 IP 证书时，请向对方管理员核对证书指纹。"),
      ),
    ), () => saveBar(ctx, () => ctx.api.post(trustsPath, trustPayload(form)), true));
  }
  function trustRecord(trust: TrustInfo) {
    const name = trust.remote_laboratory_name?.trim() || trust.remote_laboratory_id;
    const active = trust.status === "active";
    function revoke() {
      ctx.confirm("撤销联邦信任", "确认撤销与「" + name + "」的信任关系？", async () => {
        await ctx.api.delete(trustsPath + "/" + trust.trust_id);
        await ctx.reloadLabs();
        await ctx.refresh();
        ctx.notice("联邦信任已撤销");
      });
    }
    return entry(heading(name, trust.remote_laboratory_id), [
      ["远程节点", stack(text(trust.remote_base_url), muted(trust.remote_node_id))],
      ["状态", row(badge(active ? "已连接" : trust.status, active ? "success" : "danger"))],
      ["创建时间", text(formatDate(trust.created_at))],
    ], button("撤销联邦信任", revoke, "danger", !active));
  }
  function merge(link: GuestLink) {
    let target = "";
    openEditor(ctx, "合并访客关联", "link", () => stack(
      section(1, "当前关联",
        columns(pair("远程用户", link.remote_username), pair("当前访客", link.local_guest_username)),
      ),
      section(2, "合并目标",
        editField("目标访客 ID", target, v => { target = v; }, "已有本地访客用户 ID"),
        muted("保存后，远程用户会关联到指定的本地访客。"),
      ),
    ), () => saveBar(ctx, async () => {
      if (!target.trim()) throw new Error("请输入本地访客用户 ID");
      await ctx.api.post(linksPath + "/" + link.link_id + "/merge", { target_guest_user_id: target.trim() });
    }));
  }
  function guestRecord(link: GuestLink) {
    return entry(heading(link.remote_username, link.remote_user_type + " · " + link.remote_user_id), [
      ["本地访客", stack(text(link.local_guest_username), muted(link.local_guest_user_id))],
      ["最后访问", text(formatDate(link.last_seen_at))],
    ], button("合并", () => merge(link)));
  }

  return {
    async load() {
      [trusts, links] = await Promise.all([ctx.api.get<TrustInfo[]>(trustsPath), ctx.api.get<GuestLink[]>(linksPath)]);
    },
    render: () => stack(
      card(
        row(grow(heading("一次性配对码", "仅向需要配对的实验室管理员提供。")), button("生成配对码", generate)),
        pairing ? stack(
          row(grow(title(pairing.pairing_code)), button("复制配对码", () => copy(pairing!.pairing_code), "ghost")),
          pair("过期时间", formatDate(pairing.expires_at)),
          pair("本地节点", pairing.local_node_id),
          pair("本地地址", pairing.local_base_url),
          pair("实验室 ID", pairing.local_laboratory_id),
        ) : null,
      ),
      row(
        grow(title("已配对联邦实验室")),
        button("刷新", () => ctx.run(async () => { await ctx.reloadLabs(); await ctx.refresh(); })),
        button("添加联邦实验室", addTrust, "primary"),
      ),
      trusts.length ? listing(ctx, "远程实验室", trusts.map(trustRecord)) : empty("还未添加远程实验室"),
      heading("远程访客关联", "远程用户首次访问时自动创建本地访客，可合并至已有账号。"),
      links.length ? listing(ctx, "远程用户", links.map(guestRecord), 72) : empty("还没有远程用户访问记录"),
    ),
  };
}
