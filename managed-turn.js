"use strict";
// Cloudflare's API token stays on the server. ICE credentials are short-lived,
// unique to an authenticated account, cached and never written to disk or logs.
const TTL=86400, REFRESH_BEFORE=3600000, RETRY=30000, MAX_ENTRIES=5000, MAX_PENDING=24;
function createManagedTurn({env=process.env,fetchFn=globalThis.fetch,now=Date.now,onReady=()=>{}}={}){
  const keyId=String(env.TURN_KEY_ID||"").trim(),secret=String(env.TURN_KEY_API_TOKEN||"").trim();
  const configured=Boolean(keyId&&secret);
  const cache=new Map(),pending=new Map(),retry=new Map();
  let lastSuccess=0,lastFailure=0,lastStatus="inactive";
  if(configured)lastStatus="pending";
  const valid=id=>typeof id==="string"&&id.length>0&&id.length<=128;
  function clean(t){
    for(const [id,v] of cache)if(v.expiresAt<=t)cache.delete(id);
    for(const [id,until] of retry)if(until<=t)retry.delete(id);
    while(cache.size>=MAX_ENTRIES)cache.delete(cache.keys().next().value);
    while(retry.size>=MAX_ENTRIES)retry.delete(retry.keys().next().value);
  }
  function read(id){const item=cache.get(id);return item&&item.expiresAt>now()?item.servers:[];}
  function prepare(id){
    if(!configured||!valid(id))return Promise.resolve([]);
    const t=now(),item=cache.get(id);
    if(item&&item.expiresAt-t>REFRESH_BEFORE)return Promise.resolve(item.servers);
    if(pending.has(id))return pending.get(id);
    if((retry.get(id)||0)>t||pending.size>=MAX_PENDING)return Promise.resolve(read(id));
    clean(t);
    const task=Promise.resolve().then(async()=>{
      const response=await fetchFn("https://rtc.live.cloudflare.com/v1/turn/keys/"+encodeURIComponent(keyId)+"/credentials/generate-ice-servers",{
        method:"POST",headers:{Authorization:"Bearer "+secret,"Content-Type":"application/json"},
        body:JSON.stringify({ttl:TTL}),signal:AbortSignal.timeout(2500),redirect:"error"
      });
      if(!response.ok)throw new Error("TURN request failed");
      const body=await response.json();
      const servers=(Array.isArray(body?.iceServers)?body.iceServers:[]).flatMap(server=>{
        if(!server||typeof server!=="object")return [];
        const urls=(Array.isArray(server.urls)?server.urls:[server.urls]).filter(u=>typeof u==="string"&&/^turns?:turn\.cloudflare\.com:(?:80|443|3478|5349)(?:\?transport=(?:udp|tcp))?$/.test(u));
        if(!urls.length||typeof server.username!=="string"||!server.username||typeof server.credential!=="string"||!server.credential)return [];
        return [{urls,username:server.username,credential:server.credential}];
      });
      if(!servers.length)throw new Error("No valid TURN entries");
      clean(now());cache.set(id,{servers,expiresAt:t+TTL*1000});retry.delete(id);
      lastSuccess=now();lastStatus="ready";
      // The caller sends the latest snapshot only to this account. No credentials
      // are returned in health endpoints, announcements, or logs.
      try{onReady(id);}catch{}
      return servers;
    }).catch(()=>{
      clean(now());retry.set(id,now()+RETRY);lastFailure=now();lastStatus="degraded";return read(id);
    }).finally(()=>pending.delete(id));
    pending.set(id,task);return task;
  }
  function get(id){if(configured&&valid(id))void prepare(id);return read(id);}
  function status(){return {configured,state:lastStatus,ready:configured&&lastSuccess>0&&lastSuccess+TTL*1000>now()&&lastSuccess>=lastFailure};}
  return {configured,prepare,get,status};
}
module.exports={createManagedTurn};
