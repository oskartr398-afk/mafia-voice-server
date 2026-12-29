"use strict";
// Legacy JPEG remains readable. New clients compress to WebP on a 128x128 canvas.
// Reject unsupported data URLs and malformed container headers before storing.
function decode(value){
  if(typeof value!=="string"||value.length>65000)return null;
  const match=/^data:image\/(jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
  if(!match)return null;
  const bytes=Buffer.from(match[2],"base64");
  if(bytes.toString("base64")!==match[2])return null;
  if(match[1]==="jpeg"){
    if(bytes.length<100||bytes[0]!==255||bytes[1]!==216||bytes[2]!==255||bytes.at(-2)!==255||bytes.at(-1)!==217)return null;
  }else{
    if(bytes.length<26||bytes.toString("ascii",0,4)!=="RIFF"||bytes.readUInt32LE(4)+8!==bytes.length||
      bytes.toString("ascii",8,12)!=="WEBP"||!["VP8 ","VP8L","VP8X"].includes(bytes.toString("ascii",12,16)))return null;
  }
  return {mime:"image/"+match[1],bytes};
}
module.exports={decode};
