import { Canvas, Path2D, View, token } from "nsh";

const paths: Record<string, string> = {
  home: "M3 3H10V10H3Z M14 3H21V10H14Z M3 14H10V21H3Z M14 14H21V21H14Z",
  box: "M3 7L12 2L21 7V17L12 22L3 17Z M3 7L12 12L21 7 M12 12V22 M7.5 4.5L16.5 9.5",
  stock: "M3 4H21V11H3Z M3 14H21V21H3Z M10 7.5H14 M10 17.5H14",
  scan: "M3 9V4H8 M16 4H21V9 M3 15V20H8 M16 20H21V15 M2 12H22 M8 8V9 M12 8V9 M16 8V9 M8 15V16 M12 15V16 M16 15V16",
  swap: "M3 7H21L16 2 M21 17H3L8 22",
  clock: "M21 12A9 9 0 1 1 3 12A9 9 0 0 1 21 12 M12 6V12L16 14",
  lab: "M8 3H16 M10 3V10L4 19Q3 21 6 21H18Q21 21 20 19L14 10V3 M8 14H16",
  users: "M13 8A4 4 0 1 1 5 8A4 4 0 1 1 13 8 M2 20V19Q2 15 9 15T16 19V20 M17 5Q22 8 17 11 M18 15Q22 16 22 20",
  user: "M16 7A4 4 0 1 1 8 7A4 4 0 1 1 16 7 M4 21V19Q4 14 12 14Q20 14 20 19V21",
  mail: "M3 5H21V19H3Z M3 6L12 13L21 6",
  phone: "M8 2H16Q18 2 18 4V20Q18 22 16 22H8Q6 22 6 20V4Q6 2 8 2Z M10 18H14",
  calendar: "M4 5H20V21H4Z M4 10H20 M8 3V7 M16 3V7 M8 14H9 M13 14H14 M8 17H9",
  login: "M14 4H21V20H14 M3 12H16 M11 7L16 12L11 17",
  link: "M10 8L14 4Q18 0 21 4Q24 7 20 11L16 15 M8 9L4 13Q0 17 4 20Q7 23 11 19L15 15 M8 16L16 8",
  tree: "M3 3H10V9H3Z M6 9V18H13 M13 15H21V21H13Z M13 6H21V12H13Z M10 6H13",
  sliders: "M3 6H9 M13 6H21 M3 12H15 M19 12H21 M3 18H5 M9 18H21 M9 4H13V8H9Z M15 10H19V14H15Z M5 16H9V20H5Z",
  pin: "M12 22Q4 15 4 10A8 8 0 1 1 20 10Q20 15 12 22Z M15 10A3 3 0 1 1 9 10A3 3 0 1 1 15 10",
  ruler: "M2 15L15 2L22 9L9 22Z M6 11L9 14 M9 8L11 10 M12 5L15 8",
  print: "M6 9V3H18V9 M6 17H3V9H21V17H18 M6 14H18V21H6Z M17 11.5H18",
  log: "M5 3H19V21H5Z M9 8H15 M9 12H15 M9 16H13",
  lock: "M5 10H19V21H5Z M8 10V7A4 4 0 0 1 16 7V10 M12 14V17",
  eye: "M2 12Q12 -3 22 12Q12 27 2 12Z M15 12A3 3 0 1 1 9 12A3 3 0 1 1 15 12",
  pen: "M4 16L17 3L21 7L8 20L3 21Z M14 6L18 10 M4 16L8 20",
  more: "M4 12H5 M11 12H12 M18 12H19",
  search: "M17 10A7 7 0 1 1 3 10A7 7 0 1 1 17 10 M15 15L21 21",
  refresh: "M4 10A8 8 0 0 1 18 6L21 9 M21 4V9H16 M20 14A8 8 0 0 1 6 18L3 15 M3 20V15H8",
  back: "M15 5L8 12L15 19", next: "M9 5L16 12L9 19", down: "M6 9L12 15L18 9",
  close: "M6 6L18 18M6 18L18 6", check: "M4 12L10 18L20 6",
  logout: "M10 4H4V20H10 M10 12H21L17 8 M21 12L17 16",
};

export function icon(name: string, tint = token("muted-foreground"), size = 18) {
  return <Canvas style={{ width: size, height: size }} draw={cx => {
    cx.scale(size / 24, size / 24);
    cx.strokeStyle = tint;
    cx.lineWidth = name === "more" ? 3.5 : 1.8;
    cx.lineJoin = "round";
    cx.lineCap = "round";
    cx.stroke(new Path2D(paths[name] ?? paths.box));
  }} />;
}

export function mark(size = 36) {
  return <View class="rounded-md bg-[#25473c] items-center justify-center" style={{ height: size, width: size }}>
    <Canvas style={{ width: size, height: size }} draw={cx => {
      cx.scale(size / 96, size / 96);
      cx.fillStyle = "#e9c687"; cx.fill(new Path2D("M48 14L81 32L48 50L15 32Z"));
      cx.fillStyle = "#fff5d9"; cx.fill(new Path2D("M15 40L44 56V83L15 67Z"));
      cx.fillStyle = "#b58348"; cx.fill(new Path2D("M81 40L52 56V83L81 67Z"));
    }} />
  </View>;
}
