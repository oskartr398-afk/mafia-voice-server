"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),crypto=require("node:crypto");
const a=require("../daily-ads"),config=require("../admob-config.json"),ui=require("../public/ads-ui");
test("daily stage amounts and Dubai day reset, no extra stage",()=>{
 const day="2026-12-30",reset="2026-12-31T00:00:00+04:00";
 for(let i=0;i<=3;i++){
  const rows=Array.from({length:i},(_,j)=>({ref:a.ref(day,j+1)}));
  const s=a.statusFrom(day,reset,rows,true);
  assert.deepEqual(s.stages.map(x=>x.coins),[5,20,25]);assert.equal(s.earned,[0,5,25,50][i]);assert.equal(s.next,i===3?null:i+1);assert.equal(s.pending,i!==3);
  assert.equal(a.statusFrom("2026-12-31",null,rows).earned,0);
 }
});
test("Google verification signs the raw query, rejects tampering and duplicates",async()=>{
 const pair=crypto.generateKeyPairSync("ec",{namedCurve:"prime256v1"});
 let count=0;
 const verifier=a.createVerifier({fetchImpl:async(url,opts)=>{assert.equal(url,"https://www.gstatic.com/admob/reward/verifier-keys.json");assert.equal(opts.redirect,"error");count++;return {ok:true,json:async()=>({keys:[{keyId:123,pem:pair.publicKey.export({type:"spki",format:"pem"})}]})};}});
 const now=Date.now(),token="a".repeat(64),tx="b".repeat(32);
 const query=ts=>"ad_network=123&ad_unit="+config.rewardedId.split("/")[1]+"&custom_data="+token+"&reward_amount=1&reward_item=Aqua&timestamp="+ts+"&transaction_id="+tx;
 const sign=q=>"/api/ads/ssv?"+q+"&signature="+crypto.sign("sha256",Buffer.from(q),pair.privateKey).toString("base64url")+"&key_id=123";
 const good=sign(query(now));const d=await verifier(good);
 assert.equal(d.eligible,true);assert.equal(d.timestamp,now);assert.equal(d.token,token);
 assert.equal((await verifier(sign(query(now*1000)))).timestamp,now);assert.equal(count,1);
 await assert.rejects(verifier(good.replace("reward_amount=1","reward_amount=9")),e=>e.status===400);
 await assert.rejects(verifier(sign(query(now)+"&reward_amount=1")),e=>e.status===400);
 assert.equal((await verifier(sign(query(now).replace(config.rewardedId.split("/")[1],"1111111111")))).eligible,false);
 assert.equal((await verifier(sign(query(now).replace(token,"console-test")))).eligible,false);
});
test("wallet ledger uses server amount, prevents replay and double claims",async()=>{
 const now=Date.now(),day="2026-12-30",tokens=["1","2","3","4"].map(x=>x.repeat(64)),attempts=new Map(tokens.map((token,i)=>[a.hash(token),{player_id:"p",token_hash:a.hash(token),stamp:day,step:i===3?3:i+1,created_at:new Date(now-1000),expires_at:new Date(now+60000),tx_id:null}]));
 const ledger=new Map(),txs=new Set();
 const db={query:async(sql,args)=>{
  if(sql.startsWith("SELECT player_id"))return {rows:[attempts.get(args[0])].filter(Boolean)};
  if(sql.startsWith("SELECT id FROM aqua_players"))return {rowCount:1};
  if(sql.startsWith("SELECT *,"))return {rows:[attempts.get(args[0])].filter(Boolean)};
  if(sql.startsWith("UPDATE aqua_ad_attempts")){if(txs.has(args[1]))return {rowCount:0};attempts.get(args[0]).tx_id=args[1];txs.add(args[1]);return {rowCount:1};}
  if(sql.startsWith("INSERT INTO aqua_city_ledger")){if(ledger.has(args[1]))return {rowCount:0};ledger.set(args[1],args[2]);return {rowCount:1};}
  throw Error(sql);
 }};
 const d=(i,transaction)=>({token:tokens[i],eligible:true,timestamp:now,transaction,reward_amount:999});
 assert.equal(await a.grant(db,{...d(0,"x"),eligible:false}),null);
 assert.equal(await a.grant(db,{...d(0,"x"),timestamp:now-900000}),null);
 assert.equal(await a.grant(db,d(0,"x")),"p");
 assert.equal(await a.grant(db,d(0,"y")),null);
 assert.equal(await a.grant(db,d(1,"x")),null);
 assert.equal(await a.grant(db,d(1,"y")),"p");
 assert.equal(await a.grant(db,d(2,"z")),"p");
 assert.equal(await a.grant(db,d(3,"w")),null);
 assert.deepEqual([...ledger.values()],[5,20,25]);assert.equal([...ledger.values()].reduce((s,n)=>s+n,0),50);
});
test("natural break ads every third unique match and local frequency cap",()=>{
 let now=Date.parse("2026-12-30T10:00:00Z"),data={};const ids=Array.from({length:12},()=>crypto.randomUUID());
 const add=(i)=>{const r=ui.recordCompleted(data,ids[i],now);data=r.data;return r;};
 assert.equal(add(0).due,false);assert.equal(add(0).newGame,false);assert.equal(add(1).due,false);
 assert.equal(add(2).due,true);data.last=now;data.shown=1;
 assert.equal(add(3).due,false);assert.equal(add(4).due,false);assert.equal(add(5).due,false);
 now+=ui.COOLDOWN+1;add(6);add(7);assert.equal(add(8).due,true);
 data.shown=3;now+=ui.COOLDOWN+1;add(9);add(10);assert.equal(add(11).due,false);
 const next=ui.recordCompleted(data,crypto.randomUUID(),Date.parse("2026-12-30T20:00:00Z"));
 assert.equal(next.data.day,"2026-12-31");assert.equal(next.data.shown,0);
});

