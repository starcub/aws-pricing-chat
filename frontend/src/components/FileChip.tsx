interface FileChipProps {
  file: File;
  onRemove: () => void;
}

export function FileChip({ file, onRemove }: FileChipProps) {
  return (
    <div className="file-chip">
      <span className="file-chip__name">{file.name}</span>
      <button
        type="button"
        className="file-chip__remove"
        onClick={onRemove}
        aria-label={`Remove ${file.name}`}
      >
        ×
      </button>
    </div>
  );
}
