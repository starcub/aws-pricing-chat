import type { FilePayload, ChatResponse } from './types';

// Backend base URL — set VITE_API_BASE_URL at build time for S3/ECS deployments.
// Falls back to '' (relative) for local dev where Vite proxies /api → localhost:3001.
const API_BASE = (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? '';

/**
 * MIME types that should be read as UTF-8 text rather than base64.
 */
function isTextMimeType(mimeType: string): boolean {
  if (mimeType.startsWith('text/')) return true;
  return [
    'application/json', 'application/xml', 'application/xhtml+xml',
    'application/javascript', 'application/typescript',
    'application/x-yaml', 'application/yaml', 'application/toml',
    'application/csv', 'application/graphql', 'application/ld+json',
  ].includes(mimeType);
}

/**
 * Read a File as UTF-8 text using FileReader.
 */
function readAsText(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(new Error(`Failed to read file "${file.name}" as text`));
    reader.readAsText(file, 'utf-8');
  });
}

/**
 * Read a File as a base64-encoded string using FileReader.
 * Uses readAsDataURL and strips the `data:<mime>;base64,` prefix.
 */
function readAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = reader.result as string;
      // Strip the "data:<mimeType>;base64," prefix
      const base64 = dataUrl.substring(dataUrl.indexOf(',') + 1);
      resolve(base64);
    };
    reader.onerror = () => reject(new Error(`Failed to read file "${file.name}" as base64`));
    reader.readAsDataURL(file);
  });
}

/**
 * Convert a browser File to a FilePayload, choosing text or base64 encoding
 * based on the file's MIME type.
 */
async function fileToPayload(file: File): Promise<FilePayload> {
  const mimeType = file.type || 'application/octet-stream';
  const data = isTextMimeType(mimeType)
    ? await readAsText(file)
    : await readAsBase64(file);

  return { name: file.name, mimeType, data };
}

/**
 * Send a chat message with optional file attachments to the backend.
 *
 * @param message - The user's text message.
 * @param files   - Zero or more File objects to attach.
 * @param bedrockApiKey - Optional Bedrock API key to use Claude Sonnet 4.6 via Bedrock instead of the default SenseNova model.
 * @returns The assistant's response text.
 * @throws Error with the `error` field from the response body on non-2xx responses.
 */
export async function sendMessage(message: string, files: File[], bedrockApiKey?: string): Promise<string> {
  const attachments: FilePayload[] = await Promise.all(files.map(fileToPayload));

  const requestBody: Record<string, unknown> = {
    message,
    ...(attachments.length > 0 ? { attachments } : {}),
  };
  if (bedrockApiKey) {
    requestBody.bedrockApiKey = bedrockApiKey;
  }

  const response = await fetch(`${API_BASE}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(requestBody),
  });

  if (!response.ok) {
    let errorMessage = `Request failed with status ${response.status}`;
    try {
      const errorBody = await response.json();
      if (errorBody && typeof errorBody.error === 'string') {
        errorMessage = errorBody.error;
      }
    } catch { /* ignore */ }
    throw new Error(errorMessage);
  }

  const data: ChatResponse = await response.json();
  return data.message;
}

export async function resetSession(): Promise<void> {
  await fetch(`${API_BASE}/api/reset`, { method: 'POST' });
}
