# Implementation Plan: AWS Pricing Chat

## Overview

Build a two-tier web application: a React + Vite TypeScript SPA for the chat UI, and a Node.js/Express backend that orchestrates Claude API calls with MCP tool routing. The implementation proceeds from shared types → backend core → MCP integration → frontend → wiring.

## Tasks

- [x] 1. Set up project structure and shared types
  - [x] 1.1 Initialise backend package with TypeScript
    - Create `backend/` directory with `package.json`, `tsconfig.json`
    - Install dependencies: `express`, `cors`, `@anthropic-ai/sdk`, `@modelcontextprotocol/sdk`, `dotenv`, `tsx`
    - Install dev dependencies: `typescript`, `@types/express`, `@types/cors`, `@types/node`
    - Add `dev` script: `tsx watch src/server.ts` and `build` script: `tsc`
    - _Requirements: 4.1, 9.3_

  - [x] 1.2 Initialise frontend package with Vite + React + TypeScript
    - Scaffold `frontend/` using `npm create vite@latest` template `react-ts`
    - Verify `vite.config.ts` exists with default React plugin
    - _Requirements: 2.1_

  - [x] 1.3 Define shared TypeScript types in `backend/src/types.ts`
    - Define `ClaudeMessage`, `ContentBlock` (text, tool_use, tool_result) union types
    - Define `ChatRequest` (`message: string`, `attachments?: FilePayload[]`) and `ChatResponse` (`message: string`) / error shape
    - Define `FilePayload` (`name`, `mimeType`, `data: string`)
    - _Requirements: 4.1, 3.3_

  - [x] 1.4 Define frontend TypeScript types in `frontend/src/types.ts`
    - Define `Message` (`id`, `role`, `content`, `isError?`, `attachments?`)
    - Define `AttachmentMeta`, `ChatRequest`, `FilePayload`, `ChatResponse`
    - _Requirements: 1.1, 1.3, 1.5_

- [x] 2. Implement backend session and orchestration core
  - [x] 2.1 Implement `SessionStore.ts`
    - Singleton with `messages: ClaudeMessage[]` array
    - Expose `append(msg)`, `getAll()`, `clear()` methods
    - Ensure `clear()` resets the internal array to `[]`
    - _Requirements: 4.3, 8.1, 8.3, 8.4_

- [x] 3. Implement MCP server lifecycle management
  - [x] 3.1 Implement `MCPManager.ts` — server spawning and tool discovery
    - Import `Client` and `StdioClientTransport` from `@modelcontextprotocol/sdk`
    - Spawn `aws-pricing-calculator-mcp-server` and `aws-pricing-mcp-server` via `npx`
    - Call `listTools()` on each client at startup; cache results
    - Build `toolRoutes: Map<string, Client>` mapping tool name → owning client
    - Expose `getToolDefinitions(): Tool[]` returning merged list in Anthropic tool format
    - _Requirements: 5.1, 5.2, 5.3, 6.1_

  - [x] 3.2 Implement `MCPManager.ts` — tool execution and error handling
    - Implement `executeToolCalls(contentBlocks: ContentBlock[]): Promise<ContentBlock[]>`
    - For each `tool_use` block: look up client in `toolRoutes`, call `client.callTool()`
    - If tool name not found: return `tool_result` with `is_error: true`
    - If tool call throws: return `tool_result` with error message and `is_error: true`
    - _Requirements: 6.2, 6.5_

  - [x] 3.3 Implement MCP server restart with exponential back-off
    - Watch for unexpected child process exit events
    - Retry up to 3 times with 1s / 2s / 4s delays
    - After all retries exhausted, mark server unavailable; subsequent tool calls return error result
    - _Requirements: 5.4_

  - [x] 3.4 Implement graceful MCP server shutdown
    - Register `SIGTERM` and `SIGINT` handlers in `server.ts`
    - Call `client.close()` on each MCP client before process exit
    - _Requirements: 5.5_

- [x] 4. Implement Claude orchestration loop
  - [x] 4.1 Implement `claudeOrchestrator.ts` — tool-call loop
    - Import `Anthropic` from `@anthropic-ai/sdk`
    - Implement `run(messages: ClaudeMessage[]): Promise<string>`
    - Call `anthropic.messages.create` with `model: 'claude-opus-4-5'`, `max_tokens: 8192`, tools from `MCPManager.getToolDefinitions()`
    - If `stop_reason === 'end_turn'`: extract and return text content
    - If `stop_reason === 'tool_use'`: call `MCPManager.executeToolCalls()`, append assistant + tool_result messages, loop
    - _Requirements: 4.2, 6.3, 6.4_

