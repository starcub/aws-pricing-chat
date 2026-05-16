import { useRef, useState } from 'react';
import { FileChip } from './FileChip';

const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB

interface InputBarProps {
  onSubmit: (message: string, files: File[]) => void;
  isLoading: boolean;
  value?: string;
  onChangeText?: (text: string) => void;
}

export function InputBar({ onSubmit, isLoading, value, onChangeText }: InputBarProps) {
  const [internalText, setInternalText] = useState('');
  const text = value !== undefined ? value : internalText;
  function setText(t: string) {
    if (onChangeText) onChangeText(t);
    else setInternalText(t);
  }
  const [attachments, setAttachments] = useState<File[]>([]);
  const [fileError, setFileError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  function handleFilesSelected(e: React.ChangeEvent<HTMLInputElement>) {
    const selected = Array.from(e.target.files ?? []);
    const oversized = selected.filter((f) => f.size > MAX_FILE_SIZE_BYTES);
    const valid = selected.filter((f) => f.size <= MAX_FILE_SIZE_BYTES);

    if (oversized.length > 0) {
      const names = oversized.map((f) => f.name).join(', ');
      setFileError(
        `${oversized.length === 1 ? 'File' : 'Files'} exceed 10 MB and were not added: ${names}`
      );
    } else {
      setFileError(null);
    }

    if (valid.length > 0) {
      setAttachments((prev) => [...prev, ...valid]);
    }

    // Reset the file input so the same file can be re-selected after removal
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  }

  function handleRemoveAttachment(index: number) {
    setAttachments((prev) => prev.filter((_, i) => i !== index));
  }

  function handleSubmit() {
    const trimmed = text.trim();
    if (!trimmed && attachments.length === 0) {
      return;
    }
    onSubmit(trimmed, attachments);
    setText('');
    setAttachments([]);
    setFileError(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    // Submit on Enter without Shift
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSubmit();
    }
  }

  return (
    <div className="input-bar">
      {attachments.length > 0 && (
        <div className="input-bar__chips">
          {attachments.map((file, index) => (
            <FileChip
              key={`${file.name}-${index}`}
              file={file}
              onRemove={() => handleRemoveAttachment(index)}
            />
          ))}
        </div>
      )}

      {fileError && (
        <p className="input-bar__file-error" role="alert">
          {fileError}
        </p>
      )}

      <div className="input-bar__row">
        <textarea
          className="input-bar__textarea"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={handleKeyDown}
          disabled={isLoading}
          placeholder="Describe your architecture, attach a diagram or ask a pricing question…"
          rows={2}
          aria-label="Message input"
        />

        <div className="input-bar__actions">
          <label className="input-bar__attach-label" aria-label="Attach files">
            📎
            <input
              ref={fileInputRef}
              type="file"
              multiple
              className="input-bar__file-input"
              onChange={handleFilesSelected}
              disabled={isLoading}
              aria-label="Attach files"
            />
          </label>

          <button
            type="button"
            className="input-bar__send"
            onClick={handleSubmit}
            disabled={isLoading}
            aria-label="Send message"
          >
            {isLoading ? '⏳' : '↑'} {isLoading ? 'Thinking…' : 'Send'}
          </button>
        </div>
      </div>
      <p className="input-bar__hint">Enter to send · Shift+Enter for new line · 📎 attach diagrams, PDFs, spreadsheets</p>
    </div>
  );
}
