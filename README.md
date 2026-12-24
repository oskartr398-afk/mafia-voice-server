# Mafia Aqua 2027

A responsive Arabic Mafia party game with live rooms over WebSockets.

## Run locally

\`\`\`bash
npm install
npm start
\`\`\`

Open http://localhost:3000. For Render, use **Build Command** \`npm install\` and **Start Command** \`npm start\`. The service serves the game UI and WebSocket endpoint from the same origin.

## Gameplay

- 4–6 players: 1 Mafia, Doctor, and Citizens; Detective joins from 6 players.
- 7–9 players: 2 Mafia, Doctor, Detective, and Citizens.
- 10–12 players: 3 Mafia, Doctor, Detective, and Citizens.
- Night: Mafia choose a victim, Doctor protects one player, Detective privately investigates one player.
- Day: players discuss and vote. A tie eliminates nobody.
- Town wins when all Mafia are eliminated. Mafia win when Mafia equal or outnumber the other living players.

## Notes

- Room state is currently held in server memory. Restarting the Render service clears active rooms.
- This version includes live room sync, role assignment, night actions, voting, chat, host controls, and a responsive Aqua interface.
- Voice/WebRTC is not yet implemented; the existing mic indicator should not be treated as live voice chat.
- For production use, add persistent storage, rate limits, authentication/reconnection tokens, and TURN infrastructure for reliable voice.
