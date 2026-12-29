"use strict";
const {resolvePublicId}=require("./identity");
const OWNER=resolvePublicId("AQ-SVQPRO");
const GRACE_DAYS=7;
const anonymizedName="لاعب محذوف";
function redactSummary(summary,name){
 if(!summary||typeof summary!=="object")return summary;
 const redact=p=>p&&p.name===name?{...p,name:anonymizedName}:p;
 return {...summary,players:Array.isArray(summary.players)?summary.players.map(redact):[],mvp:redact(summary.mvp)};
}
function redactTeams(teams,id,status){
 if(!Array.isArray(teams))return [];
 if(status==="scheduled")return teams.filter(t=>!t.members?.includes(id));
 return teams.map(t=>({...t,captain:t.captain===id?"deleted":t.captain,members:(t.members||[]).map(x=>x===id?"deleted":x),accepted:(t.accepted||[]).map(x=>x===id?"deleted":x)}));
}
async function purgeOne(c,id){
 if(id===OWNER)return false;
 const {rows:[p]}=await c.query("SELECT id,name FROM aqua_players WHERE id=$1 AND delete_after<=now() AND login_name IS NOT NULL FOR UPDATE SKIP LOCKED",[id]);
 if(!p)return false;
 // A recent room can still have pending outcome writes or a departed enrollee.
 // Do not remove any shared live room or other participant's statistics.
 const active=await c.query(`SELECT 1 FROM aqua_rooms r WHERE updated_at>now()-interval '6 hours' AND (
  r.state->'players' @> jsonb_build_array(jsonb_build_object('id',$1::text)) OR
  r.state->'roster' @> jsonb_build_array(jsonb_build_object('id',$1::text))) LIMIT 1`,[id]);
 if(active.rowCount)return false;
 const teams=await c.query(`SELECT id,teams,status FROM aqua_official_tournaments WHERE EXISTS
  (SELECT 1 FROM jsonb_array_elements(teams) AS item(team) WHERE team->'members' ? $1) FOR UPDATE`,[id]);
 for(const row of teams.rows){
  // Scheduled teams follow the same cancellation rule as a declined roster.
  // Released events with a missing participant cannot start another fair leg.
  await c.query(`UPDATE aqua_official_tournaments SET teams=$2::jsonb,
   status=CASE WHEN status='released' THEN 'cancelled' ELSE status END,
   registration_closed=CASE WHEN status='released' THEN true ELSE registration_closed END,
   finished_at=CASE WHEN status='released' THEN now() ELSE finished_at END WHERE id=$1`,[row.id,JSON.stringify(redactTeams(row.teams,id,row.status))]);
 }
 // Transfer families rather than cascading away other players' membership.
 const clans=await c.query("SELECT id FROM aqua_clans WHERE owner_id=$1 FOR UPDATE",[id]);
 for(const clan of clans.rows){
  const candidate=await c.query(`SELECT m.player_id FROM aqua_clan_members m JOIN aqua_players p ON p.id=m.player_id
   WHERE m.clan_id=$1 AND m.player_id<>$2 AND p.login_name IS NOT NULL
   ORDER BY (p.delete_after IS NOT NULL),p.suspended,m.joined_at,m.player_id LIMIT 1`,[clan.id,id]);
  if(candidate.rowCount)await c.query("UPDATE aqua_clans SET owner_id=$2 WHERE id=$1",[clan.id,candidate.rows[0].player_id]);
 }
 const archives=await c.query(`SELECT a.game_id,a.summary FROM aqua_match_archive a JOIN aqua_results r ON r.game_id=a.game_id WHERE r.player_id=$1 FOR UPDATE OF a`,[id]);
 for(const a of archives.rows)await c.query("UPDATE aqua_match_archive SET summary=$2::jsonb WHERE game_id=$1",[a.game_id,JSON.stringify(redactSummary(a.summary,p.name))]);
 // The remaining player-owned tables have ON DELETE CASCADE; these legacy
 // foreign keys require explicit cleanup. Never delete another player's row.
 await c.query("UPDATE aqua_audit_log SET target_ref='deleted-account' WHERE target_ref=$1",[id]);
 await c.query("UPDATE aqua_audit_log SET actor_id='deleted-account' WHERE actor_id=$1",[id]);
 for(const sql of ["DELETE FROM aqua_admin_actions WHERE actor_id=$1 OR target_id=$1","DELETE FROM aqua_friends WHERE first_id=$1 OR second_id=$1","DELETE FROM aqua_messages WHERE sender_id=$1 OR recipient_id=$1","DELETE FROM aqua_results WHERE player_id=$1"]){await c.query(sql,[id]);}
 await c.query(`DELETE FROM aqua_rooms WHERE updated_at<=now()-interval '6 hours' AND (state->'players' @> jsonb_build_array(jsonb_build_object('id',$1::text)) OR state->'roster' @> jsonb_build_array(jsonb_build_object('id',$1::text)))`,[id]);
 return (await c.query("DELETE FROM aqua_players WHERE id=$1 AND delete_after<=now()",[id])).rowCount===1;
}
async function purgeExpired(pool,transaction,canPurge=()=>true){
 const {rows}=await pool.query("SELECT id FROM aqua_players WHERE delete_after<=now() AND id<>$1 ORDER BY delete_after LIMIT 10",[OWNER]);
 let count=0;
 for(const {id} of rows){if(canPurge(id)&&await transaction(c=>purgeOne(c,id)))count++;}
 return count;
}
module.exports={OWNER,GRACE_DAYS,redactSummary,redactTeams,purgeOne,purgeExpired};
