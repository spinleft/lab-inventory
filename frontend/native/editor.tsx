import { Text, View, token, type JSX } from "nsh";
import { Input } from "nsh/base";
import { editorLine, inputFrame, inputInk, inputSurface } from "./controls";
import { icon } from "./icons";
import { cloth, headingFace } from "./ledger";
import type { Context, Option } from "./types";
import { button, selectControl } from "./ui";

type Element = JSX.Element;

export function openEditor(ctx: Context, title: string, glyph: string, render: () => Element,
  actions: () => Element, dispose?: () => void) {
  ctx.modal(title, render, dispose, { glyph, actions });
}

export function editorHeader(title: string, glyph: string, close: () => void) {
  return <View class="h-14 flex-row px-4 sm:px-6 gap-3 items-center bg-bookcloth border-b border-foil" style={cloth}>
    {icon(glyph, token("foil"), 21)}
    <Text role="header" class="flex-1 text-lg text-ivory font-semibold" style={headingFace}>{title}</Text>
    <View role="button" testID="关闭" accessibilityLabel="关闭" onPress={close}
      class="items-center justify-center h-10 w-10 rounded hover:bg-ivory/10 active:bg-ivory/20">
      {icon("close", token("ivory"), 19)}
    </View>
  </View>;
}

export function editorActions(ctx: Context, save: () => void, label = "保存", disabled = false) {
  return <View class="flex-row items-center justify-end gap-3">
    <View class="w-20">{button("取消", ctx.close)}</View>
    <View class="min-w-24">{button(label, save, "primary", disabled, "check")}</View>
  </View>;
}

export function filterActions(ctx: Context, reset: () => void, apply: () => void, label = "应用过滤") {
  return <View class="flex-row items-center justify-between">
    {button("重置", reset, "ghost")}
    {editorActions(ctx, apply, label)}
  </View>;
}

export function section(index: number, title: string, ...children: Element[]) {
  return <View class="gap-2 min-w-0">
    <View class="flex-row items-center gap-2 py-1">
      <Text class="text-sm text-primary font-semibold" style={headingFace}>{String(index).padStart(2, "0")}</Text>
      <View class="w-px h-3 bg-input" />
      <Text role="header" class="text-base font-semibold text-foreground shrink" style={headingFace}>{title}</Text>
      <View class="flex-1 ml-1 h-px bg-border" />
    </View>
    {children}
  </View>;
}

// Only the direction changes at the breakpoint. Keep the underlying inputs
// mounted so resizing the window does not discard a partially entered value.
export function columns(left: Element, right: Element) {
  return <View class="min-w-0 gap-2 sm:flex-row sm:items-center sm:gap-5">
    <View class="min-w-0 sm:flex-1">{left}</View>
    {right && <View class="min-w-0 sm:flex-1">{right}</View>}
  </View>;
}

export function editLine(label: string, control: Element) {
  const long = label.length > 8;
  return <View class={long ? "min-w-0 gap-1" : "min-w-0 flex-row items-center gap-2"}>
    {label && <Text class={"text-[13px] font-medium text-muted-foreground " +
      (long ? "" : label.length > 5 ? "w-[100px]" : "w-[72px]")}>{label}</Text>}
    <View class={long ? "min-w-0" : "flex-1 min-w-0"}>{control}</View>
  </View>;
}

export function editNote(label: string, value: string, onChange: (value: string) => void, placeholder = "", glyph = "pen") {
  return <View class="min-w-0 gap-1.5">
    <View class="flex-row items-center gap-1.5">
      {icon(glyph, token(glyph === "lock" ? "primary" : "accent-foreground"), 16)}
      <Text class="text-[13px] text-foreground font-medium">{label}</Text>
    </View>
    <Input testID={label} accessibilityLabel={label} defaultValue={value} multiline
      autoCapitalize="none" autoCorrect={false} placeholder={placeholder} onChange={e => onChange(e.value)}
      class={"h-[68px] leading-6 px-3 py-2 " + inputFrame + " " + inputInk} {...inputSurface()} />
  </View>;
}

export function editField(label: string, value: string, onChange: (value: string) => void,
  placeholder = "", secure = false, multiline = false, onSubmit?: () => void) {
  if (multiline) return editNote(label, value, onChange, placeholder);
  return editLine(label, singleInput(label, value, onChange, placeholder, secure, onSubmit));
}

function singleInput(label: string, value: string, onChange: (value: string) => void,
  placeholder = "", secure = false, onSubmit?: () => void) {
  return <Input testID={label || placeholder} accessibilityLabel={label || placeholder}
    class={editorLine + " " + inputFrame + " " + inputInk} {...inputSurface()}
    defaultValue={value} autoCapitalize="none" autoCorrect={false}
    placeholder={placeholder} masked={secure} onChange={e => onChange(e.value)} onSubmit={onSubmit} />;
}

export function quantityField(label: string, value: string, onChange: (value: string) => void, unit: string) {
  return editLine(label, <View class="flex-row items-center gap-2">
    <View class="flex-1 min-w-0">{singleInput(label, value, onChange)}</View>
    {unit && <Text class="text-[13px] text-muted-foreground max-w-[45%]">{unit}</Text>}
  </View>);
}

export function editSelect(label: string, value: string, options: Option[], onChange: (value: string) => void) {
  return editLine(label, selectControl(label, value, options, onChange, editorLine));
}

export function inset(...children: Element[]) {
  return <View class="min-w-0 bg-muted/60 border-l-2 border-border px-3 py-2 gap-2">{children}</View>;
}
