import { token, type ViewStyle } from "nsh";

const transition: ViewStyle = {
  transitionProperty: "backgroundColor, borderColor, boxShadow",
  transitionDuration: 140,
  transitionTimingFunction: "ease-out",
};

export const inputFrame = "rounded-[10px] border border-field-edge bg-writing hover:border-focus-ink focus:border-focus-ink";
export const inputInk = "text-foreground text-sm placeholder:text-muted-foreground caret-focus-ink";
export const editorLine = "h-11 sm:h-9 px-2.5";
export const formLine = "h-11 md:h-10 px-3";

// Paint the focus ring outside the field so that its content stays in place.
export function inputSurface() {
  const focus: ViewStyle = {
    borderColor: token("focus-ink"),
    boxShadow: "0 0 0 3px " + token("focus-halo"),
  };
  return { style: transition, focusStyle: focus, expandedStyle: focus };
}

export const buttonFaces = {
  primary: {
    box: "bg-action border-transparent hover:bg-action-hover active:bg-action-pressed",
    ink: "action-foreground",
  },
  default: {
    box: "bg-key border-field-edge hover:border-focus-ink hover:bg-selected active:bg-accent",
    ink: "foreground",
  },
  selected: {
    box: "bg-selected border-transparent hover:border-focus-ink active:bg-accent",
    ink: "focus-ink",
  },
  danger: {
    box: "bg-destructive/10 border-transparent hover:bg-destructive/15 active:bg-destructive/25",
    ink: "destructive",
  },
  ghost: {
    box: "border-transparent hover:bg-selected active:bg-accent",
    ink: "focus-ink",
  },
  inactive: {
    box: "bg-inactive border-transparent",
    ink: "muted-foreground",
  },
} as const;

export type ButtonVariant = Exclude<keyof typeof buttonFaces, "inactive">;

export function buttonSurface() {
  const focusVisibleStyle: ViewStyle = {
    outlineWidth: 2, outlineStyle: "solid", outlineColor: token("focus-ink"), outlineOffset: 2,
  };
  return { style: transition, focusVisibleStyle };
}
