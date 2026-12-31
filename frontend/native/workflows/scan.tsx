import { Image, View, WebView, cleanup, effect, platform, signal, token, type WebViewRef } from "nsh";
import jsQR from "jsqr";
import { icon } from "../icons";
import type { Context, Page } from "../types";
import { button, card, field, muted, stack, text, title } from "../ui";
import { type Identity, scanRoute } from "./payload";
import { readFrame } from "./raster";

function cameraProblem(code: string) {
  switch (code) {
    case "Insecure": return "请使用 HTTPS 访问以启用摄像头，或手动输入二维码内容。";
    case "NotAllowedError":
    case "SecurityError": return "摄像头权限被拒绝，请在系统或浏览器设置中允许访问后重试。";
    case "NotFoundError":
    case "OverconstrainedError": return "没有找到可用的摄像头。";
    case "NotReadableError": return "摄像头被其他应用占用，请关闭后重试。";
    default: return "无法启用摄像头，请改用手动输入。";
  }
}

// Native NSH provides getUserMedia through WebView. The document is fixed,
// loads nothing from the network and sends no camera data outside the app.
// Wait for an acknowledgement so a slow decoder never queues stale frames.
const camera = `<!doctype html><html><head>
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none';script-src 'unsafe-inline';style-src 'unsafe-inline';media-src blob:">
<style>body{margin:0;background:#152b23} video{width:100vw;height:100vh;object-fit:cover}</style></head>
<body><video autoplay muted playsinline></video><script>
const video=document.querySelector("video"), canvas=document.createElement("canvas");
const send=message=>window.nsh.postMessage(message);
let stream, timer, stopped=false;
function stop(){
  stopped=true;
  clearTimeout(timer);
  if(stream) stream.getTracks().forEach(track=>track.stop());
}
addEventListener("pagehide",stop);
addEventListener("message",e=>{ if(e.data==="stop") stop(); if(e.data==="next") schedule(); });
function schedule(){ if(!stopped) timer=setTimeout(frame,250); }
let detector;
async function frame(){
  if(stopped) return;
  if(detector) {
    try {
      const [hit]=await detector.detect(video);
      if(hit) send("code:"+hit.rawValue); else schedule();
      return;
    } catch { detector=null; }
  }
  const w=video.videoWidth,h=video.videoHeight,side=Math.min(w,h);
  if(!side) { schedule(); return; }
  canvas.width=canvas.height=384;
  canvas.getContext("2d").drawImage(video,(w-side)/2,(h-side)/2,side,side,0,0,384,384);
  send("frame:"+canvas.toDataURL("image/png").split(",")[1]);
}
(async()=>{
  if(!navigator.mediaDevices?.getUserMedia) { send("error:Insecure"); return; }
  try{
    stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:"environment"}});
    if(stopped) { stop(); return; }
    video.srcObject=stream;
    await video.play();
    try { detector=new BarcodeDetector({formats:["qr_code"]}); } catch {}
    schedule();
  } catch (error) { stop(); send("error:"+error.name); }
})();
</script></body></html>`;

type Detect = (value: string) => boolean;
type Failure = (reason: string) => void;

function nativeCamera(detect: Detect, fail: Failure) {
  let ref: WebViewRef | undefined;
  let active = true;
  cleanup(() => {
    active = false;
    ref?.postMessage("stop");
  });
  function read(data: string) {
    if (!active) return;
    if (data.startsWith("error:")) return fail(data.slice(6));
    let value: string | null = null;
    if (data.startsWith("code:")) value = data.slice(5);
    else if (data.startsWith("frame:") && data.length < 2_000_000) {
      try { value = readFrame(Buffer.from(data.slice(6), "base64")); }
      catch { /* Ignore a single invalid frame. */ }
    }
    if (!value || !detect(value)) ref?.postMessage("next");
  }
  return <WebView class="h-64 w-full rounded-md overflow-hidden" ref={view => ref = view}
    html={camera} baseUrl="https://scanner.invalid/" incognito scrollable={false}
    onMessage={e => read(e.data)} onError={e => fail(e.code || "")} />;
}

