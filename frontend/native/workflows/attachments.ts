import { mkdir, readdir, rmdir, unlink, writeFile } from "fs/promises";
import { Picker, platform } from "nsh";
import { FileDialog } from "nsh/desktop";
import { formatDate } from "../date";
import { columns, editField, editNote, editSelect } from "../editor";
import type { Context } from "../types";
import { badge, button, card, divider, grow, muted, row, stack, text, title } from "../ui";
import { toClaim, type Draft } from "./contracts";

interface FileDetails {
  original_file_name: string;
  file_size_bytes: number;
}

interface Attachment {
  attachment_id: string;
  is_public: boolean;
  display_name: string;
  created_at: string;
  description: string | null;
  file: FileDetails;
}

function fileSize(bytes: number) {
  if (bytes < 1024) return bytes + " B";
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + " KB";
  return (bytes / 1024 / 1024).toFixed(1) + " MB";
}

const visibility = [
  { label: "选择可见性", value: "" },
  { label: "公开", value: "public" },
  { label: "内部", value: "internal" },
];

export type Uploader = ReturnType<typeof uploader>;

export function uploader(ctx: Context) {
  const path = ctx.collection("file-uploads");
  let pending: (Draft & { size: number })[] = [];
  let disposed = false;
  let picking = false;
  function forget(id: string) {
    pending = pending.filter(file => file.id !== id);
  }
  function remove(id: string) {
    return ctx.run(async () => {
      await ctx.api.delete(path + "/" + id);
      forget(id);
      ctx.redraw();
    });
  }
  function pick() {
    return ctx.run(async () => {
      if (!ctx.writable) throw Error("无法向当前实验室上传文件。");
      picking = true;
      try {
        const files = await Picker.pickFiles({ multiple: true });
        for (const file of files) {
          if (disposed) break;
          if (!file.file) throw Error("文件过大，无法上传 " + file.name);
          const body = new FormData();
          body.append("file", file.file, file.name);
          const upload = await ctx.api.post<FileDetails & { upload_id: string }>(path, body);
          if (disposed) {
            await ctx.api.delete(path + "/" + upload.upload_id);
            break;
          }
          pending.push({
            id: upload.upload_id, name: upload.original_file_name, size: upload.file_size_bytes,
            display: upload.original_file_name, description: "", visibility: "",
          });
        }
      } finally {
        picking = false;
        if (!disposed) ctx.redraw();
      }
    });
  }
  return {
    claims() {
      if (picking) throw Error("请等待文件上传完成。");
      return pending.map(toClaim);
    },
    count: () => pending.length,
    forget,
    commit() { pending = []; },
    dispose() {
      disposed = true;
      // Temporary uploads also expire server-side if the network is unavailable.
      void Promise.allSettled(pending.map(file => ctx.api.delete(path + "/" + file.id)));
      pending = [];
    },
    render() {
      return stack(
        row(grow(text("上传附件"), muted("保存前请为每个附件选择公开或内部。")), button(picking ? "上传中…" : "选择文件", pick, "default", picking)),
        ...pending.map(file => stack(
          divider(),
          row(grow(text(file.name), muted(fileSize(file.size))), button("移除附件", () => remove(file.id), "ghost")),
          columns(editField("显示名", file.display, v => file.display = v, file.name),
            editSelect("附件可见性", file.visibility, visibility, v => file.visibility = v)),
          editNote("描述", file.description, v => file.description = v, "可选"),
        )),
      );
    },
  };
}

