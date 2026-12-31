import { inviteGuest } from "../account";
import { formatDate } from "../date";
import { columns, editField, editSelect, openEditor, section } from "../editor";
import {
  canCreateGuestRegistrationCode, canManageUser, getCreatableRoles, isSystemAdmin,
  roleLabel, roleRequiresLaboratory, roleTone,
} from "../permissions";
import type { Context, CurrentUser, Lab, Page, UserTypeName } from "../types";
import { badge, button, muted, pair, row, stack, text } from "../ui";
import { editButtons, entry, heading, listing, saveBar, searchList, value } from "./common";
import { laboratoryPayload, userPayload, type UserForm } from "./model";

interface Laboratory extends Lab {
  address: string;
  contact: string | null;
  description: string | null;
  updated_at: string;
}

export function laboratories(ctx: Context): Page {
  const system = isSystemAdmin(ctx.user);
  const path = system ? "/admin/laboratories" : "/local/laboratory";
  const list = searchList("实验室");
  let items: Laboratory[] = [];

  function editor(lab?: Laboratory) {
    const form = {
      name: lab?.name ?? "", address: lab?.address ?? "",
      contact: lab?.contact ?? "", description: lab?.description ?? "",
    };
    openEditor(ctx, lab ? "编辑实验室" : "新建实验室", "lab", () => stack(
      section(1, "基本信息",
        editField("名称", form.name, v => { form.name = v; }),
        editField("描述", form.description, v => { form.description = v; }, "", false, true),
      ),
      section(2, "联系信息",
        editField("地址", form.address, v => { form.address = v; }),
        editField("联系方式", form.contact, v => { form.contact = v; }),
      ),
    ), () => saveBar(ctx, () => lab
      ? ctx.api.patch(system ? path + "/" + lab.laboratory_id : path, laboratoryPayload(form))
      : ctx.api.post(path, laboratoryPayload(form)), true));
  }

  return {
    async load() {
      items = system ? await ctx.api.get<Laboratory[]>(path)
        : ctx.user.laboratory ? [await ctx.api.get<Laboratory>(path)] : [];
    },
    render: () => list(
      items, lab => [lab.name, lab.address, lab.contact, lab.description],
      system ? button("新建实验室", () => editor(), "primary") : null,
      labs => listing(ctx, "实验室", labs.map(lab => entry(heading(lab.name, lab.description), [
        ["地址", text(lab.address)], ["联系", value(lab.contact)], ["更新时间", text(formatDate(lab.updated_at))],
      ], editButtons(ctx, () => editor(lab), system ? path + "/" + lab.laboratory_id : null,
        "实验室", "确认删除实验室「" + lab.name + "」？", true)))),
    ),
  };
}

interface User extends CurrentUser {
  phone_number?: string | null;
  description?: string | null;
  last_login_at: string | null;
}

export function users(ctx: Context): Page {
  const system = isSystemAdmin(ctx.user);
  const path = system ? "/admin/users" : "/local/users";
  const list = searchList("用户");
  let items: User[] = [];

  function editor(user?: User) {
    const self = user?.user_id === ctx.user.user_id;
    const roles = getCreatableRoles(ctx.user);
    const labs = system ? ctx.labs : ctx.user.laboratory ? [ctx.user.laboratory] : [];
    const form: UserForm = {
      username: user?.username ?? "", email: user?.email ?? "", password: "",
      description: user?.description ?? "", phone_number: user?.phone_number ?? "",
      user_type: user?.user_type.name ?? roles[0] ?? "user",
      laboratory_id: user?.laboratory?.laboratory_id ?? labs[0]?.laboratory_id ?? "",
    };
    openEditor(ctx, user ? "编辑用户" : "新建用户", "users", () => stack(
      section(1, "账号信息",
        columns(
          editField("用户名", form.username, v => { form.username = v; }),
          !user ? editField("初始密码", form.password, v => { form.password = v; }, "", true) : null,
        ),
      ),
      section(2, "权限范围",
        columns(
          self ? pair("角色", roleLabel(form.user_type)) : editSelect("角色", form.user_type,
            roles.map(role => ({ value: role, label: roleLabel(role) })), v => {
              form.user_type = v as UserTypeName;
              form.laboratory_id = roleRequiresLaboratory(v) ? form.laboratory_id || labs[0]?.laboratory_id || "" : "";
              ctx.redraw();
            }),
          roleRequiresLaboratory(form.user_type) ? (
            self ? pair("实验室", user?.laboratory?.name) : editSelect("实验室", form.laboratory_id,
              labs.map(l => ({ value: l.laboratory_id, label: l.name })), v => { form.laboratory_id = v; })
          ) : null,
        ),
      ),
      section(3, "联系方式",
        columns(
          editField("邮箱", form.email, v => { form.email = v; }),
          editField("电话", form.phone_number, v => { form.phone_number = v; }),
        ),
        editField("备注", form.description, v => { form.description = v; }, "账号用途或所属人员", false, true),
      ),
    ), () => saveBar(ctx, () => user
      ? ctx.api.patch(path + "/" + user.user_id, userPayload(form, self ? "self" : "edit"))
      : ctx.api.post(path, userPayload(form, "new")), self));
  }

  function record(user: User) {
    const editable = canManageUser(ctx.user, user);
    const role = user.user_type.name;
    const actions = editable ? editButtons(ctx, () => editor(user),
      user.user_id === ctx.user.user_id ? null : path + "/" + user.user_id,
      "用户", "确认删除用户「" + user.username + "」？") : muted("只读");
    return entry(heading(user.username, user.description), [
      ["角色与权限范围", stack(row(badge(roleLabel(role), roleTone(role))), text(user.laboratory?.name ?? "全部实验室"))],
      ["联系方式", stack(value(user.email), value(user.phone_number))],
      ["最近登录", text(formatDate(user.last_login_at))],
    ], actions);
  }

  return {
    async load() { items = await ctx.api.get<User[]>(path); },
    render: () => list(
      items, u => [u.username, u.email, u.phone_number, u.description, roleLabel(u.user_type.name), u.laboratory?.name],
      row(
        canCreateGuestRegistrationCode(ctx.user) ? button("邀请访客", () => inviteGuest(ctx)) : null,
        button("新建用户", () => editor(), "primary"),
      ),
      users => listing(ctx, "用户", users.map(record)),
    ),
  };
}
