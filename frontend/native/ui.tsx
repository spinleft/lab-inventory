import { Text, View, signal, token, type JSX } from "nsh";
import { Input, Select } from "nsh/base";
import { buttonFaces, buttonSurface, formLine, inputFrame, inputInk, inputSurface, type ButtonVariant } from "./controls";
import { icon } from "./icons";
import { headingFace, paper } from "./ledger";
import type { Option, Tone } from "./types";

export function row(...children: JSX.Element[]) {
  return <View class="flex-row flex-wrap items-center gap-2">{children}</View>;
}
export function stack(...children: JSX.Element[]) {
  return <View class="gap-3 min-w-0">{children}</View>;
}
export function grow(...children: JSX.Element[]) {
  return <View class="flex-1 min-w-0 gap-1">{children}</View>;
}
export function card(...children: JSX.Element[]) {
  return <View class="min-w-0 rounded-md border border-border bg-card p-4 md:p-5 gap-3" style={paper()}>{children}</View>;
}
export function title(value: string) {
  return <Text role="header" class="text-base font-semibold text-foreground shrink" style={headingFace}>{value}</Text>;
}
export function text(value: string) {
  return <Text class="text-sm leading-5 text-foreground shrink">{value}</Text>;
}
export function muted(value: string) {
  return <Text class="text-[13px] leading-5 text-muted-foreground shrink">{value}</Text>;
}
export function divider() {
  return <View class="h-px bg-border" />;
}
export function pair(label: string, value: unknown) {
  return <View selectable class="flex-row items-start gap-3">
    <Text class="w-24 text-[13px] leading-5 text-muted-foreground">{label}</Text>
    <Text class="flex-1 text-sm leading-5 text-foreground">{value == null || value === "" ? "—" : String(value)}</Text>
  </View>;
}
export function empty(message: string) {
  return <View class="items-center gap-3 bg-muted/50 rounded-md py-7 px-4">
    {icon("box", token("muted-foreground"), 26)}{muted(message)}
  </View>;
}

const tones = {
  default: "muted-foreground", success: "accent-foreground", danger: "destructive",
  info: "info", warning: "primary",
} as const;
export function badge(value: string, tone: Tone = "default") {
  const ink = token(tones[tone]);
  return <View class="self-start max-w-full rounded-sm px-2 py-1" style={{
    outlineWidth: 1, outlineOffset: -1, outlineStyle: "solid", outlineColor: ink,
    rotate: tone === "success" ? -3 : tone === "warning" ? 2 : 0,
  }}>
    <Text class="text-xs font-medium" style={{color:ink}}>{value}</Text>
  </View>;
}

export function button(label: string, onPress: () => void, variant: ButtonVariant = "default", disabled = false, glyph?: string) {
  const face = disabled ? "inactive" : variant;
  const {box, ink} = buttonFaces[face];
  return <View role="button" accessibilityLabel={label} testID={label} disabled={disabled} onPress={onPress}
    accessibilityState={variant === "selected" ? {selected:true} : undefined}
    {...buttonSurface()}
    class={"min-h-10 md:min-h-9 max-w-full justify-center items-center py-2 rounded-[10px] border " +
      (glyph ? "flex-row gap-1.5 px-2 " : "px-3 ") + box}>
    {glyph && icon(glyph, token(ink), 16)}
    <Text class="font-medium text-sm text-center" style={{color: token(ink)}}>{label}</Text>
  </View>;
}

type FieldOptions = { secure?: boolean; multiline?: boolean; onSubmit?: () => void; glyph?: string };

export function field(label: string, value: string, onChange: (value: string) => void,
  placeholder = "", options: FieldOptions = {}) {
  const { secure = false, multiline = false, onSubmit, glyph } = options;
  return <View class="min-w-0 gap-1.5">
    {label ? <Text class="text-[13px] font-medium text-foreground">{label}</Text> : null}
    <Input testID={label || placeholder} accessibilityLabel={label || placeholder}
      {...inputSurface()}
      class={inputFrame + " " + inputInk + " " + (multiline ? "h-24 px-3 py-2 leading-6" : formLine) + (glyph ? " pl-10" : "")}
      defaultValue={value} autoCapitalize="none" autoCorrect={false}
      placeholder={placeholder} masked={secure} multiline={multiline}
      onChange={e => onChange(e.value)} onSubmit={onSubmit} />
    {glyph && <View class="absolute left-0 bottom-0 w-10 h-11 md:h-10 justify-center items-center" style={{pointerEvents:"none"}}>
      {icon(glyph, token("accent-foreground"), 17)}
    </View>}
  </View>;
}

export function select(label: string, value: string, options: Option[], onChange: (value: string) => void) {
  return <View class="gap-1.5 min-w-0">
    {label ? <Text class="text-[13px] font-medium text-foreground">{label}</Text> : null}
    {selectControl(label, value, options, onChange, formLine)}
  </View>;
}

export function selectControl(label: string, value: string, options: Option[], onChange: (value: string) => void, size: string) {
  const selected = signal(value);
  return <Select testID={label} accessibilityLabel={label} items={options.map(o => ({ title: o.label, value: o.value }))}
    value={selected()} onChange={e => { selected.set(e.value ?? ""); onChange(selected()); }}
    searchable={options.length > 7} searchPlaceholder="搜索选项" searchAccessibilityLabel="搜索选项"
    popupClass="bg-card rounded-md border border-border shadow-lg p-1" backdropClass="bg-black/35"
    itemClass="px-3 py-2.5 rounded focus:bg-muted selected:bg-accent text-foreground text-sm"
    searchClass={"h-10 px-3 " + inputFrame + " " + inputInk} searchStyle={inputSurface().style} empty={muted("没有匹配项")}
    trigger={<View class={"flex-row items-center gap-2 " + inputFrame + " " + size} {...inputSurface()}>
      <Text class="text-foreground text-sm flex-1" style={{ numberOfLines: 1 }}>{options.find(o => o.value === selected())?.label ?? "请选择"}</Text>
      {icon("down", token("accent-foreground"), 16)}
    </View>}
  />;
}

export function check(label: string, value: boolean, onChange: (value: boolean) => void) {
  const checked = signal(value);
  return <View class="flex-row gap-2 items-center py-2 max-w-full" role="checkbox" accessibilityLabel={label}
    accessibilityState={{ checked: checked() }} testID={label} onPress={() => { checked.set(!checked()); onChange(checked()); }}>
    <View class={"rounded-sm w-5 h-5 items-center justify-center border " + (checked() ? "bg-primary border-primary" : "border-input bg-card")}>
      {checked() ? icon("check", token("primary-foreground"), 16) : null}
    </View>{text(label)}
  </View>;
}
