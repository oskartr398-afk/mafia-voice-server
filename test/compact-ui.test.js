"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const read=p=>fs.readFileSync(path.join(__dirname,"..",p),"utf8");
const html=read("public/index.html"),css=read("public/compact-ui.css"),app=read("public/app.js");
test("three existing audio preferences share one compact, fully labelled settings group",()=>{
 const profile=html.slice(html.indexOf('id="profilePage"'),html.indexOf('id="communityPage"'));
 const block=html.match(/<dialog id="profileAudioDialog"[\s\S]*?<\/dialog>/)[0];
 assert.match(app,/profileAudioOpen"\)\.addEventListener\("click"/);
 assert.match(block,/class="aq-audio-settings"/);
 for(const id of ["musicPreference","effectsPreference","refereeVoicePreference"])assert.equal((block.match(new RegExp('id="'+id+'"','g'))||[]).length,1);
 assert.equal((block.match(/<label class="aq-audio-row">/g)||[]).length,3);
 assert.doesNotMatch(profile,/class="elite-audio"/);
 assert.match(css,/\.aq-audio-row\{[^}]*min-height:41px/);
});
test("room code entry has a compact non-growing header and a single code input",()=>{
 const setup=html.slice(html.indexOf('id="homeView"'),html.indexOf('id="roomView"'));
 assert.match(setup,/id="setupModeMark"/);assert.match(setup,/id="setupJoinPanel"/);
 assert.match(setup,/id="roomCode"[^>]*placeholder="A1B2C3"/);assert.match(setup,/id="joinBtn"/);
 assert.match(css,/#homeView>\.aq-setup-hero\{[^}]*flex:0 0 auto!important[^}]*min-height:64px!important/);
 assert.doesNotMatch(css,/url\(/);assert.match(app,/roomCode"\)\.addEventListener\("keydown"/);
});
test("the guide includes every existing role in the proper team with no oversized portrait assets",()=>{
 const guide=html.slice(html.indexOf('id="gameRulesPage"'),html.indexOf('id="homeView"'));
 for(const team of ["rules","mafia","town"])assert.match(guide,new RegExp('data-guide-team="'+team+'"'));
 const mafia=guide.slice(guide.indexOf('data-guide-team="mafia"'),guide.indexOf('data-guide-team="town"'));
 const town=guide.slice(guide.indexOf('data-guide-team="town"'));
 for(const role of ["sniper","mafia","silencer"])assert.match(mafia,new RegExp('data-role="'+role+'"'));
 for(const role of ["citizen","doctor","citizen_sniper","elder"])assert.match(town,new RegExp('data-role="'+role+'"'));
 assert.match(guide,/data-role="win"/);assert.match(guide,/يُقصى هو والضحية معاً/);
 assert.doesNotMatch(guide,/aq-rule-art|background-image|<img\b/);
 assert.equal((guide.match(/class="aq-guide-item"/g)||[]).length,10);
});