test("ad coins fund personal cosmetics only; gifts use regular balance",()=>{
 assert.deepEqual(a.spendPlan(50,50,25,true),{ok:false,reason:"gift"});
 assert.deepEqual(a.spendPlan(60,50,25,false),{ok:true,adCoins:25,regularCoins:0});
 assert.deepEqual(a.spendPlan(65,10,25,true),{ok:true,adCoins:0,regularCoins:25});
 assert.deepEqual(a.spendPlan(65,10,25,false),{ok:true,adCoins:10,regularCoins:15});
 assert.deepEqual(a.spendPlan(5,5,25,true),{ok:false,reason:"balance"});
});
test("Android bridge preserves API 23 support, real IDs and debug isolation",()=>{
 const fs=require("node:fs"),path=require("node:path"),os=require("node:os"),cp=require("node:child_process");
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"aqua-ads-"));
 try{
  const java=path.join(root,"android/app/src/main/java/com/mafiaaqua/game");
  fs.mkdirSync(java,{recursive:true});
  fs.mkdirSync(path.join(root,"scripts/android"),{recursive:true});
  for(const file of ["admob-config.json","scripts/android-ads.cjs","scripts/android/AquaAdsPlugin.java"])fs.copyFileSync(path.join(__dirname,"..",file),path.join(root,file));
  fs.writeFileSync(path.join(java,"MainActivity.java"),"registerPlugin(AquaRefereePlugin.class);");
  fs.writeFileSync(path.join(root,"android/app/src/main/AndroidManifest.xml"),'<manifest><application android:label="Aqua"></application></manifest>');
  fs.writeFileSync(path.join(root,"android/app/build.gradle"),"dependencies {}");
  for(let i=0;i<2;i++)cp.execFileSync(process.execPath,[path.join(root,"scripts/android-ads.cjs")]);
  const read=name=>fs.readFileSync(path.join(root,name),"utf8");
  const gradle=read("android/app/build.gradle"),manifest=read("android/app/src/main/AndroidManifest.xml"),source=read("android/app/src/main/java/com/mafiaaqua/game/AquaAdsPlugin.java");
  assert.equal((gradle.match(/play-services-ads:/g)||[]).length,1);
  assert.match(gradle,/play-services-ads:25\.4\.0/);
  assert.equal((manifest.match(/APPLICATION_ID/g)||[]).length,1);
  assert.ok(manifest.includes(config.appId)&&source.includes(config.rewardedId)&&source.includes(config.interstitialId));
  assert.match(source,/test\?TEST_REWARDED:REWARDED/);
  assert.match(source,/test\?TEST_INTERSTITIAL:INTERSTITIAL/);
  assert.match(source,/if\(!test\)reward\.setServerSideVerificationOptions/);
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});
