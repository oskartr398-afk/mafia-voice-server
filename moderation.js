// Shared server-side chat moderation. Extend this lexicon as abuse patterns evolve.
const words = {
 ar: "ايري اير زب زبي كس كسم كسك كسختك كسمك شرموطة شرموطه شرموط قحبة قحبه قحب منيوك منيوكة خرا خرائي طيز طيزك نيك نيكة ينيك انيك نيكك عرص معرص عاهر عاهرة ابنالكلب ابنالقحبة ابنالشرموطة تلحس لحس زق زفت حمار غبي حقير تافه كلب",
 en: "fuck fucking fucker fucked motherfucker shit bullshit asshole bitch bastard dick dickhead cunt pussy whore slut prick idiot moron retard faggot nigger",
 tr: "amk aq amına amina amcık amcik sik siktir sikik sikeyim orospu piç pic göt got yarrak yarak salak gerizekalı",
 fr: "putain pute salope connard connasse merde enculé encule conasse filsdepute bordel bâtard batard",
 de: "scheiße scheisse scheiss arsch arschloch hurensohn wichser fick ficken fotze schlampe bastard idiot mist",
 es: "puta puto mierda cabrón cabron pendejo joder gilipollas coño",
 ru: "блядь блять сука хуй пизда ебать мудак нахуй",
 fa: "کیر کیرم کسکش کص مادرجنده جنده گه",
 hi: "madarchod bhenchod chutiya gaandu gandu harami",
 it: "cazzo merda stronzo puttana vaffanculo",
 pt: "caralho porra merda puta foda",
 zh: "傻逼 操你妈 草泥马 他妈的",
 ja: "くそ 死ね",
 ko: "씨발 병신 개새끼"
};
function normalize(s) { return s.normalize("NFKD").toLowerCase().replace(/\p{M}|[ـ\u200b-\u200f\u202a-\u202e\u2060-\u206f]/gu,"").replace(/[أإآٱ]/g,"ا").replace(/ى/g,"ي").replace(/ة/g,"ه").replace(/[013457@$]/g,c=>({"0":"o","1":"i","3":"e","4":"a","5":"s","7":"t","@":"a","$":"s"}[c])); }
const blocked = new Set(Object.values(words).join(" ").split(/\s+/).map(normalize));
function maskChat(value) {
 const s=String(value);
 return s.replace(/[\p{L}\p{N}\p{M}ـ@$\u200b-\u200f\u2060]+/gu, token=>{
  const n=normalize(token), compact=n.replace(/(.)\1{2,}/gu,"$1");
  if(blocked.has(n)||blocked.has(compact)||(/^[\u0600-\u06ff]+$/.test(n)&&blocked.has(n.replace(/^(?:وال|بال|ال|و)/,"")))) return "*".repeat(Math.max(3,Array.from(token).length));
  return token;
 });
}
module.exports = maskChat;
