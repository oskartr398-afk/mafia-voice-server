"use strict";
const {test}=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const art=require("../public/cosmetic-art");
test("every level selects a distinct real shop frame; purchased choice has priority",()=>{
 const urls=art.styles.map(style=>art.frameAsset(style,"AQ-PLAYER"));
 assert.equal(new Set(urls).size,art.styles.length);
 for(const url of urls)assert.match(url,/^\/shop\/[a-z]+-frame\.webp$/);
 assert.equal(art.frameAsset("classic","AQ-PLAYER","emerald-frame"),"/shop/emerald-frame.webp");
 assert.equal(art.frameAsset("legendary","AQ-0B4A5585"),"/cosmetics/frame-founder.webp");
 assert.equal(art.frameAsset("legendary","AQ-0B4A5585","silver-frame"),"/shop/silver-frame.webp");
 assert.equal(art.frameAsset("unknown","AQ-PLAYER","../../other"),"/shop/bronze-frame.webp");
 assert.equal(art.asset("ring","aqua","AQ-PLAYER"),"/cosmetics/ring-aqua.webp");
});
