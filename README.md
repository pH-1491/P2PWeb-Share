# P2P Web Share

Direct browser-to-browser file transfer built for MARS Open Projects 2026, Web Development Problem Statement 2.

## Features

- Drag-and-drop share room creation with a generated invite link.
- Node.js, Express, and Socket.io signaling server for the WebRTC handshake only.
- Direct 1-to-1 WebRTC data-channel transfer; the server never receives file bytes.
- AES-GCM chunk encryption in the browser, with the key carried only in the URL hash.
- SHA-256 chunk verification and final file hash verification before download.
- Live progress, speed, chunk count, connection status, and disconnect feedback.
- Auto-download after successful receiver-side reassembly.

## Architecture

```mermaid
flowchart LR
  Sender["Sender browser"] -- "Socket.io offer / ICE" --> Signaling["Node signaling server"]
  Receiver["Receiver browser"] -- "Socket.io answer / ICE" --> Signaling
  Sender -- "Encrypted chunks over WebRTC data channel" --> Receiver
  Sender -. "URL hash carries AES key" .-> Receiver
```

## Project Structure

- `server/src/index.js` - Socket.io room management and signaling relay.
- `client/src/lib` - WebRTC, crypto, room, formatting, and file-transfer helpers.
- `client/src/components` - Reusable UI controls.
- `client/src/App.jsx` - Application orchestration and transfer flow.

## Setup

```bash
npm run install:all
npm run dev
```

Open `http://localhost:5173`. Choose a file as the sender, copy the generated invite link, and open it in another browser window or device.

The signaling server runs on `http://localhost:4000`. For deployment, set `CLIENT_ORIGIN` on the server and `VITE_SIGNALING_URL` on the client.
