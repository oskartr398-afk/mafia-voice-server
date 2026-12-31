const { Pool } = require("pg");
const { resolvePublicId } = require("./identity");
const { xpForLevel } = require("./public/progression-rules");
const {eventMultiplier}=require("./city-rules");
const {archiveSummary,recordFamilyPoints,backfillFamilyPoints,MVP_COINS}=require("./competition-extras");

const ROOM_TTL = 6 * 60 * 60 * 1000;
// Keep the default pool small; adjust only to verified provider connection quotas.
const configuredPoolSize=Number(process.env.DB_POOL_MAX);
const poolSize=Number.isInteger(configuredPoolSize)&&configuredPoolSize>=2&&configuredPoolSize<=32?configuredPoolSize:8;
const pool = process.env.DATABASE_URL
  ? new Pool({ connectionString: process.env.DATABASE_URL, max: poolSize, connectionTimeoutMillis: 6000, idleTimeoutMillis:30000, statement_timeout:15000 })
  : null;

if (pool) pool.on("error", error => console.error("PostgreSQL pool", error.code || error.name));

async function transaction(work) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}


// Guests are no longer able to play. Purge only accounts that have never
// acquired login credentials, in the same transaction as database startup.
async function purgeLegacyGuests(client) {
  const {rows}=await client.query(
    "SELECT id FROM aqua_players WHERE login_name IS NULL AND password_hash IS NULL FOR UPDATE"
  );
  const ids=rows.map(row=>row.id);
  if(!ids.length)return 0;
  // Preserve registered users and their score ledger; remove only references
  // to the deleted guest IDs. Guest sessions/support threads cascade below.
  await client.query("DELETE FROM aqua_admin_actions WHERE actor_id=ANY($1::text[]) OR target_id=ANY($1::text[])",[ids]);
  await client.query("DELETE FROM aqua_friends WHERE first_id=ANY($1::text[]) OR second_id=ANY($1::text[])",[ids]);
  await client.query("DELETE FROM aqua_messages WHERE sender_id=ANY($1::text[]) OR recipient_id=ANY($1::text[])",[ids]);
  await client.query("DELETE FROM aqua_results WHERE player_id=ANY($1::text[])",[ids]);
  // Old room snapshots may refer to guest seats or historical roster members.
  // Remove them before recovery so a deleted guest cannot reappear in a room.
  await client.query(`
    DELETE FROM aqua_rooms r WHERE EXISTS (
      SELECT 1 FROM jsonb_array_elements(
        (CASE WHEN jsonb_typeof(r.state->'players')='array' THEN r.state->'players' ELSE '[]'::jsonb END)
        ||
        (CASE WHEN jsonb_typeof(r.state->'roster')='array' THEN r.state->'roster' ELSE '[]'::jsonb END)
      ) AS entry(value)
      WHERE entry.value->>'id'=ANY($1::text[])
    )
  `,[ids]);
  const result=await client.query(
    "DELETE FROM aqua_players WHERE id=ANY($1::text[]) AND login_name IS NULL AND password_hash IS NULL",
    [ids]
  );
  return result.rowCount;
}

