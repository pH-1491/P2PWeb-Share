export const CHUNK_SIZE = 64 * 1024;

export function createFileMeta(file, roomId) {
  return {
    id: `${roomId}-${file.name}-${file.size}-${file.lastModified}`,
    name: file.name,
    type: file.type || "application/octet-stream",
    size: file.size,
    chunkSize: CHUNK_SIZE,
    totalChunks: Math.ceil(file.size / CHUNK_SIZE),
    lastModified: file.lastModified
  };
}

export function sliceChunk(file, index, chunkSize = CHUNK_SIZE) {
  const start = index * chunkSize;
  const end = Math.min(start + chunkSize, file.size);
  return file.slice(start, end).arrayBuffer();
}

export function triggerDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function waitForBufferedAmount(channel, lowWaterMark = 512 * 1024) {
  if (channel.bufferedAmount <= lowWaterMark) return Promise.resolve();

  return new Promise((resolve) => {
    channel.bufferedAmountLowThreshold = lowWaterMark;
    channel.onbufferedamountlow = () => {
      channel.onbufferedamountlow = null;
      resolve();
    };
  });
}
