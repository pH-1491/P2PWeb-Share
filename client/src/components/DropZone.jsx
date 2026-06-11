import { UploadCloud } from "lucide-react";

const MAX_FILE_SIZE = 50 * 1024 * 1024;

export function DropZone({ file, onFile, disabled }) {
  function handleFile(candidate) {
    if (!candidate) return;
    if (candidate.size > MAX_FILE_SIZE) {
      onFile(null, "Please choose a file smaller than 50 MB for the MVP transfer mode.");
      return;
    }
    onFile(candidate, "");
  }

  return (
    <label
      className={`drop-zone ${disabled ? "is-disabled" : ""}`}
      onDragOver={(event) => event.preventDefault()}
      onDrop={(event) => {
        event.preventDefault();
        if (!disabled) handleFile(event.dataTransfer.files?.[0]);
      }}
    >
      <input
        type="file"
        disabled={disabled}
        onChange={(event) => handleFile(event.target.files?.[0])}
      />
      <UploadCloud size={34} />
      <span>{file ? file.name : "Drop a file or click to choose"}</span>
      <small>Encrypted browser-to-browser transfer, up to 50 MB</small>
    </label>
  );
}
