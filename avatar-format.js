"use strict";
// Legacy JPEG remains readable. New clients compress to WebP on a 128x128 canvas.
// Reject unsupported data URLs and malformed container headers before storing.
const MAX_DIM=512;
function dimensionsOk(w,h){return Number.isInteger(w)&&Number.isInteger(h)&&w>=1&&h>=1&&w<=MAX_DIM&&h<=MAX_DIM;}
function jpegDimensions(bytes){
  let i=2;
  while(i+3<bytes.length){
    if(bytes[i++]!==255)return false;
    while(bytes[i]===255)i++;
    const marker=bytes[i++];
    if(marker===0xd9||marker===0xda)return false;
    if(marker===0x01||marker>=0xd0&&marker<=0xd7)continue;
    if(i+2>bytes.length)return false;
    const len=bytes.readUInt16BE(i);
    if(len<2||i+len>bytes.length)return false;
    if([0xc0,0xc1,0xc2,0xc3,0xc5,0xc6,0xc7,0xc9,0xca,0xcb,0xcd,0xce,0xcf].includes(marker))
      return len>=8&&dimensionsOk(bytes.readUInt16BE(i+5),bytes.readUInt16BE(i+3));
    i+=len;
  }
  return false;
}
function webpDimensions(bytes){
  let offset=12,canvas=null,image=null;
  while(offset+8<=bytes.length){
    const kind=bytes.toString("ascii",offset,offset+4),len=bytes.readUInt32LE(offset+4),p=offset+8;
    if(p+len+(len%2)>bytes.length)return false;
    if(kind==="ANIM"||kind==="ANMF")return false;
    if(kind==="VP8X"){
      if(offset!==12||canvas||len!==10||(bytes[p]&2)!==0)return false;
      canvas=[1+bytes.readUIntLE(p+4,3),1+bytes.readUIntLE(p+7,3)];
      if(!dimensionsOk(...canvas))return false;
    }else if(kind==="VP8L"){
      if(image||len<5||bytes[p]!==0x2f)return false;
      const packed=bytes.readUInt32LE(p+1);
      image=[(packed&0x3fff)+1,((packed>>>14)&0x3fff)+1];
    }else if(kind==="VP8 "){
      if(image||len<10||(bytes[p]&1)!==0||bytes[p+3]!==0x9d||bytes[p+4]!==1||bytes[p+5]!==0x2a)return false;
      image=[bytes.readUInt16LE(p+6)&0x3fff,bytes.readUInt16LE(p+8)&0x3fff];
    }
    offset=p+len+(len%2);
  }
  return offset===bytes.length&&!!image&&dimensionsOk(...image)&&(!canvas||canvas[0]===image[0]&&canvas[1]===image[1]);
}
function decode(value){
  if(typeof value!=="string"||value.length>65000)return null;
  const match=/^data:image\/(jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
  if(!match)return null;
  const bytes=Buffer.from(match[2],"base64");
  if(bytes.toString("base64")!==match[2])return null;
  if(match[1]==="jpeg"){
    if(bytes.length<100||bytes[0]!==255||bytes[1]!==216||bytes[2]!==255||bytes.at(-2)!==255||bytes.at(-1)!==217||!jpegDimensions(bytes))return null;
  }else{
    if(bytes.length<26||bytes.toString("ascii",0,4)!=="RIFF"||bytes.readUInt32LE(4)+8!==bytes.length||
      bytes.toString("ascii",8,12)!=="WEBP"||!["VP8 ","VP8L","VP8X"].includes(bytes.toString("ascii",12,16))||!webpDimensions(bytes))return null;
  }
  return {mime:"image/"+match[1],bytes};
}
module.exports={decode};
