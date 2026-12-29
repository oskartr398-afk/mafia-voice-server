(function(root,factory){const rules=factory();if(typeof module==='object'&&module.exports)module.exports=rules;else root.AquaSearch=rules;})(typeof window==='object'?window:globalThis,function(){
 'use strict';
 const from='أإآٱؤئىة',to='ااااوييه';
 function normalize(value){return String(value??'').normalize('NFKC').toLowerCase().replace(/\p{M}/gu,'').replace(/ـ/g,'').replace(/[أإآٱؤئىة]/g,ch=>to[from.indexOf(ch)]).trim();}
 // Only internal, constant column names may be interpolated into SQL.
 function sql(column){if(!['name','p.name'].includes(column))throw Error('Unsupported search column');return `translate(regexp_replace(lower(normalize(${column}, NFKC)), '[ـً-ٰٟ]', '', 'g'), '${from}', '${to}')`;}
 const matches=(value,query)=>normalize(value).includes(normalize(query));
 function rooms(items,{language="all",seats="all",order="full"}={}){return [...items].filter(r=>(language==="all"||r.language===language)&&(seats==="all"||String(r.maxPlayers)===seats)).sort((a,b)=>order==="space"?(b.maxPlayers-b.players)-(a.maxPlayers-a.players):order==="capacity"?b.maxPlayers-a.maxPlayers:(b.players/b.maxPlayers)-(a.players/a.maxPlayers));}
 function families(items,query="",order="name"){return [...items].filter(x=>matches(x.name,query)).sort((a,b)=>order==="members"?b.members-a.members||a.name.localeCompare(b.name):order==="points"?b.points-a.points||a.name.localeCompare(b.name):a.name.localeCompare(b.name));}
 return {normalize,matches,sql,rooms,families};
});
