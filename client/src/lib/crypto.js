const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

function toBase64Url(bytes) {
  const binary = String.fromCharCode(...bytes);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

function fromBase64Url(value) {
  const padded = value.replaceAll("-", "+").replaceAll("_", "/").padEnd(Math.ceil(value.length / 4) * 4, "=");
  const binary = atob(padded);
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

export async function createShareKey() {
  const key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, true, ["encrypt", "decrypt"]);
  const raw = new Uint8Array(await crypto.subtle.exportKey("raw", key));
  return toBase64Url(raw);
}

export async function importShareKey(encodedKey) {
  return crypto.subtle.importKey("raw", fromBase64Url(encodedKey), { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
}

export async function encryptChunk(key, chunk, chunkIndex) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const additionalData = textEncoder.encode(String(chunkIndex));
  const encrypted = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData }, key, chunk);
  return { iv: [...iv], bytes: encrypted };
}

export async function decryptChunk(key, encryptedChunk, iv, chunkIndex) {
  const additionalData = textEncoder.encode(String(chunkIndex));
  return crypto.subtle.decrypt({ name: "AES-GCM", iv: new Uint8Array(iv), additionalData }, key, encryptedChunk);
}

export async function sha256(buffer) {
  const digest = await crypto.subtle.digest("SHA-256", buffer);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function readJsonMessage(data) {
  if (typeof data !== "string") return null;
  try {
    return JSON.parse(data);
  } catch {
    return null;
  }
}

export function decodeText(data) {
  return textDecoder.decode(data);
}
