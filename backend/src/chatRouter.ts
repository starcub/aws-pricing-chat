/**
 * chatRouter — POST /api/chat
 *
 * Accepts a JSON payload with a user message and optional file attachments,
 * builds the appropriate Claude content blocks, appends the user message to
 * the session, runs the Claude orchestration loop, appends the assistant
 * response, and returns the final text to the caller.
 *
 * Requirements: 4.1, 4.2, 4.3, 4.4, 4.5, 3.4
 */

import { Router } from 'express';
import { sessionStore } from './SessionStore';
import { run } from './claudeOrchestrator';
import type { ChatRequest, ContentBlock, FilePayload, ImageBlock, DocumentBlock } from './types';

export const chatRouter = Router();

/**
 * Build a ContentBlock for a single file attachment based on its MIME type.
 *
 * - image/jpeg, image/png, image/gif, image/webp → ImageBlock
 * - application/pdf, application/vnd.ms-excel, etc.  → DocumentBlock
 * - everything else (text, csv, json, yaml…)          → TextBlock
 */
function attachmentToContentBlock(attachment: FilePayload): ContentBlock {
  const { name, mimeType, data } = attachment;

  const supportedImageTypes = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'];
  if (supportedImageTypes.includes(mimeType)) {
    return {
      type: 'image',
      mimeType: mimeType as ImageBlock['mimeType'],
      data,
    } satisfies ImageBlock;
  }

  // PDFs and spreadsheets → document block
  const docTypes = [
    'application/pdf',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.ms-powerpoint',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  ];
  if (docTypes.includes(mimeType)) {
    return {
      type: 'document',
      mimeType,
      name,
      data,
    } satisfies DocumentBlock;
  }

  // Fallback: treat as plain text (covers .txt, .md, .json, .yaml, .csv, .tf, etc.)
  return { type: 'text', text: `File: ${name}\n\n${data}` };
}

/**
 * POST /api/chat
 *
 * Request body: { message: string, attachments?: FilePayload[] }
 * Success response (200): { message: string }
 * Error response (400): { error: string }
 *
 * Requirements: 4.1, 4.2, 4.3, 4.4, 4.5
 */
chatRouter.post('/', async (req, res) => {
  const { message, attachments = [], bedrockApiKey } = req.body as ChatRequest;

  // Build the user content block array: text block first, then attachment blocks.
  const textBlock: ContentBlock = { type: 'text', text: message };
  const attachmentBlocks: ContentBlock[] = attachments.map(attachmentToContentBlock);
  const userContent: ContentBlock[] = [textBlock, ...attachmentBlocks];

  // Append the user message to the session history.
  // Requirement 4.3: backend SHALL maintain full conversation history and append each new user message.
  sessionStore.append({ role: 'user', content: userContent });

  try {
    // Run the Claude orchestration loop with the full conversation history.
    // Requirement 4.2: backend SHALL forward conversation history and file content to Claude API.
    const assistantText = await run(sessionStore.getAll(), bedrockApiKey);

    // Append the assistant response to the session history.
    // Requirement 4.3: backend SHALL append each assistant response to the history.
    sessionStore.append({ role: 'assistant', content: assistantText });

    // Requirement 4.4: return the final natural-language response to the Chat UI.
    res.json({ message: assistantText });
  } catch (err: unknown) {
    // Requirement 4.5: if the Claude API returns an error, return an HTTP error response.
    const errorMessage = err instanceof Error ? err.message : String(err);
    console.error(`[chatRouter] Error (provider: ${bedrockApiKey ? 'Bedrock' : process.env.DEFAULT_AI_PROVIDER ?? 'SenseNova'}):`, errorMessage);

    // Explicitly echo the CORS header on error responses. The cors() middleware
    // runs before the route handler but async errors can bypass its header-setting
    // logic, causing Cloudflare 400s to reach the browser without CORS headers.
    const origin = req.headers.origin;
    if (origin) {
      res.set('Access-Control-Allow-Origin', origin);
      res.set('Vary', 'Origin');
    }

    res.status(400).json({ error: errorMessage });
  }
});
