import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { basename, resolve } from "node:path";
import { platformTarget, webDistribution } from "./package.mjs";

const args = process.argv.slice(2);
const target = args.indexOf("--target") + 1;
if (target && args[target] === "desktop") args[target] = platformTarget(process.platform);
const local = resolve(".nsh/sdk/bin", process.platform === "win32" ? "nsh.exe" : "nsh");
const cli = existsSync(local) ? local : "nsh";
if (cli === local) process.env.NSH_HOME = resolve(".nsh/sdk");
const packaging = args[0] === "package";
const web = packaging && args[target] === "web";
const buildApi = process.env.VITE_DEFAULT_API_BASE_URL?.trim();
let cwd = "native";
let stage;
try {
  if (packaging) {
    mkdirSync(".nsh", { recursive: true });
    const output = resolve(".nsh", args[target]);
    if (!args.includes("--out")) args.push("--out", output);
    if (buildApi) {
      stage = mkdtempSync(resolve(".nsh", "package-"));
      cpSync(cwd, stage, { recursive: true, filter: path => basename(path) !== ".nsh" });
      writeFileSync(resolve(stage, "defaults.ts"), "export const defaultApi = " + JSON.stringify(buildApi) + ";\n");
      cwd = stage;
    }
  }
  const result = spawnSync(cli, args, { cwd, stdio: "inherit" });
  if (result.error?.code === "ENOENT") throw Error("请先安装 Native Shell 0.12.0，详见 frontend/README.md。");
  if (result.error) throw result.error;
  if (result.status !== 0) process.exitCode = result.status ?? 1;
  else if (web) webDistribution(resolve(".nsh/web"), resolve("dist"));
} finally {
  if (stage) rmSync(stage, { recursive: true, force: true });
}
