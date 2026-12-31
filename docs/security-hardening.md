# Security hardening: verification and release checklist

This branch must pass the isolated PostgreSQL and application regression tests
before merging. Existing account data and match rules are preserved. The schema
migration is additive; existing sessions receive an initial last-seen timestamp
on migration, then expire after 24 hours of inactivity or the original absolute
lifetime, whichever is first. Clients must re-authenticate after expiration.

## Owner TOTP (optional until securely enrolled)
- Enroll a random, unique Base32 authenticator secret of at least 160 bits in
  the founder's trusted authenticator app. Keep an offline backup securely.
- Set `OWNER_TOTP_SECRET` **only in Render's private environment settings**.
  Never commit it, send it in messages, add it to the Android package, or log it.
- Check the configured value before deployment; an invalid value fails closed
  on owner login, and enabling it invalidates pre-MFA founder sessions.
- The owner must provide a current six-digit code after their valid password.
  Replayed codes are rejected; existing non-owner accounts do not require MFA.
- Do not enable on production until the founder confirms they have enrolled the
  secret. Use a staging database to verify the flow first.
- Use `APP_ORIGIN` for a future canonical custom HTTPS domain, if required.
  The default in production is the current Render game origin.

## Remaining operations
- Restrict PostgreSQL external access in the Render dashboard; keep DATABASE_URL
  server-only and use the internal DB connection. Verify TLS and database roles
  with the provider, including backup/restore. This repository does not establish
  those infrastructure settings.
- Protect main in GitHub with required successful CI and review before merging.
  Confirm the owner retains access. Do not enable a required check that has not
  yet been established.
- Inspect dependency audit output; update only affected dependencies after
  testing compatibility. Never blindly use npm audit fix --force.
- Verify CSP, login, room list, audio and cameras on an actual Android device.
  The CSP intentionally permits the existing Google Fonts and inline styles but
  hashes trusted inline scripts and disallows inline event-handler attributes.
- Admission is bounded at 2,400 concurrent game/voice connections, 240 per
  source IP, 4 per account, 100 pending authorizations, and 360 attempts per
  source IP per minute. This leaves space for 1,000 users with two sockets
  each without promising that the hosting plan can sustain that load. The
  isolated load harness uses distributed loopback IPs and bounded batches,
  not exceptions to production limits. Large shared networks can hit the IP
  limit; monitor rejected connections and actual host capacity.
- WebRTC signaling limits and session checks are server-side, but this is still
  peer-to-peer media. Strict enforcement against a modified client needs a
  server-controlled media relay/SFU; do not claim P2P media is fully enforceable.
- Avatar dimensions are checked from container headers; full image decoding and
  re-encoding at upload is a later defense-in-depth improvement.
