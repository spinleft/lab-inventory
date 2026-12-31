import { brotliCompressSync, gzipSync } from "node:zlib";
import { cpSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export function platformTarget(platform) {
  switch (platform) {
    case "darwin": return "macos";
    case "win32": return "windows";
    case "linux": return "linux";
    default: throw new Error("Unsupported desktop platform " + platform);
  }
}

export function prepareIndex(source) {
  const html = source.replace('<html lang="en">', '<html lang="zh-CN">');
  if (html.includes('src="/config.js"')) return html;
  if (!html.includes("</head>")) throw Error("Unexpected NSH web entry");
  return html.replace(/<script\b|<\/head>/, '<script src="/config.js"></script>\n$&');
}

export function webDistribution(out, dist) {
  const { name } = JSON.parse(readFileSync("native/nsh.json", "utf8"));
  const source = join(out, name);
  const html = prepareIndex(readFileSync(join(source, "index.html"), "utf8"));
  rmSync(dist, { recursive: true, force: true });
  cpSync(source, dist, { recursive: true });
  const index = join(dist, "index.html");
  writeFileSync(index, html);
  writeFileSync(index + ".br", brotliCompressSync(html));
  writeFileSync(index + ".gz", gzipSync(html));
  cpSync("public/config.js", join(dist, "config.js"));
}
