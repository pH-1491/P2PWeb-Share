export function ProgressBar({ value }) {
  return (
    <div className="progress" aria-label="Transfer progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow={value}>
      <div style={{ width: `${value}%` }} />
    </div>
  );
}