async function initialize() {
  if (!pool) return;
  const removedGuests = await transaction(async client => {
    // Serialize schema setup during a rolling deploy.
    await client.query("SELECT pg_advisory_xact_lock(270027)");
    await client.query(`
      CREATE TABLE IF NOT EXISTS aqua_monitor_samples (
        id text PRIMARY KEY, taken_at timestamptz NOT NULL, data jsonb NOT NULL
      );
      CREATE INDEX IF NOT EXISTS aqua_monitor_samples_time ON aqua_monitor_samples(taken_at DESC);
      CREATE TABLE IF NOT EXISTS aqua_monitor_events (
        id text PRIMARY KEY, taken_at timestamptz NOT NULL, data jsonb NOT NULL
      );
      CREATE INDEX IF NOT EXISTS aqua_monitor_events_time ON aqua_monitor_events(taken_at DESC);
      CREATE TABLE IF NOT EXISTS aqua_players (
        id text PRIMARY KEY,
        name text NOT NULL,
        login_name text UNIQUE,
        password_hash text,
        wins integer NOT NULL DEFAULT 0,
        losses integer NOT NULL DEFAULT 0,
        xp integer NOT NULL DEFAULT 0,
        CHECK ((login_name IS NULL) = (password_hash IS NULL))
      );
      ALTER TABLE aqua_players ADD COLUMN IF NOT EXISTS avatar_jpeg text;
      ALTER TABLE aqua_players ADD COLUMN IF NOT EXISTS delete_after timestamptz;
      ALTER TABLE aqua_players ADD COLUMN IF NOT EXISTS recovery_key_hash text;
      ALTER TABLE aqua_players ADD COLUMN IF NOT EXISTS recovery_key_created_at timestamptz;
      CREATE TABLE IF NOT EXISTS aqua_recovery_requests (
        id uuid PRIMARY KEY, player_id text NOT NULL REFERENCES aqua_players(id) ON DELETE CASCADE,
        receipt_hash text NOT NULL UNIQUE, token_hash text, token_expires_at timestamptz,
        status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected','used','cancelled')),
        created_at timestamptz NOT NULL DEFAULT now(), expires_at timestamptz NOT NULL
      );
      CREATE INDEX IF NOT EXISTS aqua_recovery_by_player ON aqua_recovery_requests(player_id,created_at DESC);
      CREATE INDEX IF NOT EXISTS aqua_recovery_expiry ON aqua_recovery_requests(expires_at);
      ALTER TABLE aqua_players ADD COLUMN IF NOT EXISTS notification_prefs jsonb NOT NULL DEFAULT '{}'::jsonb;
      CREATE INDEX IF NOT EXISTS aqua_pending_deletion ON aqua_players(delete_after) WHERE delete_after IS NOT NULL;
      ALTER TABLE aqua_players ADD COLUMN IF NOT EXISTS play_banned boolean NOT NULL DEFAULT false;
      ALTER TABLE aqua_players ADD COLUMN IF NOT EXISTS suspended boolean NOT NULL DEFAULT false;
      ALTER TABLE aqua_players ADD COLUMN IF NOT EXISTS daily_reward_date date;
      ALTER TABLE aqua_players ADD COLUMN IF NOT EXISTS daily_reward_streak integer NOT NULL DEFAULT 0;
      ALTER TABLE aqua_players ADD COLUMN IF NOT EXISTS weekly_reward_date date;
      ALTER TABLE aqua_players ADD COLUMN IF NOT EXISTS monthly_reward_date date;
      ALTER TABLE aqua_players ADD COLUMN IF NOT EXISTS frame_style text NOT NULL DEFAULT 'classic';
      ALTER TABLE aqua_players ADD COLUMN IF NOT EXISTS card_style text NOT NULL DEFAULT 'classic';
      ALTER TABLE aqua_players ADD COLUMN IF NOT EXISTS entry_style text NOT NULL DEFAULT 'classic';
      ALTER TABLE aqua_players ADD COLUMN IF NOT EXISTS bag_frame text;
      ALTER TABLE aqua_players ADD COLUMN IF NOT EXISTS bag_ring text;
      ALTER TABLE aqua_players ADD COLUMN IF NOT EXISTS bag_title text;
      ALTER TABLE aqua_players ADD COLUMN IF NOT EXISTS bag_entry text;
      CREATE TABLE IF NOT EXISTS aqua_maintenance (
        singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),enabled boolean NOT NULL DEFAULT false,
        message text NOT NULL DEFAULT '',updated_at timestamptz NOT NULL DEFAULT now()
      );
      INSERT INTO aqua_maintenance(singleton) VALUES(true) ON CONFLICT DO NOTHING;
      CREATE TABLE IF NOT EXISTS aqua_usage_daily (
        day date NOT NULL,page text NOT NULL,views bigint NOT NULL DEFAULT 0,exits bigint NOT NULL DEFAULT 0,
        PRIMARY KEY(day,page),CHECK(views>=0 AND exits>=0)
      );
      CREATE TABLE IF NOT EXISTS aqua_admin_actions (
        id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        actor_id text NOT NULL REFERENCES aqua_players(id),
        target_id text NOT NULL REFERENCES aqua_players(id),
        action text NOT NULL CHECK (action IN ('ban_play','unban_play','suspend','restore')),
        created_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE TABLE IF NOT EXISTS aqua_audit_log (
        id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        actor_id text NOT NULL,target_ref text NOT NULL,action text NOT NULL,
        before_state jsonb,after_state jsonb,created_at timestamptz NOT NULL DEFAULT now(),
        legacy_admin_id bigint UNIQUE
      );
      CREATE INDEX IF NOT EXISTS aqua_audit_log_time ON aqua_audit_log(created_at DESC,id DESC);
      INSERT INTO aqua_audit_log(actor_id,target_ref,action,created_at,legacy_admin_id)
        SELECT actor_id,target_id,action,created_at,id FROM aqua_admin_actions WHERE true ON CONFLICT(legacy_admin_id) DO NOTHING;
      CREATE TABLE IF NOT EXISTS aqua_sessions (
        token_hash text PRIMARY KEY,
        player_id text NOT NULL REFERENCES aqua_players(id) ON DELETE CASCADE,
        expires_at timestamptz NOT NULL
      );
      ALTER TABLE aqua_sessions ADD COLUMN IF NOT EXISTS last_seen_at timestamptz NOT NULL DEFAULT now();
      ALTER TABLE aqua_sessions ADD COLUMN IF NOT EXISTS mfa_tag text;
      ALTER TABLE aqua_players ADD COLUMN IF NOT EXISTS owner_totp_counter bigint NOT NULL DEFAULT -1;
      CREATE INDEX IF NOT EXISTS aqua_session_idle ON aqua_sessions(last_seen_at);
      CREATE INDEX IF NOT EXISTS aqua_session_expiry ON aqua_sessions(expires_at);
      CREATE INDEX IF NOT EXISTS aqua_sessions_player ON aqua_sessions(player_id);
      CREATE INDEX IF NOT EXISTS aqua_players_rank ON aqua_players(wins DESC,xp DESC,id) WHERE login_name IS NOT NULL AND NOT suspended AND NOT play_banned;
      CREATE TABLE IF NOT EXISTS aqua_friends (
        first_id text NOT NULL REFERENCES aqua_players(id),
        second_id text NOT NULL REFERENCES aqua_players(id),
        requested_by text NOT NULL,
        accepted boolean NOT NULL DEFAULT false,
        PRIMARY KEY (first_id, second_id),
        CHECK (first_id < second_id AND requested_by IN (first_id, second_id))
      );
      CREATE INDEX IF NOT EXISTS aqua_friend_second ON aqua_friends(second_id);
      CREATE TABLE IF NOT EXISTS aqua_blocks (
        owner_id text NOT NULL REFERENCES aqua_players(id) ON DELETE CASCADE,
        target_id text NOT NULL REFERENCES aqua_players(id) ON DELETE CASCADE,
        created_at timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY(owner_id,target_id), CHECK(owner_id<>target_id)
      );
      CREATE TABLE IF NOT EXISTS aqua_official_tournaments (
        id uuid PRIMARY KEY, name text NOT NULL, seats integer NOT NULL CHECK(seats BETWEEN 6 AND 16 AND seats%2=0),
        registration_opens timestamptz NOT NULL, registration_closes timestamptz NOT NULL, starts_at timestamptz NOT NULL,
        registration_closed boolean NOT NULL DEFAULT false, status text NOT NULL DEFAULT 'scheduled' CHECK(status IN ('scheduled','released','finished','cancelled')),
        reward_title text NOT NULL, teams jsonb NOT NULL DEFAULT '[]', results jsonb NOT NULL DEFAULT '[]',
        room_id text UNIQUE, created_at timestamptz NOT NULL DEFAULT now(), finished_at timestamptz,
        CHECK(registration_opens<registration_closes AND registration_closes<=starts_at)
      );
      CREATE TABLE IF NOT EXISTS aqua_tournament_awards (
        tournament_id uuid NOT NULL REFERENCES aqua_official_tournaments(id) ON DELETE CASCADE,
        player_id text NOT NULL REFERENCES aqua_players(id) ON DELETE CASCADE,
        title text NOT NULL, expires_at timestamptz NOT NULL, PRIMARY KEY(tournament_id,player_id)
      );
      CREATE INDEX IF NOT EXISTS aqua_tournament_awards_expiry ON aqua_tournament_awards(player_id,expires_at DESC);
      CREATE TABLE IF NOT EXISTS aqua_notifications (
        id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        player_id text NOT NULL REFERENCES aqua_players(id) ON DELETE CASCADE,
        kind text NOT NULL, peer_id text REFERENCES aqua_players(id) ON DELETE CASCADE,
        created_at timestamptz NOT NULL DEFAULT now(), read_at timestamptz
      );
      CREATE INDEX IF NOT EXISTS aqua_notifications_player ON aqua_notifications(player_id,id DESC);
      CREATE INDEX IF NOT EXISTS aqua_notifications_time ON aqua_notifications(created_at);
      CREATE TABLE IF NOT EXISTS aqua_messages (
        id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        sender_id text NOT NULL REFERENCES aqua_players(id),
        recipient_id text NOT NULL REFERENCES aqua_players(id),
        client_id uuid NOT NULL,
        body text NOT NULL CHECK (length(body) BETWEEN 1 AND 500),
        sent_at timestamptz NOT NULL DEFAULT now(),
        UNIQUE (sender_id, client_id)
      );
      CREATE INDEX IF NOT EXISTS aqua_conversation ON aqua_messages
        (least(sender_id,recipient_id), greatest(sender_id,recipient_id), id DESC);
      CREATE TABLE IF NOT EXISTS aqua_support_threads (
        player_id text PRIMARY KEY REFERENCES aqua_players(id) ON DELETE CASCADE,
        updated_at timestamptz NOT NULL DEFAULT now(),
        owner_read_through bigint NOT NULL DEFAULT 0,
        player_read_through bigint NOT NULL DEFAULT 0
      );
      CREATE TABLE IF NOT EXISTS aqua_support_messages (
        id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        player_id text NOT NULL REFERENCES aqua_support_threads(player_id) ON DELETE CASCADE,
        from_admin boolean NOT NULL,
        topic text NOT NULL CHECK (topic IN ('support','bug')),
        client_id uuid NOT NULL,
        body text NOT NULL CHECK (length(body) BETWEEN 1 AND 1500),
        sent_at timestamptz NOT NULL DEFAULT now(),
        UNIQUE(player_id,from_admin,client_id)
      );
      CREATE INDEX IF NOT EXISTS aqua_support_message_order ON aqua_support_messages(player_id,id DESC);
      CREATE INDEX IF NOT EXISTS aqua_support_thread_order ON aqua_support_threads(updated_at DESC,player_id);
      CREATE TABLE IF NOT EXISTS aqua_rooms (
        id text PRIMARY KEY, revision bigint NOT NULL, updated_at timestamptz NOT NULL, state jsonb NOT NULL
      );
      CREATE INDEX IF NOT EXISTS aqua_room_age ON aqua_rooms(updated_at);
      CREATE TABLE IF NOT EXISTS aqua_results (
        game_id uuid NOT NULL, player_id text NOT NULL REFERENCES aqua_players(id),
        won boolean NOT NULL, PRIMARY KEY (game_id, player_id)
      );
      ALTER TABLE aqua_results ADD COLUMN IF NOT EXISTS finished_at timestamptz;
      ALTER TABLE aqua_results ADD COLUMN IF NOT EXISTS side text;
      ALTER TABLE aqua_results ADD COLUMN IF NOT EXISTS winning_side text;
      ALTER TABLE aqua_results ADD COLUMN IF NOT EXISTS rounds integer;
      ALTER TABLE aqua_results ADD COLUMN IF NOT EXISTS player_count integer;
      CREATE INDEX IF NOT EXISTS aqua_results_history ON aqua_results(player_id,finished_at DESC);
      ALTER TABLE aqua_results ADD COLUMN IF NOT EXISTS mvp boolean NOT NULL DEFAULT false;
      ALTER TABLE aqua_results ADD COLUMN IF NOT EXISTS abandoned boolean NOT NULL DEFAULT false;
      ALTER TABLE aqua_results ADD COLUMN IF NOT EXISTS event_multiplier integer NOT NULL DEFAULT 1;
      ALTER TABLE aqua_results ADD COLUMN IF NOT EXISTS game_mode text NOT NULL DEFAULT 'classic';
      CREATE INDEX IF NOT EXISTS aqua_results_mode ON aqua_results(game_mode,player_id);
      CREATE INDEX IF NOT EXISTS aqua_results_season_time ON aqua_results(finished_at,player_id) WHERE NOT abandoned;
      CREATE TABLE IF NOT EXISTS aqua_city_ledger (
        player_id text NOT NULL REFERENCES aqua_players(id) ON DELETE CASCADE,
        ref text NOT NULL, delta integer NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY(player_id,ref)
      );
      CREATE TABLE IF NOT EXISTS aqua_ad_attempts (
        token_hash text PRIMARY KEY, player_id text NOT NULL REFERENCES aqua_players(id) ON DELETE CASCADE,
        day date NOT NULL, step smallint NOT NULL CHECK(step BETWEEN 1 AND 3),
        created_at timestamptz NOT NULL DEFAULT clock_timestamp(), expires_at timestamptz NOT NULL,
        released_at timestamptz, tx_id text UNIQUE
      );
      CREATE INDEX IF NOT EXISTS aqua_ad_attempts_player_day ON aqua_ad_attempts(player_id,day);
      ALTER TABLE aqua_ad_attempts ADD COLUMN IF NOT EXISTS purpose text NOT NULL DEFAULT 'coins' CHECK(purpose IN ('coins','weekly','monthly'));
      ALTER TABLE aqua_ad_attempts ADD COLUMN IF NOT EXISTS mission_id text;
      ALTER TABLE aqua_ad_attempts ADD COLUMN IF NOT EXISTS extra_kind text;
      ALTER TABLE aqua_ad_attempts ADD COLUMN IF NOT EXISTS extra_ref text;
      ALTER TABLE aqua_ad_attempts DROP CONSTRAINT IF EXISTS aqua_ad_attempts_purpose_check;
      ALTER TABLE aqua_ad_attempts DROP CONSTRAINT IF EXISTS aqua_ad_attempts_purpose_v2_check;
      DO $$ BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='aqua_ad_attempts'::regclass AND conname='aqua_ad_attempts_purpose_v3_check') THEN
          ALTER TABLE aqua_ad_attempts ADD CONSTRAINT aqua_ad_attempts_purpose_v3_check CHECK(
            purpose IN ('coins','weekly','monthly','mission','extra') AND ((purpose='mission')=(mission_id IS NOT NULL))
            AND ((purpose='extra')=(extra_kind IS NOT NULL AND extra_ref IS NOT NULL))
            AND (extra_kind IS NULL OR extra_kind IN ('match','attendance','pact','trial'))
          );
        END IF;
      END; $$;
      CREATE TABLE IF NOT EXISTS aqua_extra_ad_awards (
        player_id text NOT NULL REFERENCES aqua_players(id) ON DELETE CASCADE,
        kind text NOT NULL CHECK(kind IN ('match','attendance','pact','trial')),ref text NOT NULL,day date NOT NULL,
        coins integer NOT NULL DEFAULT 0,xp integer NOT NULL DEFAULT 0,points integer NOT NULL DEFAULT 0,
        sku text,category text,expires_at timestamptz,ended_at timestamptz,
        created_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(player_id,kind,ref)
      );
      CREATE INDEX IF NOT EXISTS aqua_extra_awards_day ON aqua_extra_ad_awards(player_id,kind,day);
      CREATE INDEX IF NOT EXISTS aqua_extra_trials_expiry ON aqua_extra_ad_awards(expires_at) WHERE kind='trial' AND ended_at IS NULL;
      CREATE INDEX IF NOT EXISTS aqua_ad_attempts_extra ON aqua_ad_attempts(player_id,extra_kind,day) WHERE purpose='extra';
      CREATE INDEX IF NOT EXISTS aqua_ad_attempts_mission ON aqua_ad_attempts(player_id,mission_id,day) WHERE purpose='mission';
      CREATE INDEX IF NOT EXISTS aqua_ad_attempts_period ON aqua_ad_attempts(player_id,purpose,day);
      CREATE TABLE IF NOT EXISTS aqua_progression_reward_claims (
        player_id text NOT NULL REFERENCES aqua_players(id) ON DELETE CASCADE,
        kind text NOT NULL CHECK(kind IN ('weekly','monthly')), period date NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(player_id,kind,period)
      );
      CREATE TABLE IF NOT EXISTS aqua_city_inventory (
        player_id text NOT NULL REFERENCES aqua_players(id) ON DELETE CASCADE,
        sku text NOT NULL, acquired_at timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY(player_id,sku)
      );
      CREATE TABLE IF NOT EXISTS aqua_city_equipped (
        player_id text NOT NULL, category text NOT NULL CHECK(category IN ('title','frame','entry')),
        sku text NOT NULL, PRIMARY KEY(player_id,category),
        FOREIGN KEY(player_id,sku) REFERENCES aqua_city_inventory(player_id,sku) ON DELETE CASCADE
      );
      CREATE TABLE IF NOT EXISTS aqua_city_tournament_entries (
        week date NOT NULL, player_id text NOT NULL REFERENCES aqua_players(id) ON DELETE CASCADE, joined_at timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY(week,player_id)
      );
      CREATE TABLE IF NOT EXISTS aqua_city_tournament_closed (week date PRIMARY KEY, closed_at timestamptz NOT NULL DEFAULT now());
      CREATE TABLE IF NOT EXISTS aqua_city_tournament_podium (
        week date NOT NULL REFERENCES aqua_city_tournament_closed(week) ON DELETE CASCADE,
        rank integer NOT NULL CHECK(rank BETWEEN 1 AND 3), player_id text NOT NULL REFERENCES aqua_players(id) ON DELETE CASCADE,
        points integer NOT NULL, PRIMARY KEY(week,rank), UNIQUE(week,player_id)
      );
      CREATE TABLE IF NOT EXISTS aqua_city_ratings (
        game_id uuid NOT NULL, rater text NOT NULL REFERENCES aqua_players(id) ON DELETE CASCADE,
        target text NOT NULL REFERENCES aqua_players(id) ON DELETE CASCADE,
        kind text NOT NULL CHECK(kind IN ('respect','teamwork')), created_at timestamptz NOT NULL DEFAULT now(),
        CHECK(rater<>target), PRIMARY KEY(game_id,rater,target)
      );
      CREATE INDEX IF NOT EXISTS aqua_city_rating_target ON aqua_city_ratings(target,kind);
      CREATE TABLE IF NOT EXISTS aqua_clans (id uuid PRIMARY KEY, name text NOT NULL, emblem text NOT NULL, owner_id text NOT NULL REFERENCES aqua_players(id) ON DELETE CASCADE, created_at timestamptz NOT NULL DEFAULT now());
      CREATE UNIQUE INDEX IF NOT EXISTS aqua_clan_name ON aqua_clans(lower(name));
      CREATE TABLE IF NOT EXISTS aqua_clan_members (clan_id uuid NOT NULL REFERENCES aqua_clans(id) ON DELETE CASCADE, player_id text PRIMARY KEY REFERENCES aqua_players(id) ON DELETE CASCADE, joined_at timestamptz NOT NULL DEFAULT now());
      CREATE INDEX IF NOT EXISTS aqua_clan_member_index ON aqua_clan_members(clan_id);
      CREATE INDEX IF NOT EXISTS aqua_clan_members_order ON aqua_clan_members(clan_id,joined_at,player_id);
      CREATE TABLE IF NOT EXISTS aqua_clan_messages (
        id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        clan_id uuid NOT NULL REFERENCES aqua_clans(id) ON DELETE CASCADE,
        sender_id text NOT NULL REFERENCES aqua_players(id) ON DELETE CASCADE,
        body text NOT NULL CHECK(char_length(body) BETWEEN 1 AND 300),
        created_at timestamptz NOT NULL DEFAULT clock_timestamp()
      );
      CREATE INDEX IF NOT EXISTS aqua_clan_chat_recent ON aqua_clan_messages(clan_id,id DESC);
      CREATE TABLE IF NOT EXISTS aqua_closed_seasons (season date PRIMARY KEY, closed_at timestamptz NOT NULL DEFAULT now());
      CREATE TABLE IF NOT EXISTS aqua_season_podium (season date NOT NULL REFERENCES aqua_closed_seasons(season) ON DELETE CASCADE, rank integer NOT NULL CHECK(rank BETWEEN 1 AND 3), player_id text NOT NULL REFERENCES aqua_players(id) ON DELETE CASCADE, points integer NOT NULL, wins integer NOT NULL, PRIMARY KEY(season,rank), UNIQUE(season,player_id));
      CREATE TABLE IF NOT EXISTS aqua_pact_claims (
        player_id text NOT NULL REFERENCES aqua_players(id) ON DELETE CASCADE,
        season date NOT NULL CHECK(EXTRACT(DAY FROM season)=1),
        tier integer NOT NULL CHECK(tier BETWEEN 1 AND 25),
        claimed_at timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY(player_id,season,tier)
      );
      CREATE TABLE IF NOT EXISTS aqua_achievement_claims (player_id text NOT NULL REFERENCES aqua_players(id) ON DELETE CASCADE, achievement text NOT NULL, claimed_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(player_id,achievement));
      CREATE TABLE IF NOT EXISTS aqua_reports (id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, reporter_id text NOT NULL REFERENCES aqua_players(id) ON DELETE CASCADE, target_id text NOT NULL REFERENCES aqua_players(id) ON DELETE CASCADE, reason text NOT NULL, body text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), closed_at timestamptz);
      CREATE UNIQUE INDEX IF NOT EXISTS aqua_open_report ON aqua_reports(reporter_id,target_id) WHERE closed_at IS NULL;
      CREATE TABLE IF NOT EXISTS aqua_announcements (id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, body text NOT NULL, created_at timestamptz NOT NULL DEFAULT now());
      -- Keep the latest announcement from before read tracking; queue every new one.
      ALTER TABLE aqua_announcements ADD COLUMN IF NOT EXISTS deliverable boolean NOT NULL DEFAULT false;
      ALTER TABLE aqua_announcements ALTER COLUMN deliverable SET DEFAULT true;
      UPDATE aqua_announcements SET deliverable=true WHERE id=(SELECT max(id) FROM aqua_announcements) AND NOT deliverable;
      CREATE TABLE IF NOT EXISTS aqua_announcement_reads (
        player_id text NOT NULL REFERENCES aqua_players(id) ON DELETE CASCADE,
        announcement_id bigint NOT NULL REFERENCES aqua_announcements(id) ON DELETE CASCADE,
        read_at timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY(player_id,announcement_id)
      );
      CREATE TABLE IF NOT EXISTS aqua_abandons (game_id uuid NOT NULL, player_id text NOT NULL REFERENCES aqua_players(id) ON DELETE CASCADE, created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(game_id,player_id));
      CREATE INDEX IF NOT EXISTS aqua_abandon_time ON aqua_abandons(player_id,created_at);
      ALTER TABLE aqua_players ADD COLUMN IF NOT EXISTS ranked_until timestamptz;
      CREATE TABLE IF NOT EXISTS aqua_match_archive (
        game_id uuid PRIMARY KEY, summary jsonb NOT NULL, finished_at timestamptz NOT NULL
      );
      CREATE TABLE IF NOT EXISTS aqua_family_points (
        game_id uuid NOT NULL, player_id text NOT NULL REFERENCES aqua_players(id) ON DELETE CASCADE,
        clan_id uuid NOT NULL, clan_name text NOT NULL, emblem text NOT NULL,
        finished_at timestamptz NOT NULL, points integer NOT NULL CHECK(points IN (1,3)),
        PRIMARY KEY(game_id,player_id)
      );
      CREATE INDEX IF NOT EXISTS aqua_family_points_time ON aqua_family_points(finished_at,clan_id);
      CREATE TABLE IF NOT EXISTS aqua_family_closed (week date PRIMARY KEY);
      CREATE TABLE IF NOT EXISTS aqua_family_podium (
        week date NOT NULL REFERENCES aqua_family_closed(week) ON DELETE CASCADE,
        rank integer NOT NULL CHECK (rank BETWEEN 1 AND 3),clan_id uuid NOT NULL,name text NOT NULL,points integer NOT NULL,
        PRIMARY KEY(week,rank),UNIQUE(week,clan_id)
      );


    `);
    await client.query("ALTER TABLE aqua_players ADD COLUMN IF NOT EXISTS royal_vip boolean NOT NULL DEFAULT false");
    await backfillFamilyPoints(client);
    await client.query(
      "UPDATE aqua_players SET royal_vip=true, xp=GREATEST(xp,$2) WHERE id=$1 AND login_name IS NOT NULL AND password_hash IS NOT NULL AND NOT royal_vip",
      ["AQ-CED3CC89", xpForLevel(45)]
    );
    // Approved level grant: raise only this registered account to at least level 100.
    // Never reset higher XP, statistics, or alter any other account.
    await client.query(
      "UPDATE aqua_players SET xp=$2 WHERE id=$1 AND login_name IS NOT NULL AND password_hash IS NOT NULL AND xp<$2",
      ["AQ-CED3CC89", xpForLevel(100)]
    );
    // Owner XP grant: only the existing registered account, never a guest or a name match alone.
    // Keep all higher XP and scores intact on subsequent server starts.
    await client.query(
      "UPDATE aqua_players SET xp=$3 WHERE id=$1 AND login_name=$2 AND password_hash IS NOT NULL AND xp<$3",
      [resolvePublicId("AQ-SVQPRO"), "svqpro", xpForLevel(120)]
    );
    await client.query("DELETE FROM aqua_rooms WHERE updated_at <= $1", [new Date(Date.now() - ROOM_TTL)]);
    return purgeLegacyGuests(client);
  });
  if(removedGuests)console.log("Removed legacy guest accounts: "+removedGuests);
}

