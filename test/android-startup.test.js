const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const vm = require("node:vm");

test("Android sync installs native loading screen without changing remote origin", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "aqua-startup-"));
  try {
    const root = path.resolve(__dirname, "..");
    const script = path.join(tmp, "scripts/android-startup.cjs");
    const target = path.join(tmp, "android/app/src/main/java/com/mafiaaqua/game/MainActivity.java");
    fs.mkdirSync(path.dirname(script), { recursive: true });
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.copyFileSync(path.join(root, "scripts/android-startup.cjs"), script);
    fs.copyFileSync(path.join(root, "capacitor.config.json"), path.join(tmp, "capacitor.config.json"));
    const picture = "public/cinema/intro-v9.webp";
    fs.mkdirSync(path.dirname(path.join(tmp, picture)), { recursive: true });
    fs.copyFileSync(path.join(root, picture), path.join(tmp, picture));
    fs.writeFileSync(target, "original");
    const manifest=path.join(tmp,"android/app/src/main/AndroidManifest.xml");fs.writeFileSync(manifest,`<manifest xmlns:android="http://schemas.android.com/apk/res/android"><application /></manifest>`);
    const run = platform => spawnSync(process.execPath, [script], {
      env: { ...process.env, CAPACITOR_PLATFORM_NAME: platform }, encoding: "utf8"
    });
    assert.equal(run("ios").status, 0);
    assert.equal(fs.readFileSync(target, "utf8"), "original");
    const result = run("android");
    assert.equal(result.status, 0, result.stderr);
    const java = fs.readFileSync(target, "utf8");
    const origin = new URL(require(path.join(root, "capacitor.config.json")).server.url).origin;
    assert.ok(java.includes('SERVER = "' + origin + '"'));
    assert.ok(java.includes("extends BridgeActivity"));
    assert.match(java,/import androidx\.activity\.OnBackPressedCallback;/);
    assert.match(java,/getOnBackPressedDispatcher\(\)\.addCallback\(this, new OnBackPressedCallback\(true\)/);
    assert.match(java,/if \(ready && !stopped && web != null\)/);
    assert.match(java,/typeof window\.aqHandleBack === 'function'\) window\.aqHandleBack\(\)/);
    assert.doesNotMatch(java,/super\.onBackPressed\(|web\.goBack\(|\bfinish\(\)/);
    assert.match(fs.readFileSync(manifest,"utf8"),/android:enableOnBackInvokedCallback="true"/);
    assert.ok(java.includes("registerPlugin(AquaRefereePlugin.class);\n        super.onCreate(savedInstanceState);"));
    assert.match(java,/registerPlugin\(AquaExportPlugin.class\)/);
    const exporter=fs.readFileSync(path.join(path.dirname(target),"AquaExportPlugin.java"),"utf8");
    assert.match(exporter,/@CapacitorPlugin\(name = "AquaExport"\)/);
    assert.match(exporter,/MediaStore.Downloads.EXTERNAL_CONTENT_URI/);
    assert.match(exporter,/Environment.DIRECTORY_DOWNLOADS/);
    assert.match(exporter,/IS_PENDING, 1/);
    assert.match(exporter,/IS_PENDING, 0/);
    assert.match(exporter,/resolver.delete\(uri, null, null\)/);
    assert.match(exporter,/Intent.ACTION_CREATE_DOCUMENT/);
    assert.match(exporter,/stream.write\(csv.getBytes\(StandardCharsets.UTF_8\)\)/);
    assert.doesNotMatch(exporter,/password_hash|READ_EXTERNAL_STORAGE|WRITE_EXTERNAL_STORAGE/);
    const referee=fs.readFileSync(path.join(path.dirname(target),"AquaRefereePlugin.java"),"utf8");
    assert.match(referee,/@CapacitorPlugin\(name = "AquaReferee"\)/);
    assert.match(referee,/new Locale\("ar"\)/);
    assert.match(fs.readFileSync(manifest,"utf8"),/android.intent.action.TTS_SERVICE/);
    assert.ok(java.includes("web.loadUrl(SERVER"));
    assert.ok(java.includes("serverHealthy()"));
    assert.ok(java.includes("R.drawable.mafia_intro_cinematic"));
    assert.ok(java.includes("ValueAnimator.REVERSE"));
    assert.ok(java.includes("loading.animate().alpha(0f)"), "ready game fades into the matching entrance");
    assert.ok(java.includes("stopCinematicGlow()"));
    assert.deepEqual(fs.readFileSync(path.join(tmp, "android/app/src/main/res/drawable-nodpi/mafia_intro_cinematic.webp")), fs.readFileSync(path.join(root, picture)));
    const match = java.match(/READY_JS = ("[^"]+")\s*\+\s*JSONObject\.quote\(SERVER\)\s*\+\s*("[^"]+");/);
    assert.ok(match, "readiness expression is present");
    const js = JSON.parse(match[1]) + JSON.stringify(origin) + JSON.parse(match[2]);
    const evaluate = (pageOrigin, state, ids, ready=true, styles=["/style.css","/cinematic-ui.css"]) => vm.runInNewContext(js, {
      location: { origin: pageOrigin }, URL,
      window: ready?{aqEnterFromCinema(){}}:{},
      document: { readyState: state, styleSheets:styles.map(p=>({href:pageOrigin+p})),getElementById: id => ids.includes(id) ? {} : null }
    });
    const ids = ["welcomeView", "appDashboard", "roomView"];
    assert.equal(evaluate(origin, "complete", []), false, "Render loading/error page stays hidden");
    assert.equal(evaluate(origin, "loading", ids), false, "partially loaded game stays hidden");
    assert.equal(evaluate("https://example.org", "complete", ids), false, "foreign page stays hidden");
    assert.equal(evaluate(origin, "complete", ids,false), false, "game cannot start before its entry handler exists");
    assert.equal(evaluate(origin, "complete", ids,true,["/style.css"]), false, "game cannot start before cinematic CSS");
    assert.equal(evaluate(origin, "complete", ids), true, "game can be shown");
    assert.equal(run("android").status, 0, "repeat sync succeeds");
    assert.equal(fs.readFileSync(target, "utf8"), java, "repeat sync is idempotent");
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});
