"use strict";
(function(root,factory){
  const api=factory();
  if(typeof module==="object"&&module.exports)module.exports=api;
  else root.AquaAdminExport=api;
})(typeof globalThis!=="undefined"?globalThis:this,function(){
  const filename="mafia-aqua-players.csv";
  async function savePlayers({cap,fetcher,doc,urls,delay}){
    const native=cap?.isNativePlatform?.()===true;
    const plugin=cap?.Plugins?.AquaExport;
    if(native&&(!cap.isPluginAvailable?.("AquaExport")||!plugin?.saveCsv)){
      throw Error("يلزم تحديث تطبيق أندرويد لحفظ الملف على الجوال. يمكنك مؤقتاً فتح اللعبة من Chrome وتصديره بعد تسجيل الدخول.");
    }
    const response=await fetcher("/api/admin/players-export.csv",{cache:"no-store",credentials:"same-origin"});
    if(!response.ok||!/^text\/csv\b/i.test(response.headers.get("content-type")||""))throw Error("تعذّر تصدير البيانات. أعد المحاولة.");
    if(native){
      // Fetch.text() may remove the UTF-8 BOM; restore it for Excel.
      const csv=await response.text();
      const result=await plugin.saveCsv({csv:csv.startsWith("\ufeff")?csv:"\ufeff"+csv});
      if(result?.cancelled)return {kind:"cancelled",message:"تم إلغاء حفظ الملف."};
      if(result?.saved!==true)throw Error("لم يتم حفظ الملف. أعد المحاولة.");
      const name=result.fileName||filename;
      return {kind:"saved",message:result.location==="downloads"?"تم حفظ "+name+" في التنزيلات (Downloads).":"تم حفظ "+name+" في المكان الذي اخترته."};
    }
    const blob=await response.blob(),url=urls.createObjectURL(blob),link=doc.createElement("a");
    try{link.href=url;link.download=filename;doc.body.append(link);link.click();}
    finally{link.remove();delay(()=>urls.revokeObjectURL(url),30000);}
    return {kind:"requested",message:"تم إرسال طلب التنزيل. تحقق من مجلد التنزيلات في متصفحك."};
  }
  return {savePlayers,filename};
});