async function readRooms() {
  if (!pool) return [];
  const { rows } = await pool.query(
    "SELECT state, revision FROM aqua_rooms WHERE updated_at > $1", [new Date(Date.now() - ROOM_TTL)]
  );
  return rows.map(({ state, revision }) => ({ ...state, revision: Number(revision) }));
}

// Save game outcomes in the transaction that makes the final room state durable.
// Unique ledger entries make retries safe for every participant, including one who left early.
async function saveRoom(snapshot, revision, remove) {
  if (!pool) return [];
  return transaction(async client => {
    let change;
    if (remove) {
      change = await client.query("DELETE FROM aqua_rooms WHERE id=$1 AND revision=$2", [snapshot.id, revision - 1]);
    } else if (revision === 1) {
      change = await client.query(
        "INSERT INTO aqua_rooms (id,revision,updated_at,state) VALUES ($1,1,$2,$3) ON CONFLICT DO NOTHING",
        [snapshot.id, new Date(snapshot.updatedAt), snapshot]
      );
    } else {
      change = await client.query(
        "UPDATE aqua_rooms SET revision=$2,updated_at=$3,state=$4 WHERE id=$1 AND revision=$2::bigint-1",
        [snapshot.id, revision, new Date(snapshot.updatedAt), snapshot]
      );
    }
    if (!change.rowCount) {
      const current = await client.query("SELECT revision,state->>'writeId' AS stamp FROM aqua_rooms WHERE id=$1", [snapshot.id]);
      const row = current.rows[0];
      if (remove && !row) return [];
      if (!row || Number(row.revision) !== revision || row.stamp !== snapshot.writeId)
        throw Object.assign(new Error("Room revision changed"), { code: "ROOM_CONFLICT" });
      // A lost COMMIT response may have already applied this operation.
      return snapshot.winner ? snapshot.roster.map(p => p.id) : [];
    }
    if(snapshot.official&&snapshot.winner&&snapshot.gameId){return require("./tournament").recordLeg(client,snapshot);}
    if (!snapshot.winner || !snapshot.gameId || !snapshot.roster?.length) return [];
    const result = await client.query(`
      WITH recorded AS (
        INSERT INTO aqua_results (game_id,player_id,won,finished_at,side,winning_side,rounds,player_count,mvp,abandoned,event_multiplier,game_mode)
        SELECT $1,p.id,(p.side=$2 AND NOT coalesce(p.abandoned,false)),$4,p.side,$2,$5,$6,coalesce(p.id=$7,false),coalesce(p.abandoned,false),$8,$9 FROM jsonb_to_recordset($3::jsonb) AS p(id text, side text, abandoned boolean)
        ON CONFLICT DO NOTHING RETURNING player_id, won, abandoned,event_multiplier
      )
      UPDATE aqua_players p SET wins=p.wins + r.won::int, losses=p.losses + (NOT r.won)::int,
          xp=p.xp + (CASE WHEN r.abandoned THEN 0 WHEN r.won THEN 50 ELSE 15 END)*r.event_multiplier
      FROM recorded r WHERE p.id=r.player_id RETURNING p.id
    `, [snapshot.gameId, snapshot.winner, JSON.stringify(snapshot.roster), new Date(snapshot.updatedAt), snapshot.round, snapshot.roster.length,snapshot.matchSummary?.mvp?.id||null,eventMultiplier(snapshot.updatedAt),require("./game-modes").mode(snapshot.settings?.mode)]);
    const summary=archiveSummary(snapshot.matchSummary);
    if(summary)await client.query("INSERT INTO aqua_match_archive(game_id,summary,finished_at) VALUES($1,$2,$3) ON CONFLICT DO NOTHING",[snapshot.gameId,summary,new Date(snapshot.updatedAt)]);
    await recordFamilyPoints(client,snapshot.gameId);
    const mvp=snapshot.matchSummary?.mvp?.id;
    if(mvp)await client.query(`INSERT INTO aqua_city_ledger(player_id,ref,delta)
      SELECT player_id,'mvp:'||game_id::text,$3 FROM aqua_results WHERE game_id=$1 AND player_id=$2 AND mvp AND NOT abandoned ON CONFLICT DO NOTHING`,[snapshot.gameId,mvp,MVP_COINS]);
    return result.rows.map(p => p.id);
  });
}

