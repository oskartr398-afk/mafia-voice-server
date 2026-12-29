# Mafia Aqua — testing and production operations

## Safe load testing
The workflow **Isolated 1000-player load test** uses disposable local PostgreSQL 18 and a child Node server. The script refuses non-local database hosts and other database names. It never signs into real accounts. It measures WebSocket joins/pings and authenticated HTTP requests in waves of 100, 500, and 1,000 synthetic users. The optional match stage creates six-seat public lobbies and starts games in the same disposable schema; it does not stream actual WebRTC camera/voice data.

```sh
LOAD_TEST_DATABASE_URL=postgres://aqua_ci@127.0.0.1:5432/aqua_ci LOAD_TEST_MATCHES=1 node scripts/load-test.cjs
```

The production instance may have very different CPU, RAM, network, and database quotas. A passing CI run is not a capacity guarantee. Repeat at realistic match/voice traffic on separately provisioned staging infrastructure before opening to thousands of real players.

## Connection pooling and health
The database pool defaults to eight connections; `DB_POOL_MAX` can be set to 2–32 only after checking total connection quotas across services. PostgreSQL statements time out after 15 seconds and pool acquisition after six seconds. Public health JSON is `/health`; the Arabic health view is `/status`. The health probe is briefly shared to avoid hammering PostgreSQL.

## Backups and restore
Do not assume the free Render database has automated backups. Check actual plan/expiry in Render and see https://render.com/docs/postgresql-backups. Do not expose the database URL or export credentials in a public issue or CI log. Use the external DB URL from an authorized local workstation and restrict the backup directory. Ensure enough encrypted storage, retention, and a daily scheduler before enabling automated backups.

Example manual backup with PostgreSQL client tools of the same or newer major version. Set DATABASE_URL securely in the shell environment, not in committed files:
```sh
umask 077
mkdir -p "$HOME/aqua-backups"
pg_dump --format=custom --no-owner --no-acl --file="$HOME/aqua-backups/aqua-$(date -u +%F_%H%M).dump" "$DATABASE_URL"
```
Keep a protected off-server copy. Never commit the dump: it contains private player data. Test recovery into a new **local**, empty test DB, never the production database:
```sh
createdb aqua_restore_test
pg_restore --exit-on-error --no-owner --no-acl --dbname=aqua_restore_test "$HOME/aqua-backups/REPLACE_WITH_DUMP_FILENAME.dump"
psql aqua_restore_test -c 'SELECT count(*) FROM aqua_players;'
psql aqua_restore_test -c 'SELECT count(*) FROM aqua_results;'
```
Verify row counts against the backup, test login with a designated test account without exposing credentials, and check room/game history. Keep restored data private; remove the local copy only after verifying recovery and retention policy.

## Remaining limits
- Single-process authoritative game state: before multiple Node instances, share room routing/state and presence with a coordinated data layer; never simply add replicas.
- Real audio/video WebRTC peer-to-peer and TURN relay bandwidth need separate device/relay testing. CI does not generate media.
- CDN and Sentry require authorized external account configuration. Do not add them or change billing plans without approval.
- Some large leaderboards and friend lists still need coordinated API/UI pagination. The admin, audit, recovery, support, and private-message pages use 20 items per page.
- Search normalization can defeat ordinary B-tree indexes for arbitrary substring matches; inspect PostgreSQL query plans on representative data before introducing a trigram extension.
- User avatars are resized in the client and encoded as WebP where supported, with JPEG compatibility. Server validates the image container and size but does not re-encode it.
- Backups are not enabled or verified against the production database by the load test.
