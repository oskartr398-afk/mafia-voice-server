"use strict";
const {test}=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const express=require("express"),{createStaticAssets}=require("../static-assets");
test("fresh entry, immutable byte-versioned assets, conditional unversioned requests",async()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),"aq-cache-"));
  fs.writeFileSync(path.join(dir,"index.html"),'<link rel="stylesheet" href="/style.css?v=1"><script src="/app.js"></script><script src="//external.test/a.js"></script>');
  fs.writeFileSync(path.join(dir,"style.css"),"body{}");
  fs.writeFileSync(path.join(dir,"app.js"),"const old=1;");
  const app=express(),assets=createStaticAssets(dir);
  app.get(["/","/index.html"],assets.entry);app.use(express.static(dir,{setHeaders:assets.headers}));
  const server=app.listen(0,"127.0.0.1");await new Promise(r=>server.once("listening",r));
  const base="http://127.0.0.1:"+server.address().port;
  try{
    const response=await fetch(base),html=await response.text();
    assert.equal(response.headers.get("cache-control"),"no-store");
    assert.match(html,/style\.css\?v=1&amp;h=[0-9a-f]{24}/);
    assert.match(html,/src="\/\/external\.test\/a\.js"/);
    const url=html.match(/\/app\.js\?h=[a-f0-9]+/)[0];
    const immutable=await fetch(base+url);
    assert.equal(immutable.headers.get("cache-control"),"public, max-age=31536000, immutable");
    assert.equal(await immutable.text(),"const old=1;");
    const unversioned=await fetch(base+"/app.js?h=bogus");
    assert.match(unversioned.headers.get("cache-control"),/must-revalidate/);
    const etag=unversioned.headers.get("etag");assert.ok(etag);
    const status=await new Promise((resolve,reject)=>require("node:http").get(base+"/app.js?h=bogus",{headers:{"if-none-match":etag}},res=>{res.resume();resolve(res.statusCode);}).on("error",reject));
    assert.equal(status,304);
    fs.writeFileSync(path.join(dir,"app.js"),"const updated=2;");
    let nextHtml;createStaticAssets(dir).entry({}, {set(){return this;},type(){return this;},send(v){nextHtml=v;}});
    assert.notEqual(nextHtml.match(/\/app\.js\?h=[a-f0-9]+/)[0],url);
  }finally{server.close();fs.rmSync(dir,{recursive:true,force:true});}
});