async function recordAbandon(gameId,playerId,strict=false){
  if(!pool)return null;
  return transaction(async c=>{
    await c.query("SELECT id FROM aqua_players WHERE id=$1 FOR UPDATE",[playerId]);
    const inserted=await c.query("INSERT INTO aqua_abandons(game_id,player_id) VALUES($1,$2) ON CONFLICT DO NOTHING",[gameId,playerId]);
    if(inserted.rowCount)await c.query(`UPDATE aqua_players SET ranked_until=GREATEST(COALESCE(ranked_until,now()),now()+CASE WHEN $2 THEN interval '15 minutes' ELSE interval '10 minutes' END) WHERE id=$1 AND ($2 OR (SELECT count(*) FROM aqua_abandons WHERE player_id=$1 AND created_at>now()-interval '24 hours')>=3)`,[playerId,strict]);
    return (await c.query("SELECT ranked_until FROM aqua_players WHERE id=$1",[playerId])).rows[0]?.ranked_until||null;
  });
}
async function cleanup(canPurge) {
  if (!pool) return;
  await pool.query("DELETE FROM aqua_sessions WHERE expires_at <= now() OR last_seen_at<=now()-interval '24 hours'");
  await pool.query("DELETE FROM aqua_recovery_requests WHERE expires_at < now()-interval '7 days'");
  await pool.query("DELETE FROM aqua_notifications WHERE created_at < now()-interval '30 days'");
  await pool.query("DELETE FROM aqua_usage_daily WHERE day<(now() AT TIME ZONE 'UTC')::date-90");
  await require("./account-lifecycle").purgeExpired(pool,transaction,canPurge);
}

module.exports = { pool, initialize, transaction, readRooms, saveRoom, recordAbandon, cleanup, ROOM_TTL };
