import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { platformTarget, prepareIndex, webDistribution } from "./package.mjs";

test("web rebuild removes outdated bundles while updating deployment files", t => {
  const out = mkdtempSync(join(tmpdir(), "nsh-static-"));
  t.after(() => rmSync(out, {recursive:true, force:true}));
  const source = join(out, JSON.parse(readFileSync("native/nsh.json", "utf8")).name);
  const dist = join(out, "dist");
  mkdirSync(source);
  mkdirSync(dist);
  writeFileSync(join(dist, "app.old.js"), "obsolete");
  writeFileSync(join(source, "index.html"), "<head></head>");
  writeFileSync(join(source, "app.new.js"), "new");
  webDistribution(out, dist);
  assert.ok(!existsSync(join(dist, "app.old.js")));
  assert.equal(readFileSync(join(dist, "app.new.js"), "utf8"), "new");
  assert.ok(readFileSync(join(dist, "index.html"), "utf8").includes("/config.js"));
});

test("web entry loads deployment config before NSH and uses the Chinese locale", () => {
  const input = '<html lang="en"><head><script src="/nsh.js"></script></head></html>';
  const html = prepareIndex(input);
  assert.ok(html.includes('lang="zh-CN"'));
  assert.ok(html.includes('src="/config.js"'));
  assert.ok(html.indexOf("/config.js") < html.indexOf("/nsh.js"));
  assert.equal(prepareIndex(html), html);
});

test("desktop packaging uses the host OS", () => {
  assert.deepEqual(["darwin","win32","linux"].map(platformTarget), ["macos","windows","linux"]);
  assert.throws(() => platformTarget("unknown"));
});

test("native, npm and the npm lockfile agree on the application version", () => {
  const json = path => JSON.parse(readFileSync(path, "utf8"));
  const { version } = json("package.json");
  const lock = json("package-lock.json");
  assert.equal(json("native/nsh.json").version, version);
  assert.equal(lock.version, version);
  assert.equal(lock.packages[""].version, version);
});

test("Android preserves the application id, upgrades 0.1.3 and permits devices without a camera", () => {
  const manifest = JSON.parse(readFileSync("native/nsh.json", "utf8"));
  assert.equal(manifest.id, "com.labinventory.client");
  assert.ok(manifest.build > 1003);
  for (const name of ["android.hardware.camera", "android.hardware.camera.autofocus"]) {
    assert.equal(manifest.android.features.find(f => f.name === name)?.required, false);
  }
});
