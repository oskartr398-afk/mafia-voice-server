"use strict";
const fs=require("node:fs"),path=require("node:path");
const root=path.resolve(__dirname,"..");
const config=JSON.parse(fs.readFileSync(path.join(root,"admob-config.json"),"utf8"));
if(!/^ca-app-pub-\d{16}~\d{10}$/.test(config.appId)||!["rewardedId","interstitialId"].every(k=>/^ca-app-pub-\d{16}\/\d{10}$/.test(config[k])))throw Error("Invalid AdMob config");
const javaDir=path.join(root,"android/app/src/main/java/com/mafiaaqua/game");
const mainFile=path.join(javaDir,"MainActivity.java");
let main=fs.readFileSync(mainFile,"utf8");
if(!main.includes("registerPlugin(AquaAdsPlugin.class);")){
 if(!main.includes("registerPlugin(AquaRefereePlugin.class);"))throw Error("Android startup plugin registration missing");
 main=main.replace("registerPlugin(AquaRefereePlugin.class);","registerPlugin(AquaRefereePlugin.class);\n        registerPlugin(AquaAdsPlugin.class);");
 fs.writeFileSync(mainFile,main);
}
const plugin=fs.readFileSync(path.join(__dirname,"android/AquaAdsPlugin.java"),"utf8")
 .replace("__AQUA_REWARDED__",config.rewardedId).replace("__AQUA_INTERSTITIAL__",config.interstitialId);
fs.writeFileSync(path.join(javaDir,"AquaAdsPlugin.java"),plugin);
const manifest=path.join(root,"android/app/src/main/AndroidManifest.xml");
let xml=fs.readFileSync(manifest,"utf8");
if(!xml.includes("com.google.android.gms.ads.APPLICATION_ID")){
 if(!/<application\b[^>]*>/.test(xml))throw Error("Missing Android manifest application element");
 xml=xml.replace(/<application\b[^>]*>/,m=>m+'\n        <meta-data android:name="com.google.android.gms.ads.APPLICATION_ID" android:value="'+config.appId+'" />');
 fs.writeFileSync(manifest,xml);
}
const gradle=path.join(root,"android/app/build.gradle");
let build=fs.readFileSync(gradle,"utf8");
if(!build.includes("com.google.android.gms:play-services-ads:"))build+="\n// Aqua AdMob + consent SDK\ndependencies {\n    implementation 'com.google.android.gms:play-services-ads:25.4.0'\n    implementation 'com.google.android.ump:user-messaging-platform:4.0.0'\n}\n";
fs.writeFileSync(gradle,build);
console.log("Installed Aqua Ads native bridge (debug builds use only Google test units)");
