"use strict";
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

// Serve a fresh entry point every time, but reuse byte-identical UI assets.
function createStaticAssets(publicDir) {
  const root = path.resolve(publicDir), hashes = new Map();
  function fingerprint(pathname) {
    if (!/^\/[A-Za-z0-9_./-]+\.(css|js)$/.test(pathname) || pathname.includes("..")) return null;
    const file = path.resolve(root, "." + pathname);
    if (!file.startsWith(root + path.sep)) return null;
    if (hashes.has(file)) return hashes.get(file);
    try {
      const hash = crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex").slice(0, 24);
      hashes.set(file, hash);
      return hash;
    } catch { return null; }
  }
  const html=fs.readFileSync(path.join(root, "index.html"), "utf8").replace(/<(?:script|link)\b[^>]*>/gi, tag =>
    tag.replace(/(\s)(src|href)=(["'])(\/[^"'<>]+)\3/i, (whole,space,attr,quote,value)=>{
      if(value.startsWith("//"))return whole;
      const url = new URL(value.replace(/&amp;/g,"&"),"https://local.invalid");
      const hash = fingerprint(url.pathname);
      if(!hash)return whole;
      url.searchParams.set("h",hash);
      return space+attr+"="+quote+(url.pathname+url.search+url.hash).replace(/&/g,"&amp;")+quote;
    })
  );
  return {
    entry(_req,res) { res.set("Cache-Control","no-store"); res.type("html").send(html); },
    headers(res,file) {
      if (/\.html?$/i.test(file)) res.setHeader("Cache-Control","no-store");
      else if (/\.(?:css|js)$/i.test(file)) {
        const hash = hashes.get(path.resolve(file));
        res.setHeader("Cache-Control",hash && res.req.query.h===hash
          ? "public, max-age=31536000, immutable" : "public, max-age=0, must-revalidate");
      } else if (/\.(?:webp|png|jpe?g|gif|svg|mp3|ogg|wav|woff2?)$/i.test(file)) {
        res.setHeader("Cache-Control","public, max-age=300, must-revalidate");
      }
    }
  };
}
module.exports={createStaticAssets};
