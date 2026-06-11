import { CheckCircle2, Loader2, PlugZap, XCircle } from "lucide-react";

const icons = {
  idle: PlugZap,
  connecting: Loader2,
  connected: CheckCircle2,
  error: XCircle
};

export function StatusPill({ state, label }) {
  const Icon = icons[state] || PlugZap;
  return (
    <span className={`status-pill ${state}`}>
      <Icon size={16} className={state === "connecting" ? "spin" : ""} />
      {label}
    </span>
  );
}
