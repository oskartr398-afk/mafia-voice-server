"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const read=name=>fs.readFileSync(path.join(__dirname,"../public",name),"utf8");
test("privacy and external deletion pages are public, bilingual and contactable",()=>{
 const privacy=read("privacy-policy.html"),deletion=read("account-deletion.html"),index=read("index.html");
 for(const page of [privacy,deletion]){
  assert.match(page,/<article id="ar" lang="ar"/);assert.match(page,/<article id="en" lang="en"/);
  assert.match(page,/mailto:qxanas16@gmail\.com/);assert.match(page,/href="\/legal\.css"/);
 }
 assert.match(privacy,/href="\/account-deletion\.html"/);
 assert.match(deletion,/href="\/privacy-policy\.html"/);
 assert.match(index,/href="\/privacy-policy\.html"/);
 assert.match(deletion,/seven-day recovery period/);
});
test("app-ads.txt matches the supplied AdMob publisher identity",()=>{
 const id=require("../admob-config.json").appId.match(/^ca-app-(pub-\d{16})~/)[1];
 assert.equal(read("app-ads.txt").trim(),"google.com, "+id+", DIRECT, f08c47fec0942fa0");
});
