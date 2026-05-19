/**
 * Shared TypeScript types for the AWS Pricing Chat backend.
 * Requirements: 4.1, 3.3
 */

// ---------------------------------------------------------------------------
// Claude API message types
// ---------------------------------------------------------------------------

/** A text content block in a Claude message. */
export interface TextBlock {
  type: 'text';
  text: string;
}

/** A tool-use content block returned by Claude when it wants to call a tool. */
export interface ToolUseBlock {
  type: 'tool_use';
  id: string;
  name: string;
  input: unknown;
}

/** A tool-result content block sent back to Claude after executing a tool. */
export interface ToolResultBlock {
  type: 'tool_result';
  tool_use_id: string;
  content: string;
  is_error?: boolean;
}

/** An image content block (base64-encoded). */
export interface ImageBlock {
  type: 'image';
  mimeType: 'image/jpeg' | 'image/png' | 'image/gif' | 'image/webp';
  data: string; // base64
}

/** A document content block (PDF or other supported doc, base64-encoded). */
export interface DocumentBlock {
  type: 'document';
  mimeType: string;
  name: string;
  data: string; // base64
}

/** Union of all supported content block types. */
export type ContentBlock = TextBlock | ToolUseBlock | ToolResultBlock | ImageBlock | DocumentBlock;

/** A message in the Claude conversation history. */
export type ClaudeMessage =
  | { role: 'user'; content: string | ContentBlock[] }
  | { role: 'assistant'; content: string | ContentBlock[] };

// ---------------------------------------------------------------------------
// HTTP API payload types
// ---------------------------------------------------------------------------

/**
 * A file attachment included in a chat request.
 * `data` is the file content encoded as a base64 string (binary files)
 * or plain UTF-8 text (text files).
 */
export interface FilePayload {
  name: string;
  mimeType: string;
  data: string;
}

/** Request body for POST /api/chat. */
export interface ChatRequest {
  message: string;
  attachments?: FilePayload[];
  bedrockApiKey?: string;
}

/** Successful response body for POST /api/chat. */
export interface ChatResponse {
  message: string;
}

/** Error response body for POST /api/chat. */
export interface ChatErrorResponse {
  error: string;
}
