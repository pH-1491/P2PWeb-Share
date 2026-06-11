export function createRoomId() {
  const bytes = crypto.getRandomValues(new Uint8Array(9));
  return [...bytes].map((byte) => byte.toString(36).padStart(2, "0")).join("").slice(0, 12);
}

export function getRoomIdFromPath() {
  const match = window.location.pathname.match(/^\/room\/([^/]+)$/);
  return match?.[1] || "";
}

export function buildInviteUrl(roomId, key) {
  const url = new URL(`/room/${roomId}`, window.location.origin);
  url.hash = `key=${encodeURIComponent(key)}`;
  return url.toString();
}

export function getKeyFromHash() {
  const hash = new URLSearchParams(window.location.hash.replace(/^#/, ""));
  return hash.get("key") || "";
}
