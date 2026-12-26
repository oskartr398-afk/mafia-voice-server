const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

test("Android launcher installs approved adaptive and legacy artwork", () => {
  const root = path.resolve(__dirname, "..");
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "aqua-icon-"));
  try {
    for (const name of ["scripts", "assets/android", "android/app/src/main"]) fs.mkdirSync(path.join(tmp, name), { recursive: true });
    for (const name of ["scripts/android-icon.cjs", "assets/android/launcher-legacy.webp", "assets/android/launcher-adaptive.webp"]) fs.copyFileSync(path.join(root, name), path.join(tmp, name));
    const manifest = path.join(tmp, "android/app/src/main/AndroidManifest.xml");
    const res = path.join(tmp, "android/app/src/main/res");
    fs.writeFileSync(manifest, '<manifest xmlns:android="http://schemas.android.com/apk/res/android"><uses-permission android:name="android.permission.INTERNET"/><application android:label="Mafia" android:icon="@mipmap/ic_launcher" android:roundIcon="@mipmap/ic_launcher_round"><activity android:name=".MainActivity"/></application></manifest>');
    const launch = () => spawnSync(process.execPath, [path.join(tmp, "scripts/android-icon.cjs")], { encoding: "utf8" });
    const run = launch(); assert.equal(run.status, 0, run.stderr);
    const xml = fs.readFileSync(manifest, "utf8");
    assert.ok(xml.includes('android:icon="@mipmap/aq_launcher"'));
    assert.ok(xml.includes('android:roundIcon="@mipmap/aq_launcher"'));
    assert.ok(xml.includes('android.permission.INTERNET'));
    assert.ok(xml.includes('android:name=".MainActivity"'));
    const adaptive = fs.readFileSync(path.join(res, "mipmap-anydpi-v26/aq_launcher.xml"), "utf8");
    assert.ok(adaptive.includes('@drawable/aq_launcher_art'));
    assert.ok(adaptive.includes('@color/aq_launcher_background'));
    assert.deepEqual(fs.readFileSync(path.join(res, "mipmap-nodpi/aq_launcher.webp")), fs.readFileSync(path.join(root, "assets/android/launcher-legacy.webp")));
    assert.deepEqual(fs.readFileSync(path.join(res, "drawable-nodpi/aq_launcher_art.webp")), fs.readFileSync(path.join(root, "assets/android/launcher-adaptive.webp")));
    assert.equal(launch().status, 0);
    assert.equal(fs.readFileSync(manifest, "utf8"), xml);
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});
