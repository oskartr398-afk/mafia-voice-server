"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const create=require("../public/announcement-ui");
const first={id:"1",body:"First"},second={id:"2",body:"Second"};
function setup({failFirst=false}={}){
 let time=0,visible=true,shown=null,attempts=0;const reads=[];
 const tracker=create({show:a=>shown=a,hide:()=>shown=null,isVisible:()=>visible,now:()=>time,acknowledge:async id=>{attempts++;if(failFirst&&attempts===1)throw Error("offline");reads.push(id);return {announcement:id==="1"?second:null};}});
 const step=async ms=>{for(let passed=0;passed<ms;passed+=250){time+=250;await tracker.tick();}};
 return {tracker,step,reads,shown:()=>shown,visible:v=>{visible=v;tracker.pause();},jump:ms=>time+=ms,attempts:()=>attempts};
}
test("25 seconds of actual visible time; background pauses and refresh does not reset",async()=>{
 const h=setup();h.tracker.present(first);await h.tracker.tick();
 await h.step(10000);h.tracker.present({...first});h.visible(false);await h.step(30000);assert.deepEqual(h.reads,[]);assert.equal(h.shown().id,"1");
 h.visible(true);await h.tracker.tick();await h.step(14750);assert.deepEqual(h.reads,[]);
 await h.step(250);assert.deepEqual(h.reads,["1"]);assert.equal(h.shown().id,"2");
 h.tracker.present(first);assert.equal(h.shown().id,"2");
 await h.tracker.tick();await h.step(25000);assert.deepEqual(h.reads,["1","2"]);assert.equal(h.shown(),null);
});
test("never shows a read receipt for an unseen notice and pauses large suspended-clock jumps",async()=>{
 const h=setup();h.visible(false);h.tracker.present(first);await h.step(60000);assert.deepEqual(h.reads,[]);
 h.visible(true);await h.tracker.tick();h.jump(360000);await h.tracker.tick();assert.deepEqual(h.reads,[]);
 h.tracker.reset();assert.equal(h.shown(),null);h.tracker.present(first);assert.equal(h.shown().id,"1");
});
test("failed acknowledgement remains pending and retries without losing the announcement",async()=>{
 const h=setup({failFirst:true});h.tracker.present(first);await h.tracker.tick();await h.step(25000);assert.equal(h.attempts(),1);assert.equal(h.shown().id,"1");assert.deepEqual(h.reads,[]);
 await h.step(3500);assert.equal(h.attempts(),2);assert.deepEqual(h.reads,["1"]);assert.equal(h.shown().id,"2");
});
