const test=require("node:test"), assert=require("node:assert/strict");
const {createStateDirector}=require("../public/audio-suite");
function setup(){
 const calls=[],director=createStateDirector(k=>calls.push(k));
 const base={id:"r",round:0,phase:"lobby",players:[{id:"a",alive:true}],chat:[]};
 return {calls,director,base};
}
test("game opening, role reveal and room entry sound once, not repeated with state updates",()=>{
 const {calls,director,base}=setup();
 director.update(base);director.update(base);assert.deepEqual(calls,["join"]);
 const night={...base,round:1,phase:"night",myRole:"doctor",nightIntro:true,nightVisible:false,nightStep:"hidden"};
 director.update(night);director.update(night);assert.deepEqual(calls,["join","card","opening"]);
 director.update({...night,nightIntro:false,nightStep:"hidden"});assert.equal(calls.length,3);
});
test("only visible night stages make role-specific sounds, vote and result once",()=>{
 const {calls,director,base}=setup();
 const night={...base,round:2,phase:"night",nightVisible:false,nightStep:"hidden",myRole:"doctor"};
 director.update(night);calls.length=0;
 director.update({...night,nightStep:"kill",nightVisible:false});assert.deepEqual(calls,[]);
 const protect={...night,nightVisible:true,nightStep:"protect",myNightAction:"protect"};
 director.update(protect);director.update(protect);assert.deepEqual(calls,["protect"]);
 director.update({...protect,myAction:{type:"protect",targetId:"a"}});assert.deepEqual(calls,["protect","protect"]);
 const day={...protect,phase:"day",nightVisible:false,nightStep:null,ballotStage:1};
 director.update(day);director.update({...day,myVoteTarget:"b"});director.update({...day,myVoteTarget:"b"});
 assert.equal(calls.filter(x=>x==="vote").length,2);
 const end={...day,phase:"ended",winner:"mafia"};director.update(end);director.update(end);assert.equal(calls.filter(x=>x==="defeat").length,1);
});
test("countdown skips concealed or bot speech, plays once per second",()=>{
 const {calls,director,base}=setup();
 const r={...base,round:1,phase:"night",nightVisible:false,phaseEndsAt:20000};
 director.tick(r,5);assert.deepEqual(calls,[]);
 const visible={...r,nightVisible:true};director.tick(visible,5);director.tick(visible,5);director.tick(visible,4);
 assert.deepEqual(calls,["tick","tick"]);
});
