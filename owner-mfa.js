"use strict";
const crypto=require("node:crypto");
const alphabet="ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
function decodeBase32(value){
  if(typeof value!=="string")return null;
  const text=value.trim().replace(/=+$/,"").toUpperCase();
  if(!/^[A-Z2-7]{32,128}$/.test(text))return null;
  let bits=0,buffer=0;const out=[];
  for(const char of text){
    buffer=(buffer<<5)|alphabet.indexOf(char);bits+=5;
    if(bits>=8){bits-=8;out.push((buffer>>bits)&255);buffer&=(1<<bits)-1;}
  }
  if(bits&&buffer!==0)return null;
  return Buffer.from(out);
}
function codeFor(key,counter){
  const time=Buffer.alloc(8);time.writeBigUInt64BE(BigInt(counter));
  const hash=crypto.createHmac("sha1",key).update(time).digest();
  const offset=hash.at(-1)&15;
  return String((hash.readUInt32BE(offset)&0x7fffffff)%1000000).padStart(6,"0");
}
function configuration(value=process.env.OWNER_TOTP_SECRET){
  if(!value)return {enabled:false,tag:null,key:null};
  const key=decodeBase32(value);
  return {enabled:true,key,tag:key?crypto.createHmac("sha256",key).update("aqua-owner-session-v1").digest("hex"):"invalid-configuration"};
}
function verify(config,code,now=Date.now()){
  if(!config.key||typeof code!=="string"||!/^\d{6}$/.test(code))return null;
  const current=Math.floor(now/30000),input=Buffer.from(code);
  for(const counter of [current,current-1,current+1]){
    if(counter>=0&&crypto.timingSafeEqual(input,Buffer.from(codeFor(config.key,counter))))return counter;
  }
  return null;
}
module.exports={configuration,verify,decodeBase32,codeFor};
