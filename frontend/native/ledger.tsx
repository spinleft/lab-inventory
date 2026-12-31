import { View, token } from "nsh";

// Keep the existing type scale, including each heading's explicit line height.
export const headingFace = { fontFamily: "Georgia, 'Songti SC', STSong, 'Noto Serif CJK SC', SimSun, serif" };

// Gradients and shadows paint inside or behind existing boxes. They never
// consume the padding used by text, tables or hit targets.
export const cloth = {
  backgroundImage: [
    "repeating-linear-gradient(88deg, #ffe5ab09 0 1px, transparent 1px 3px)",
    "repeating-linear-gradient(0deg, #051c1512 0 1px, transparent 1px 3px)",
    "linear-gradient(135deg, #d8f2bb17, #061f1838)",
  ].join(", "),
  boxShadow: "inset -3px 0 7px #0d261d4a",
};

export function paper() {
  return {
    backgroundImage: "linear-gradient(120deg, #bd884306, transparent 64%)",
    boxShadow: "0 1px 0 #51433030, 1px 4px 0 -2px " + token("paper-edge") + ", 0 4px 7px #332a1717",
  };
}

export function frontPage() {
  return {
    ...paper(),
    backgroundImage: "linear-gradient(90deg, transparent 10px, #b3644059 10px 11px, transparent 11px), " +
      "linear-gradient(115deg, #d6ac6414, transparent 56%, #b88d470b)",
  };
}

// The seam and brass loops fit in the gutter on wide screens. They are
// separate from the scroll view so they stay on the spine when a page moves.
export function Binding() {
  return <View class="absolute top-0 bottom-0 -left-3 w-7" style={{pointerEvents:"none"}}>
    <View class="absolute top-0 bottom-0 left-1 w-px" style={{
      backgroundImage:"repeating-linear-gradient(0deg, #eed4a260 0 4px, transparent 4px 7px)",
    }} />
    {(["25%", "75%"] as const).map(top => <View class="absolute left-0 w-7 h-2 rounded-full" style={{
      top,
      backgroundImage:"linear-gradient(180deg, #896638, #f7dfa8 25%, #ffedc6 37%, #bc9553 68%, #805927 90%, #d1a865)",
      boxShadow:"0 2px 3px #3929135c",
    }} />)}
  </View>;
}