async function save(blob: Blob, name: string) {
  const fileName = name.replace(/[\\/:*?"<>|\u0000-\u001f\u202a-\u202e\u2066-\u2069]/g, "_")
    .trim().replace(/^\.+|\.+$/g, "") || "attachment";
  if (platform.os === "web") {
    // Browser FileDialog does not expose save paths. Retain the authenticated
    // response and download an object URL rather than opening the raw endpoint.
    const { document } = globalThis as unknown as {
      document: { createElement(tag: "a"): { href: string; download: string; click(): void } };
    };
    const link = document.createElement("a");
    link.download = fileName;
    link.href = URL.createObjectURL(blob);
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
    return;
  }
  if (platform.desktop) {
    const path = await FileDialog.saveFile({ fileName });
    if (path) await writeFile(path, new Uint8Array(await blob.arrayBuffer()));
    return;
  }

  const { Share } = await import("nsh-extra");
  const root = "${dataDir}/exports";
  const folder = root + "/" + Date.now();
  await mkdir(folder, { recursive: true });
  // Android's chooser returns before its recipient has read the file.
  // Reclaim older exports on the next save, giving other apps a day to finish.
  const stale = (await readdir(root)).filter(dir => /^\d+$/.test(dir) && Number(dir) < Date.now() - 86_400_000);
  await Promise.allSettled(stale.map(async dir => {
    const path = root + "/" + dir;
    for (const file of await readdir(path)) await unlink(path + "/" + file);
    await rmdir(path);
  }));
  const path = folder + "/" + fileName;
  await writeFile(path, new Uint8Array(await blob.arrayBuffer()));
  let keep = false;
  try {
    const result = await Share.show({ files: [path], title: fileName });
    keep = platform.os === "android" && result.action === "shared";
  } finally {
    if (!keep) {
      await unlink(path);
      await rmdir(folder);
    }
  }
}

export function attachments(ctx: Context, type: "asset" | "item", id: string) {
  const path = ctx.collection((type === "asset" ? "assets/" : "inventory-items/") + id + "/attachments");
  const uploads = uploader(ctx);
  let files: Attachment[] = [];
  let error = "";
  async function load() {
    if (ctx.scope.kind === "remote") return;
    try {
      files = await ctx.api.get<Attachment[]>(path);
      error = "";
    } catch (e) {
      error = e instanceof Error ? e.message : "无法获取附件列表。";
    }
  }
  async function refresh() {
    await load();
    ctx.redraw();
  }
  function bind() {
    return ctx.run(async () => {
      const claims = uploads.claims();
      try {
        for (const claim of claims) {
          await ctx.api.post(path, claim);
          // A retry after a partial failure must not claim the same file twice.
          uploads.forget(claim.upload_id);
        }
      } finally {
        await refresh();
      }
    }, "附件已添加");
  }
  function remove(file: Attachment) {
    ctx.confirm("删除附件", "删除后将无法访问「" + file.display_name + "」。", async () => {
      await ctx.api.delete(ctx.collection("attachments/" + file.attachment_id));
      await refresh();
      ctx.notice("附件已删除");
    });
  }
  function download(file: Attachment) {
    return ctx.run(async () => {
      const result = await ctx.api.downloadBlob(ctx.collection("attachments/" + file.attachment_id + "/download"));
      await save(result.blob, result.fileName || file.file.original_file_name);
    });
  }
  return {
    load,
    dispose: uploads.dispose,
    render() {
      if (ctx.scope.kind === "remote") return null;
      return card(
        row(title("附件"), badge(String(files.length))),
        error ? row(grow(text(error)), button("重试", refresh)) : !files.length ? muted("这条记录还没有附件。") : null,
        ...files.map(file => stack(
          divider(),
          row(grow(title(file.display_name), muted([file.file.original_file_name, fileSize(file.file.file_size_bytes),
            formatDate(file.created_at)].join(" · "))), badge(file.is_public ? "公开" : "内部", file.is_public ? "success" : "warning")),
          file.description ? text(file.description) : null,
          row(button("下载", () => download(file)), ctx.writable ? button("删除", () => remove(file), "danger") : null),
        )),
        ctx.writable ? stack(divider(), uploads.render(), uploads.count() ? button("添加附件", bind, "primary") : null) : null,
      );
    },
  };
}
