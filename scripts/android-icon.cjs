// Installs the approved launcher icon into the generated Android project.
const fs = require("node:fs");
const path = require("node:path");
const root = path.resolve(__dirname, "..");
const main = path.join(root, "android/app/src/main");
const manifestPath = path.join(main, "AndroidManifest.xml");
const res = path.join(main, "res");
const legacy = path.join(root, "assets/android/launcher-legacy.webp");
const adaptive = path.join(root, "assets/android/launcher-adaptive.webp");
for (const file of [manifestPath, legacy, adaptive]) {
  if (!fs.existsSync(file)) throw new Error("Missing launcher input: " + file);
}
function writeResource(relative, content) {
  const target = path.join(res, relative);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, content);
}
const manifest = fs.readFileSync(manifestPath, "utf8");
const application = manifest.match(/<application\b[^>]*>/);
if (!application) throw new Error("Android application tag not found");
let updated = application[0];
for (const attribute of ["icon", "roundIcon"]) {
  const value = 'android:' + attribute + '="@mipmap/aq_launcher"';
  const pattern = new RegExp('android:' + attribute + '\\s*=\\s*"[^"]*"');
  updated = pattern.test(updated) ? updated.replace(pattern, value) : updated.replace(/>$/, " " + value + ">");
}
// Older launchers use the full square image; Android 8+ uses a safely padded adaptive layer.
writeResource("mipmap-nodpi/aq_launcher.webp", fs.readFileSync(legacy));
writeResource("drawable-nodpi/aq_launcher_art.webp", fs.readFileSync(adaptive));
writeResource("values/aq_launcher_colors.xml", '<?xml version="1.0" encoding="utf-8"?>\n<resources><color name="aq_launcher_background">#05090D</color></resources>\n');
writeResource("mipmap-anydpi-v26/aq_launcher.xml", '<?xml version="1.0" encoding="utf-8"?>\n<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">\n  <background android:drawable="@color/aq_launcher_background"/>\n  <foreground android:drawable="@drawable/aq_launcher_art"/>\n</adaptive-icon>\n');
fs.writeFileSync(manifestPath, manifest.replace(application[0], updated), "utf8");
console.log("Installed Mafia Aqua cinematic adaptive launcher icon");