- [x] 5. Implement Express app and routes
  - [x] 5.1 Implement `app.ts` — Express app with CORS
    - Create Express app; register `cors` middleware reading `FRONTEND_ORIGIN` env var (default `http://localhost:5173`)
    - Register `chatRouter` at `/api/chat` and `resetRouter` at `/api/reset`
    - _Requirements: 9.1, 9.2_

  - [x] 5.2 Implement `chatRouter.ts` — POST /api/chat
    - Parse `{ message, attachments? }` from request body
    - Build user `ContentBlock[]`: text block for message, plus text/image/document blocks for each attachment based on `mimeType`
    - Append user message to `SessionStore`
    - Call `claudeOrchestrator.run(SessionStore.getAll())`
    - Append assistant response to `SessionStore`
    - Return `{ message: assistantText }` on success; return HTTP 502 with `{ error }` on `ClaudeError`
    - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5, 3.4_

  - [x] 5.3 Implement `resetRouter.ts` — POST /api/reset
    - Call `SessionStore.clear()`
    - Return `{ ok: true }`
    - _Requirements: 8.4_

  - [x] 5.4 Implement `server.ts` — entry point
    - Load `dotenv`; validate `ANTHROPIC_API_KEY` (exit 1 if missing)
    - Initialise `MCPManager`; await both servers ready
    - Start Express on `PORT` env var (default 3001)
    - _Requirements: 9.3, 9.4, 5.1_

- [x] 6. Implement frontend components
  - [x] 6.1 Implement `chatApi.ts`
    - Export `sendMessage(message: string, files: File[]): Promise<string>`
    - Read each file as base64 (binary) or UTF-8 text based on MIME type
    - POST to `/api/chat` with `{ message, attachments }`
    - On non-2xx response: throw typed error with `error` field from response body
    - _Requirements: 4.1, 3.3_

  - [x] 6.2 Implement `MessageBubble.tsx`
    - Accept `message: Message` prop
    - Apply CSS class `bubble--user` or `bubble--assistant` based on `role`
    - Apply CSS class `bubble--error` when `isError` is true
    - _Requirements: 1.3, 1.5_

  - [x] 6.3 Implement `MessageThread.tsx`
    - Accept `messages: Message[]` and `isLoading: boolean` props
    - Render a `MessageBubble` for each message
    - Render `LoadingIndicator` when `isLoading` is true
    - Use `useEffect` + `useRef` to scroll to bottom on every messages change
    - _Requirements: 1.1, 1.2, 1.4_

  - [x] 6.4 Implement `FileChip.tsx`
    - Accept `file: File` and `onRemove: () => void` props
    - Display `file.name` and a remove button that calls `onRemove`
    - _Requirements: 3.2_

  - [x] 6.5 Implement `InputBar.tsx`
    - Render `<textarea>` for multi-line input, file `<input type="file" multiple>`, and Send button
    - Render a `FileChip` for each pending attachment
    - Validate: trim text; if empty and no attachments, do not call `onSubmit`
    - Validate: reject files > 10 MB with inline error message; do not add them to attachment list
    - Disable textarea and button while `isLoading` is true
    - Clear textarea and attachment list after `onSubmit` is called
    - _Requirements: 2.1, 2.3, 2.5, 3.1, 3.2, 3.5, 3.6_

- [x] 7. Implement `App.tsx` and wire frontend together
  - [x] 7.1 Implement `App.tsx`
    - Own state: `messages: Message[]`, `isLoading: boolean`, `attachments: File[]`
    - Render `MessageThread`, `InputBar`, and a Reset button
    - `handleSubmit`: append user message optimistically, call `chatApi.sendMessage`, append assistant response; on error append error message with `isError: true`
    - `handleReset`: POST `/api/reset`, clear `messages` state
    - _Requirements: 1.1, 1.2, 1.4, 1.5, 2.2, 2.3, 2.4, 8.4_

  - [x] 7.2 Add base styles in `index.css`
    - Chat layout: full-height flex column, message thread scrollable, input bar pinned to bottom
    - User bubble: right-aligned, distinct background colour
    - Assistant bubble: left-aligned, distinct background colour
    - Error bubble: red/warning styling
    - Loading indicator: animated dots or spinner
    - _Requirements: 1.3, 1.4_

  - [x] 7.3 Configure Vite proxy for local development
    - In `vite.config.ts`, add `server.proxy` to forward `/api` requests to `http://localhost:3001`
    - _Requirements: 9.1_

- [x] 8. Add root workspace scripts and environment config
  - [x] 8.1 Add root `package.json` with workspace scripts
    - Add `dev:backend` and `dev:frontend` scripts
    - Add `build` script that builds both packages
    - Add `.env.example` documenting `ANTHROPIC_API_KEY`, `FRONTEND_ORIGIN`, `PORT`
    - _Requirements: 9.3, 9.4_

## Notes

- No tests are included in this MVP task list — testing can be added in a future iteration
- Each task references specific requirements for traceability
- The backend uses `tsx` for TypeScript execution in development; compile with `tsc` for production
- MCP servers are spawned via `npx` — ensure both packages are installed globally or listed as dependencies

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1", "1.2"] },
    { "id": 1, "tasks": ["1.3", "1.4"] },
    { "id": 2, "tasks": ["2.1", "3.1", "6.2", "6.4"] },
    { "id": 3, "tasks": ["3.2", "6.3", "6.5"] },
    { "id": 4, "tasks": ["3.3", "3.4", "4.1"] },
    { "id": 5, "tasks": ["5.1", "6.1"] },
    { "id": 6, "tasks": ["5.2", "5.3", "5.4", "7.1", "7.2", "7.3"] },
    { "id": 7, "tasks": ["8.1"] }
  ]
}
```
