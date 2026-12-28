"use strict";
const crypto=require("node:crypto");
const TTL=2*60*1000;
function createInvites(now=Date.now){
 const tokens=new Map(),recent=new Map();
 function compact(){
  const time=now();
  for(const [key,value] of tokens)if(value.expiresAt<=time)tokens.delete(key);
  for(const [key,value] of recent)if(value<=time)recent.delete(key);
 }
 return {
  issue({roomId,senderId,recipientId}){
   compact();
   const pair=senderId+":"+recipientId;
   if(recent.has(pair)||tokens.size>=3000)return null;
   const token=crypto.randomBytes(24).toString("hex"),expiresAt=now()+TTL;
   tokens.set(token,{roomId,senderId,recipientId,expiresAt});
   recent.set(pair,now()+30000);
   return {token,expiresAt};
  },
  inspect(token,{recipientId,roomId}){
   compact();
   if(typeof token!=="string"||!/^[a-f0-9]{48}$/.test(token))return null;
   const v=tokens.get(token);
   return v&&v.recipientId===recipientId&&v.roomId===roomId?v:null;
  },
  consume(token){tokens.delete(token);},
  revokePair(a,b){for(const [key,v] of tokens)if(v.senderId===a&&v.recipientId===b||v.senderId===b&&v.recipientId===a)tokens.delete(key);}
 };
}
module.exports={createInvites,TTL};
