"use strict";
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const IDLE_MS = 24 * 60 * 60 * 1000;
const TOUCH_MS = 5 * 60 * 1000;

function originAllowed(req, {required=false, production=Boolean(process.env.RENDER), configured=process.env.APP_ORIGIN}={}) {
  const origin=req.headers.origin;
  const site=req.headers["sec-fetch-site"];
  if(site==="cross-site")return false;
  if(!origin)return !required;
  try {
    const actual=new URL(origin);
    if(actual.origin!==origin||!["http:","https:"].includes(actual.protocol))return false;
    const expected=configured || (production?"https://mafia-voice-server.onrender.com":null);
    if(expected)return actual.origin===new URL(expected).origin;
    return actual.host===req.headers.host && (!req.secure||actual.protocol==="https:");
  }catch{return false;}
}

// Hash only trusted, checked-in inline scripts. Preserve the current UI and
// allow its inline styling, but never allow arbitrary inline JavaScript.
function headers(publicDir) {
  const hashes=new Set();
  for(const name of fs.readdirSync(publicDir)){
    if(!name.endsWith(".html"))continue;
    const html=fs.readFileSync(path.join(publicDir,name),"utf8");
    for(const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)){
      if(!/\bsrc\s*=/i.test(m[1]))hashes.add("'sha256-"+crypto.createHash("sha256").update(m[2].replace(/\r\n?/g,"\n")).digest("base64")+"'");
    }
  }
  const wsOrigin=process.env.APP_ORIGIN?new URL(process.env.APP_ORIGIN).origin.replace(/^http/,"ws"):"wss://mafia-voice-server.onrender.com";
  const policy=["default-src 'self'","script-src 'self' "+[...hashes].join(" "), "script-src-attr 'none'",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com","img-src 'self' data: blob:","media-src 'self' data: blob:",
    "font-src 'self' data: https://fonts.gstatic.com","connect-src 'self' "+wsOrigin,"object-src 'none'","base-uri 'self'",
    "frame-ancestors 'none'","form-action 'self'","frame-src 'none'"].join("; ");
  return (req,res,next)=>{
    res.set({"Content-Security-Policy":policy,"X-Content-Type-Options":"nosniff","X-Frame-Options":"DENY","Referrer-Policy":"same-origin","Permissions-Policy":"camera=(self), microphone=(self), geolocation=(), payment=()"});
    if(req.secure||process.env.RENDER)res.set("Strict-Transport-Security","max-age=31536000");
    next();
  };
}

function limiter({maxKeys=10000,now=Date.now}={}){
  const entries=new Map();
  let sweepAt=0;
  return (key,limit,windowMs)=>{
    const t=now();
    if(t>=sweepAt){for(const [k,v] of entries)if(v.until<=t)entries.delete(k);sweepAt=t+10000;}
    let row=entries.get(key);
    if(!row||row.until<=t){
      if(!row&&entries.size>=maxKeys)return false;
      entries.set(key,row={count:0,until:t+windowMs});
    }
    return ++row.count<=limit;
  };
}
function socketIp(req,socket){
  if(process.env.RENDER){
    const forwarded=req.headers["x-forwarded-for"];
    if(typeof forwarded==="string")return forwarded.split(",").at(-1).trim().slice(0,128)||socket.remoteAddress;
  }
  return socket.remoteAddress||"unknown";
}
function createUpgradeGuard({maxTotal=2400,maxIp=240,maxAccount=4,maxPending=100,maxAttempts=360,now=Date.now}={}){
  const rate=limiter({now}),ips=new Map(),accounts=new Map();
  let total=0,pending=0;
  const inc=(m,k)=>m.set(k,(m.get(k)||0)+1);
  const dec=(m,k)=>{const n=(m.get(k)||1)-1;if(n)m.set(k,n);else m.delete(k);};
  return (ip)=>{
    if(total>=maxTotal||pending>=maxPending||(ips.get(ip)||0)>=maxIp||!rate(ip,maxAttempts,60000))return null;
    total++;pending++;inc(ips,ip);
    let account=null,authPending=true,released=false;
    return {
      authenticate(id){
        if(released||!authPending)return false;
        authPending=false;pending--;
        if((accounts.get(id)||0)>=maxAccount)return false;
        account=id;inc(accounts,id);return true;
      },
      release(){
        if(released)return;
        released=true;total--;dec(ips,ip);
        if(authPending)pending--;
        if(account)dec(accounts,account);
      }
    };
  };
}

function cleanSignal(signal,{game=false}={}){
  if(!signal||typeof signal!=="object"||Array.isArray(signal))return null;
  const attempt=signal.attempt;
  if(attempt!==undefined&&(typeof attempt!=="string"||attempt.length>100))return null;
  // The game also supports a small renegotiation request.
  let clean;
  if(game&&signal.repair===true)clean={repair:true};
  else if(signal.description&&typeof signal.description==="object"){
    const {type,sdp}=signal.description;
    if(!["offer","answer"].includes(type)||typeof sdp!=="string"||sdp.length>12000)return null;
    clean={description:{type,sdp}};
  }else if(signal.candidate&&typeof signal.candidate==="object"){
    const {candidate,sdpMid,sdpMLineIndex,usernameFragment}=signal.candidate;
    if(typeof candidate!=="string"||candidate.length>2048||sdpMid!=null&&(typeof sdpMid!=="string"||sdpMid.length>128)||sdpMLineIndex!=null&&(!Number.isInteger(sdpMLineIndex)||sdpMLineIndex<0||sdpMLineIndex>64)||usernameFragment!=null&&(typeof usernameFragment!=="string"||usernameFragment.length>128))return null;
    clean={candidate:{candidate,sdpMid,sdpMLineIndex,usernameFragment}};
  }else return null;
  if(game&&attempt!==undefined)clean.attempt=attempt;
  return clean;
}

module.exports={IDLE_MS,TOUCH_MS,originAllowed,headers,limiter,socketIp,createUpgradeGuard,cleanSignal};
