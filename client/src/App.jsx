import { useEffect, useMemo, useRef, useState } from "react";
import { io } from "socket.io-client";
import { Copy, FileCheck2, Link2, ShieldCheck } from "lucide-react";
import { DropZone } from "./components/DropZone.jsx";
import { Metric } from "./components/Metric.jsx";
import { ProgressBar } from "./components/ProgressBar.jsx";
import { StatusPill } from "./components/StatusPill.jsx";
import { createShareKey, decryptChunk, encryptChunk, importShareKey, readJsonMessage, sha256 } from "./lib/crypto.js";
import { createFileMeta, sliceChunk, triggerDownload, waitForBufferedAmount } from "./lib/fileTransfer.js";
import { formatBytes, formatSpeed, percent } from "./lib/format.js";
import { buildInviteUrl, createRoomId, getKeyFromHash, getRoomIdFromPath } from "./lib/room.js";
import { acceptAnswer, acceptOffer, addIceCandidate, createPeerConnection, makeOffer } from "./lib/webrtc.js";
import { useTransferStats } from "./hooks/useTransferStats.js";

const SIGNALING_URL = import.meta.env.VITE_SIGNALING_URL || "http://localhost:4000";

export default function App() {
  const initialRoomId = useMemo(() => getRoomIdFromPath() || createRoomId(), []);
  const initialRole = useMemo(() => (getRoomIdFromPath() ? "receiver" : "sender"), []);
  const [role] = useState(initialRole);
  const [roomId] = useState(initialRoomId);
  const [shareKey, setShareKey] = useState(getKeyFromHash());
  const [inviteUrl, setInviteUrl] = useState("");
  const [file, setFile] = useState(null);
  const [fileMeta, setFileMeta] = useState(null);
  const [status, setStatus] = useState("idle");
  const [statusText, setStatusText] = useState("Preparing room");
  const [error, setError] = useState("");
  const [peers, setPeers] = useState([]);
  const [transferredBytes, setTransferredBytes] = useState(0);
  const [receivedBytes, setReceivedBytes] = useState(0);
  const [verifiedChunks, setVerifiedChunks] = useState(0);
  const [hashState, setHashState] = useState("Waiting");

  const socketRef = useRef(null);
  const peerRef = useRef(null);
  const channelRef = useRef(null);
  const cryptoKeyRef = useRef(null);
  const fileRef = useRef(null);
  const incomingRef = useRef({ meta: null, chunks: [], hashes: [], bytes: 0 });
  const ackWaitersRef = useRef(new Map());
  const sendingRef = useRef(false);
  const stats = useTransferStats(Math.max(transferredBytes, receivedBytes), fileMeta?.size || incomingRef.current.meta?.size || 0, status === "connected");

  useEffect(() => {
    fileRef.current = file;
    if (file) setFileMeta(createFileMeta(file, roomId));
  }, [file, roomId]);

  useEffect(() => {
    let cancelled = false;

    async function prepareKey() {
      try {
        const encoded = shareKey || (await createShareKey());
        const key = await importShareKey(encoded);
        if (cancelled) return;
        cryptoKeyRef.current = key;
        setShareKey(encoded);
        setInviteUrl(buildInviteUrl(roomId, encoded));
      } catch {
        setError("The invite key in the URL is invalid. Ask the sender for a fresh link.");
        setStatus("error");
      }
    }

    prepareKey();
    return () => {
      cancelled = true;
    };
  }, [roomId, shareKey]);

  useEffect(() => {
    const socket = io(SIGNALING_URL, { transports: ["websocket", "polling"] });
    const peer = createPeerConnection();
    socketRef.current = socket;
    peerRef.current = peer;

    peer.onicecandidate = (event) => {
      if (event.candidate) {
        socket.emit("signal", { roomId, payload: { type: "ice-candidate", candidate: event.candidate } });
      }
    };

    peer.onconnectionstatechange = () => {
      const state = peer.connectionState;
      if (state === "connected") {
        setStatus("connected");
        setStatusText("Peer connection active");
      }
      if (["failed", "disconnected", "closed"].includes(state)) {
        setStatus(state === "failed" ? "error" : "idle");
        setStatusText("Peer disconnected");
      }
    };

    if (role === "sender") {
      const channel = peer.createDataChannel("file", { ordered: true });
      wireDataChannel(channel);
    } else {
      peer.ondatachannel = (event) => wireDataChannel(event.channel);
    }

    socket.on("connect", () => {
      setStatus("connecting");
      setStatusText("Joining signaling room");
      socket.emit("join-room", { roomId, role }, async (response) => {
        if (!response?.ok) {
          setError(response?.error || "Unable to join room.");
          setStatus("error");
          return;
        }
        setPeers(response.peers || []);
        setStatusText(role === "sender" ? "Waiting for receiver" : "Waiting for sender");
      });
    });

    socket.on("room-peers", setPeers);
    socket.on("peer-left", () => {
      setStatus("idle");
      setStatusText("The other peer disconnected");
    });

    socket.on("peer-joined", async ({ peer: joinedPeer }) => {
      if (role !== "sender" || joinedPeer.role !== "receiver") return;
      setStatus("connecting");
      setStatusText("Creating WebRTC offer");
      const offer = await makeOffer(peer);
      socket.emit("signal", { roomId, targetId: joinedPeer.id, payload: { type: "offer", sdp: offer } });
    });

    socket.on("signal", async ({ from, payload }) => {
      try {
        if (payload.type === "offer" && role === "receiver") {
          setStatus("connecting");
          setStatusText("Answering sender offer");
          const answer = await acceptOffer(peer, payload.sdp);
          socket.emit("signal", { roomId, targetId: from, payload: { type: "answer", sdp: answer } });
        }
        if (payload.type === "answer" && role === "sender") {
          await acceptAnswer(peer, payload.sdp);
        }
        if (payload.type === "ice-candidate") {
          await addIceCandidate(peer, payload.candidate);
        }
      } catch (signalError) {
        setError(signalError.message || "Signaling failed.");
        setStatus("error");
      }
    });

    return () => {
      socket.emit("leave-room");
      socket.disconnect();
      channelRef.current?.close();
      peer.close();
    };
  }, [role, roomId]);

  function wireDataChannel(channel) {
    channel.binaryType = "arraybuffer";
    channelRef.current = channel;

    channel.onopen = () => {
      setStatus("connected");
      setStatusText(role === "sender" ? "Receiver connected" : "Sender connected");
    };

    channel.onclose = () => {
      setStatus("idle");
      setStatusText("Data channel closed");
    };

    channel.onerror = () => {
      setStatus("error");
      setError("The data channel reported an error.");
    };

    channel.onmessage = async (event) => {
      const message = readJsonMessage(event.data);
      if (message) {
        await handleControlMessage(message);
        return;
      }
      await handleBinaryChunk(event.data);
    };
  }

  async function handleControlMessage(message) {
    if (message.type === "ack") {
      const waiter = ackWaitersRef.current.get(message.index);
      if (waiter) {
        ackWaitersRef.current.delete(message.index);
        waiter.resolve();
      }
    }

    if (message.type === "abort") {
      for (const waiter of ackWaitersRef.current.values()) {
        waiter.reject(new Error(message.reason || "Receiver aborted the transfer."));
      }
      ackWaitersRef.current.clear();
      sendingRef.current = false;
      setStatus("error");
      setError(message.reason || "Receiver aborted the transfer.");
    }

    if (message.type === "meta") {
      incomingRef.current = { meta: message.meta, chunks: [], hashes: [], bytes: 0 };
      setFileMeta(message.meta);
      setReceivedBytes(0);
      setVerifiedChunks(0);
      setHashState("Receiving");
    }

    if (message.type === "chunk-info") {
      incomingRef.current.hashes[message.index] = message.hash;
      incomingRef.current.pending = message;
    }

    if (message.type === "complete") {
      const incoming = incomingRef.current;
      if (incoming.bytes !== incoming.meta.size || incoming.chunks.length !== incoming.meta.totalChunks) {
        setHashState("Waiting for chunks");
        setError("Transfer finalization arrived before every chunk was verified. Please retry.");
        setStatus("error");
        return;
      }

      const blob = new Blob(incoming.chunks, { type: incoming.meta.type });
      const finalHash = await sha256(await blob.arrayBuffer());

      if (finalHash !== message.fileHash) {
        setHashState("Final hash mismatch");
        setError("The final SHA-256 check failed. Transfer was not downloaded.");
        setStatus("error");
        return;
      }

      setHashState("Verified");
      triggerDownload(blob, incoming.meta.name);
    }
  }

  function waitForAck(index, timeoutMs = 15000) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        ackWaitersRef.current.delete(index);
        reject(new Error(`Receiver did not verify chunk ${index + 1} in time.`));
      }, timeoutMs);

      ackWaitersRef.current.set(index, {
        resolve: () => {
          clearTimeout(timer);
          resolve();
        },
        reject: (error) => {
          clearTimeout(timer);
          reject(error);
        }
      });
    });
  }

  async function handleBinaryChunk(data) {
    const pending = incomingRef.current.pending;
    if (!pending || !cryptoKeyRef.current) return;

    try {
      const decrypted = await decryptChunk(cryptoKeyRef.current, data, pending.iv, pending.index);
      const digest = await sha256(decrypted);

      if (digest !== pending.hash) {
        setHashState(`Chunk ${pending.index + 1} failed`);
        setError("A chunk hash did not match. Transfer stopped to avoid corrupt output.");
        channelRef.current?.send(JSON.stringify({ type: "abort", reason: "Hash verification failed" }));
        return;
      }

      incomingRef.current.chunks[pending.index] = decrypted;
      incomingRef.current.bytes += decrypted.byteLength;
      incomingRef.current.pending = null;

      setReceivedBytes(incomingRef.current.bytes);
      setVerifiedChunks((count) => count + 1);

      channelRef.current?.send(JSON.stringify({ type: "ack", index: pending.index }));
    } catch {
      setError("Unable to decrypt an incoming chunk. Check that the URL key matches the sender.");
      setStatus("error");
    }
  }

  async function startTransfer() {
    const channel = channelRef.current;
    if (!fileRef.current || !fileMeta || !cryptoKeyRef.current || channel?.readyState !== "open" || sendingRef.current) return;

    sendingRef.current = true;
    setTransferredBytes(0);
    setHashState("Hashing and sending");
    channel.send(JSON.stringify({ type: "meta", meta: fileMeta }));

    const chunkHashes = [];

    try {
      for (let index = 0; index < fileMeta.totalChunks; index += 1) {
        const plain = await sliceChunk(fileRef.current, index, fileMeta.chunkSize);
        const hash = await sha256(plain);
        const encrypted = await encryptChunk(cryptoKeyRef.current, plain, index);
        chunkHashes[index] = hash;

        const ackPromise = waitForAck(index);
        channel.send(JSON.stringify({ type: "chunk-info", index, hash, iv: encrypted.iv }));
        channel.send(encrypted.bytes);

        await waitForBufferedAmount(channel);
        await ackPromise;

        setTransferredBytes((bytes) => bytes + plain.byteLength);
        setVerifiedChunks(index + 1);
      }

      const fileHash = await sha256(await fileRef.current.arrayBuffer());
      channel.send(JSON.stringify({ type: "complete", fileHash, chunkHashes }));
      setHashState("Verified");
    } catch (transferError) {
      setStatus("error");
      setHashState("Transfer stopped");
      setError(transferError.message || "Transfer failed before verification completed.");
    } finally {
      sendingRef.current = false;
    }
  }

  const totalBytes = fileMeta?.size || 0;
  const activeBytes = role === "sender" ? transferredBytes : receivedBytes;
  const progressValue = percent(activeBytes, totalBytes);
  const connected = status === "connected";

  return (
      <main className="app-shell">
        <section className="workspace">
          <div className="topbar">
            <div>
              <p className="eyebrow">P2P Web Share</p>
              <h1>Direct browser-to-browser file transfer</h1>
            </div>
            <StatusPill state={status} label={statusText} />
          </div>

          <div className="transfer-layout">
            <section className="panel primary-panel">
              <div className="mode-row">
                <span className={role === "sender" ? "mode active" : "mode"}>Sender</span>
                <span className={role === "receiver" ? "mode active" : "mode"}>Receiver</span>
              </div>

              {role === "sender" ? (
                  <>
                    <DropZone
                        file={file}
                        disabled={false}
                        onFile={(nextFile, nextError) => {
                          setFile(nextFile);
                          setError(nextError);
                        }}
                    />

                    <div className="invite-box">
                      <Link2 size={18} />
                      <input value={inviteUrl} readOnly aria-label="Invite link" />
                      <button type="button" onClick={() => navigator.clipboard.writeText(inviteUrl)} title="Copy invite link">
                        <Copy size={18} />
                      </button>
                    </div>

                    <button className="action-button" type="button" disabled={!file || !connected} onClick={startTransfer}>
                      <FileCheck2 size={19} />
                      Send encrypted file
                    </button>
                  </>
              ) : (
                  <div className="receiver-state">
                    <ShieldCheck size={42} />
                    <h2>Ready to receive</h2>
                    <p>The file is streamed over the WebRTC data channel, decrypted in this browser, verified, and downloaded automatically.</p>
                  </div>
              )}
            </section>

            <aside className="panel">
              <h2>Transfer Monitor</h2>
              <ProgressBar value={progressValue} />

              <div className="metrics-grid">
                <Metric label="Progress" value={`${progressValue}%`} />
                <Metric label="Speed" value={formatSpeed(stats.speed)} />
                <Metric label="Size" value={formatBytes(totalBytes)} />
                <Metric label="Chunks" value={`${verifiedChunks}/${fileMeta?.totalChunks || 0}`} />
              </div>

              <div className="event-list">
                <div><span>Room</span><strong>{roomId}</strong></div>
                <div><span>Peers</span><strong>{peers.length}/2</strong></div>
                <div><span>SHA-256</span><strong>{hashState}</strong></div>
                <div><span>Encryption</span><strong>AES-GCM URL key</strong></div>
              </div>

              {error && <p className="error">{error}</p>}
            </aside>
          </div>
        </section>
      </main>
  );
}