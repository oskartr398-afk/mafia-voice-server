"use strict";
const KINDS=Object.freeze(["friends","support","announcements","daily","season","message","invite"]);
function preferences(raw){return Object.fromEntries(KINDS.map(k=>[k,raw?.[k]!==false]));}
function valid(raw){return raw&&typeof raw==="object"&&!Array.isArray(raw)&&Object.keys(raw).every(k=>KINDS.includes(k)&&typeof raw[k]==="boolean");}
module.exports={KINDS,preferences,valid};