// NSH web runs app modules in the browser. Keep getUserMedia in that secure
// context, as an opaque inline iframe cannot acquire camera permission.
type Stream = { getTracks(): { stop(): void }[] };
interface Video {
  muted: boolean;
  playsInline: boolean;
  srcObject: Stream;
  videoWidth: number;
  videoHeight: number;
  play(): Promise<void>;
}
interface Browser {
  navigator: { mediaDevices?: { getUserMedia(options: object): Promise<Stream> } };
  document: {
    createElement(tag: "video"): Video;
    createElement(tag: "canvas"): {
      width: number; height: number;
      getContext(kind: "2d", options: object): {
        drawImage(source: Video, ...numbers: number[]): void;
        getImageData(x: number, y: number, w: number, h: number): { data: Uint8ClampedArray };
      };
      toDataURL(type: string, quality: number): string;
    };
  };
}

function browserCamera(detect: Detect, fail: Failure) {
  const frame = signal("");
  effect(() => {
    let closed = false;
    let stream: Stream | undefined;
    let timer: number | undefined;
    function stop() {
      closed = true;
      clearTimeout(timer);
      stream?.getTracks().forEach(t => t.stop());
    }
    async function start() {
      const { navigator, document } = globalThis as unknown as Browser;
      if (!navigator?.mediaDevices?.getUserMedia) return fail("Insecure");
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
      if (closed) return stop();
      const video = document.createElement("video");
      video.muted = video.playsInline = true;
      video.srcObject = stream;
      await video.play();
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 420;
      const cx = canvas.getContext("2d", { willReadFrequently: true });
      function next() {
        if (closed) return;
        const w = video.videoWidth, h = video.videoHeight, side = Math.min(w, h);
        if (side) {
          cx.drawImage(video, (w - side) / 2, (h - side) / 2, side, side, 0, 0, 420, 420);
          frame.set(canvas.toDataURL("image/jpeg", 0.75));
          const hit = jsQR(cx.getImageData(0, 0, 420, 420).data, 420, 420);
          if (hit && detect(hit.data)) return stop();
        }
        timer = setTimeout(next, 180);
      }
      next();
    }
    void start().catch(error => { if (!closed) { stop(); fail(error.name); } });
    return stop;
  });
  return <Image class="w-full h-64 rounded-md" src={frame()} style={{ objectFit: "contain" }} />;
}

export function scan(ctx: Context): Page {
  let node = "";
  let input = "";
  let problem = "";
  let disposed = false;
  let scanning = false;

  function follow(value: string) {
    if (disposed) return false;
    try {
      const { scope, path } = scanRoute(value, node, ctx.trusts);
      if (scope.kind === "local" && !ctx.labs.some(l => l.laboratory_id === scope.laboratoryId)) {
        throw Error("当前账号无权访问该实验室。");
      }
      // Consume the deep link before pushing the detail page. Otherwise Back
      // lands on the original query and immediately opens the same item again.
      if (Object.keys(ctx.params).length) ctx.replaceParams({});
      ctx.go(path, scope);
      return true;
    } catch (error) {
      problem = error instanceof Error ? error.message : "无法识别二维码。";
      if (scanning) ctx.notice(problem, true);
      else ctx.redraw();
      return false;
    }
  }

  function toggle(on: boolean, error = "") {
    if (disposed) return;
    scanning = on;
    problem = error;
    ctx.redraw();
  }

  return {
    async load() {
      node = (await ctx.api.get<Identity>("/instance-identity")).node_id;
      if (Object.keys(ctx.params).length && !disposed) follow(new URLSearchParams(ctx.params).toString());
    },
    dispose() { disposed = true; },
    render() {
      const preview = platform.os === "web" ? browserCamera : nativeCamera;
      return stack(
        card(
          title("扫描资产或库存标签"),
          muted("将标签对准画面中央。系统会自动识别所属实验室并打开详情。"),
          scanning ? preview(follow, reason => toggle(false, cameraProblem(reason))) :
            <View class="items-center justify-center gap-3 h-40 bg-muted rounded-md">
              {icon("scan", token("primary"), 52)}
            </View>,
          scanning ? button("停止扫描", () => toggle(false)) : button("使用摄像头扫码", () => toggle(true), "primary", !node),
          problem ? text(problem) : null,
        ),
        card(
          field("手动输入二维码内容", input, v => input = v, "粘贴链接或使用扫码枪", {onSubmit: () => follow(input)}),
          button("打开", () => follow(input), "default", !node),
        ),
      );
    },
  };
}
