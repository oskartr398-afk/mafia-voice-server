"use strict";
// Call inside the same transaction as the privileged mutation. Do not pass passwords,
// tokens, IP addresses, private messages, or arbitrary request bodies as details.
async function record(client,{actor,target,action,before=null,after=null,legacyId=null}){
 await client.query("INSERT INTO aqua_audit_log(actor_id,target_ref,action,before_state,after_state,legacy_admin_id) VALUES($1,$2,$3,$4::jsonb,$5::jsonb,$6)",[actor,target,action,JSON.stringify(before),JSON.stringify(after),legacyId]);
}
module.exports={record};
