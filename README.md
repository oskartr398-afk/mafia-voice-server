# Mafia Aqua 2027

A responsive Arabic Mafia party game with live rooms over WebSockets.

## Run locally

\`\`\`bash
npm install
npm start
\`\`\`

Open http://localhost:3000 with Node.js 22 or newer. Set `DATABASE_URL` to a PostgreSQL connection string to enable accounts, friends, private messages and durable rooms. Without it the server supports local guest games. On Render use `npm ci` and `npm start`. The server initializes its tables before accepting connections. The game and its API share a single HTTPS origin.

To test the persistence paths, set `MAFIA_TEST_DATABASE_URL` to a test database on which the test user may create schemas, then run `npm test`. The suite creates and removes its own schema.

## Gameplay

- 6 players: 1 Mafia, Doctor, and Citizens; Detective joins from 6 players.
- 7–9 players: 2 Mafia, Doctor, Detective, and Citizens.
- 10–12 players: 3 Mafia, Doctor, Detective, and Citizens.
- Night: Mafia choose a victim, Doctor protects one player, Detective privately investigates one player.
- Day: players discuss and vote. A tie eliminates nobody.
- Town wins when all Mafia are eliminated. Mafia win when Mafia equal or outnumber the other living players.

## Accounts and rooms

- Register with a display name and a password. Use your name or permanent player ID to sign in from another device. Registering a guest account on the same device keeps its ID and server-earned progress.
- Search by the full ID, accept a friend request, then open a private conversation. Only the two friends can read their messages.
- Rooms, chat inside a room, secret roles and round outcomes are saved in PostgreSQL. Empty rooms close when everyone leaves explicitly. Disconnected rooms can be resumed for six hours. When everyone disconnects the phase timer pauses until a player returns.
- The server awards 50 XP for a win and 15 XP for a loss. Old device-only totals are shown separately in the player profile.
- Room voice and camera use WebRTC. The game server handles signaling and hosts the public lobby.

## Android app builds (APK + Google Play AAB)

The repository includes a Capacitor Android wrapper with application ID `com.mafiaaqua.game`. The Android app opens the live HTTPS game at `https://mafia-voice-server.onrender.com`, so the game and WebSocket server continue to be hosted by the existing Render service.

### Build an installable APK

1. Open the repository's **Actions** tab.
2. Select **Build MAFIA AQUA for Android** and choose **Run workflow**, or push a change to the configured main-branch paths.
3. Download the `MAFIA-AQUA-Android-APK` artifact from the completed run and extract `app-debug.apk`.
4. Transfer the APK to the Android phone and install it. Android may ask you to allow installation from that source.

The debug APK is signed with Android's debug key and is for direct testing, not Google Play publishing.

### Produce a Play Store AAB and signed release APK

A Google Play upload must be signed with the app's own upload key. Do not use the debug key. Create and safely back up an upload keystore, then add these four GitHub Actions repository secrets under **Settings → Secrets and variables → Actions**:

- `ANDROID_KEYSTORE_BASE64`: Base64-encoded keystore file.
- `ANDROID_KEYSTORE_PASSWORD`: keystore password.
- `ANDROID_KEY_ALIAS`: key alias.
- `ANDROID_KEY_PASSWORD`: key password.

After adding the secrets, run **Build MAFIA AQUA for Android** again. The workflow will publish a `MAFIA-AQUA-Play-Release` artifact containing the signed release APK and `app-release.aab`. Upload the AAB to Google Play Console. Keep the keystore and passwords backed up securely; future updates must use the same upload key unless you complete Google's upload-key reset process.

The first Play Console release still needs the store listing, privacy policy, app access details, content rating, data safety form, target audience declarations, and any required testing track. The workflow builds the binaries; it does not submit an app to Google Play automatically.

### Android build configuration

- App name: **MAFIA AQUA**
- Application ID: `com.mafiaaqua.game`
- HTTPS origin: `mafia-voice-server.onrender.com`
- Camera and microphone Android manifest permissions are declared for the game's media features. Verify the runtime permission prompts and WebRTC behavior on physical devices before publishing.
- Android platform files are generated reproducibly by Capacitor in CI; they are not checked into the web server source tree.
