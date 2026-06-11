import { useEffect, useMemo, useRef, useState } from "react";

export function useTransferStats(transferredBytes, totalBytes, isActive) {
  const startedAt = useRef(null);
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    if (isActive && !startedAt.current) startedAt.current = Date.now();
    if (!isActive) return undefined;

    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, [isActive]);

  return useMemo(() => {
    const elapsedSeconds = startedAt.current ? Math.max((now - startedAt.current) / 1000, 0.1) : 0;
    return {
      speed: elapsedSeconds ? transferredBytes / elapsedSeconds : 0,
      done: totalBytes > 0 && transferredBytes >= totalBytes
    };
  }, [now, totalBytes, transferredBytes]);
}
