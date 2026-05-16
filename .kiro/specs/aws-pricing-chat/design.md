# Design Document

## Overview

The AWS Pricing Chat application is a two-tier web application: a React + Vite TypeScript single-page application (SPA) in the browser, and a Node.js/Express backend that acts as an orchestration proxy between the browser, the Anthropic Claude API, and two MCP (Model Context Protocol) servers that expose AWS pricing tools.

The system follows a request-response loop where the user sends a message (optionally with file attachments), the backend forwards it to Claude with all available MCP tool definitions, Claude may invoke one or more tools in a loop, and the final natural-language response is returned to the browser. All state is held in process memory for the MVP.

---

## Architecture

```
┌─────────────────────────────────────────────────────────────────┐
│                        Browser (SPA)                            │
│  ┌──────────────┐  ┌──────────────┐  ┌──────────────────────┐  │
│  │ MessageThread│  │  InputBar    │  │  FileAttachment      │  │
│  │  Component   │  │  Component   │  │  Component           │  │
│  └──────┬───────┘  └──────┬───────┘  └──────────┬───────────┘  │
│         └─────────────────┴──────────────────────┘             │
│                           │ HTTP POST /api/chat                 │
└───────────────────────────┼─────────────────────────────────────┘
                            │
┌───────────────────────────▼─────────────────────────────────────┐
│                   Node.js / Express Backend                      │
│                                                                  │
│  ┌──────────────────────────────────────────────────────────┐   │
│  │                   ChatRouter (/api/chat)                  │   │
│  │  1. Append user message to in-memory session history     │   │
│  │  2. Call Claude API with history + tool definitions      │   │
│  │  3. Tool-call loop: route → MCP server → append result   │   │
│  │  4. Return final assistant message to browser            │   │
│  └──────────────────────────────────────────────────────────┘   │
│                                                                  │
│  ┌──────────────────┐   ┌──────────────────────────────────┐    │
│  │  SessionStore    │   │       MCPManager                 │    │
│  │  (in-memory)     │   │  - spawn/restart child procs     │    │
│  │  - messages[]    │   │  - cache tool definitions        │    │
│  │  - estimateRef   │   │  - route tool calls              │    │
│  └──────────────────┘   └──────────────────────────────────┘    │
│                                   │                              │
│              ┌────────────────────┴────────────────────┐        │
│              │                                         │        │
│  ┌───────────▼──────────────┐  ┌──────────────────────▼──────┐  │
│  │ aws-pricing-calculator-  │  │  aws-pricing-mcp-server     │  │
│  │ mcp-server (stdio)       │  │  (stdio)                    │  │
│  └──────────────────────────┘  └─────────────────────────────┘  │
└─────────────────────────────────────────────────────────────────┘
                            │
                   ┌────────▼────────┐
                   │  Anthropic      │
                   │  Claude API     │
                   └─────────────────┘
```

---

## Components

### Frontend (React + Vite + TypeScript)

#### `App.tsx`
Root component. Owns the top-level chat state: `messages`, `isLoading`, `attachments`. Renders `MessageThread`, `InputBar`, and a `ResetButton`. Calls the backend `/api/chat` endpoint via `chatApi.ts`.

#### `MessageThread.tsx`
Renders the ordered list of `Message` objects. Scrolls to the bottom on every new message using a `useEffect` + `ref`. Renders `MessageBubble` for each message and a `LoadingIndicator` when `isLoading` is true.

#### `MessageBubble.tsx`
Renders a single message. Applies `user` or `assistant` CSS class for visual distinction. Renders error messages with an error style when `message.isError` is true.

#### `InputBar.tsx`
Contains a `<textarea>` for multi-line input, a file-picker `<input type="file" multiple>`, and a Send button. Emits `onSubmit(text, files)`. Disabled when `isLoading` is true. Validates that text is non-empty (or at least one file is attached) before emitting. Enforces the 10 MB per-file limit.

#### `FileChip.tsx`
Displays the name of an attached file with a remove button. Rendered inside `InputBar` for each pending attachment.

#### `chatApi.ts`
Thin HTTP client. Exports `sendMessage(history, files): Promise<AssistantMessage>`. Serializes files as base64 strings. Handles HTTP error responses by throwing typed errors.

#### `types.ts`
Shared TypeScript interfaces:
```typescript
interface Message {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  isError?: boolean;
  attachments?: AttachmentMeta[];
}

interface AttachmentMeta {
  name: string;
  mimeType: string;
}

interface ChatRequest {
  messages: Message[];
  attachments?: FilePayload[];
}

interface FilePayload {
  name: string;
  mimeType: string;
  data: string; // base64
}

interface ChatResponse {
  message: string;
}
```

---

### Backend (Node.js + Express + TypeScript)

#### `server.ts`
Entry point. Validates `ANTHROPIC_API_KEY` env var (exits with code 1 if missing). Initialises `MCPManager`, waits for both MCP servers to be ready, then starts the Express app.

#### `app.ts`
Creates the Express application. Registers CORS middleware (reads `FRONTEND_ORIGIN` env var, defaults to `http://localhost:5173`). Registers `chatRouter` at `/api/chat`. Registers `resetRouter` at `/api/reset`.

#### `chatRouter.ts`
Handles `POST /api/chat`:
1. Reads the incoming `{ message, attachments? }` payload.
2. Appends the user message (with file content as text blocks) to `SessionStore`.
3. Calls `claudeOrchestrator.run(session.messages)`.
4. Appends the assistant response to `SessionStore`.
5. Returns `{ message: assistantText }`.

#### `resetRouter.ts`
Handles `POST /api/reset`. Calls `SessionStore.clear()`. Returns `{ ok: true }`.

#### `SessionStore.ts`
Singleton. Holds `messages: ClaudeMessage[]` in memory. Exposes `append(msg)`, `getAll()`, `clear()`.

#### `claudeOrchestrator.ts`
Core tool-call loop:
```typescript
async function run(messages: ClaudeMessage[]): Promise<string> {
  while (true) {
    const response = await anthropic.messages.create({
      model: 'claude-opus-4-5',
      max_tokens: 8192,
      tools: mcpManager.getToolDefinitions(),
      messages,
    });

    if (response.stop_reason === 'end_turn') {
      return extractText(response);
    }

    // stop_reason === 'tool_use'
    const toolResults = await mcpManager.executeToolCalls(response.content);
    messages = [
      ...messages,
      { role: 'assistant', content: response.content },
      { role: 'user', content: toolResults },
    ];
  }
}
```

#### `MCPManager.ts`
Manages the lifecycle of both MCP server child processes:
- Spawns each server via `@modelcontextprotocol/sdk` `StdioClientTransport`.
- Calls `listTools()` on each at startup and caches the results.
- Maintains a `Map<toolName, serverClient>` for routing.
- Exposes `getToolDefinitions(): Tool[]` (merged list from both servers).
- Exposes `executeToolCalls(contentBlocks): ToolResultBlock[]`.
- Watches for unexpected process exit and restarts with exponential back-off (max 3 retries).
- On `SIGTERM`/`SIGINT`, calls `close()` on each client.

---

## Data Models

### In-Memory Session (Backend)

```typescript
// SessionStore internal state
interface Session {
  messages: ClaudeMessage[]; // Anthropic SDK message format
}

// Anthropic SDK message shape (simplified)
type ClaudeMessage =
  | { role: 'user';      content: string | ContentBlock[] }
  | { role: 'assistant'; content: string | ContentBlock[] };

type ContentBlock =
  | { type: 'text';       text: string }
  | { type: 'tool_use';   id: string; name: string; input: unknown }
  | { type: 'tool_result'; tool_use_id: string; content: string };
```

### HTTP API Payloads

**POST /api/chat — Request**
```json
{
  "message": "How much does a t3.medium cost in us-east-1?",
  "attachments": [
    {
      "name": "architecture.png",
      "mimeType": "image/png",
      "data": "<base64>"
    }
  ]
}
```

**POST /api/chat — Response (success)**
```json
{
  "message": "A t3.medium in us-east-1 costs $0.0416/hour on-demand..."
}
```

**POST /api/chat — Response (error)**
```json
{
  "error": "Claude API returned status 529: overloaded"
}
```

**POST /api/reset — Response**
```json
{ "ok": true }
```

---

## Tool Routing

At startup, `MCPManager` queries both MCP servers for their tool lists. It builds a routing map:

```typescript
const toolRoutes = new Map<string, MCPClient>();
// e.g.:
// "search_services"          → aws-pricing-calculator-mcp-server client
// "get_pricing"              → aws-pricing-mcp-server client
```

When Claude returns a `tool_use` block, `MCPManager` looks up the tool name in `toolRoutes` and calls `client.callTool({ name, arguments })`. If the tool name is not found in the map, an error result is returned to Claude.

---

## Error Handling

| Scenario | Handling |
|---|---|
| `ANTHROPIC_API_KEY` missing at startup | Log error, `process.exit(1)` |
| Claude API HTTP error | Catch in `claudeOrchestrator`, throw typed `ClaudeError`; `chatRouter` returns HTTP 502 |
| MCP tool invocation failure | Return `{ type: 'tool_result', content: 'Error: <message>', is_error: true }` to Claude; loop continues |
| MCP server unexpected exit | Log warning, attempt restart up to 3 times with 1s/2s/4s back-off; if all retries fail, mark server unavailable and return error for any tool calls routed to it |
| File > 10 MB | Rejected client-side before submission; never reaches backend |
| Empty message submission | Rejected client-side; no HTTP request sent |
| Backend returns non-2xx | `chatApi.ts` throws; `App.tsx` catches and appends an error `Message` to the thread |

---

## File Attachment Handling

Text files (`.txt`, `.md`, `.yaml`, `.json`, `.tf`, etc.) are read as UTF-8 text and included as `text` content blocks in the user message sent to Claude:

```json
{
  "type": "text",
  "text": "File: architecture.md\n\n<file content here>"
}
```

Binary files (images, PDFs) are base64-encoded and sent as `image` or `document` content blocks where the Claude API supports them. Files that Claude cannot process natively are included as base64 text with a note.

The backend determines the content block type from the `mimeType` field in the request payload.

---

## Frontend State Machine

```
IDLE
  │  user types + (optionally) attaches files
  ▼
SUBMITTING
  │  append user message to thread
  │  POST /api/chat
  │  disable input + show loading indicator
  ▼
WAITING_FOR_RESPONSE
  │  backend runs tool-call loop (may take several seconds)
  ▼
  ├─ success → append assistant message → IDLE
  └─ error   → append error message    → IDLE
```

---

## Project Structure

```
aws-pricing-chat/
├── frontend/
│   ├── src/
│   │   ├── components/
│   │   │   ├── App.tsx
│   │   │   ├── MessageThread.tsx
│   │   │   ├── MessageBubble.tsx
│   │   │   ├── InputBar.tsx
│   │   │   └── FileChip.tsx
│   │   ├── api/
│   │   │   └── chatApi.ts
│   │   ├── types.ts
│   │   ├── main.tsx
│   │   └── index.css
│   ├── index.html
│   ├── vite.config.ts
│   └── tsconfig.json
├── backend/
│   ├── src/
│   │   ├── server.ts
│   │   ├── app.ts
│   │   ├── routes/
│   │   │   ├── chatRouter.ts
│   │   │   └── resetRouter.ts
│   │   ├── services/
│   │   │   ├── SessionStore.ts
│   │   │   ├── claudeOrchestrator.ts
│   │   │   └── MCPManager.ts
│   │   └── types.ts
│   ├── package.json
│   └── tsconfig.json
└── package.json          # root workspace (optional)
```

---

## Key Dependencies

### Frontend
- `react`, `react-dom` — UI framework
- `vite` — build tool and dev server
- `typescript` — type safety

### Backend
- `express` — HTTP server
- `cors` — CORS middleware
- `@anthropic-ai/sdk` — Claude API client
- `@modelcontextprotocol/sdk` — MCP client (stdio transport)
- `typescript`, `ts-node` or `tsx` — TypeScript execution
- `dotenv` — environment variable loading

---

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system — essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

### Property 1: Message Thread Ordering

*For any* list of messages in the session, the Message Thread component SHALL render them in the same chronological order as they appear in the session array, with no reordering or omissions.

**Validates: Requirements 1.1**

---

### Property 2: Role-Based Visual Distinction

*For any* message with `role: 'user'`, the rendered `MessageBubble` SHALL have a different CSS class than a message with `role: 'assistant'`, ensuring visual distinction for all possible message content.

**Validates: Requirements 1.3**

---

### Property 3: Error Messages Appear Inline

*For any* error string returned by the backend, the Chat UI SHALL append a message with `isError: true` to the Message Thread, and that message SHALL be visible in the rendered thread.

**Validates: Requirements 1.5**

---

### Property 4: Non-Empty Message Submission

*For any* non-empty, non-whitespace-only message text, submitting the input SHALL result in the user message being appended to the Message Thread and a request being sent to the backend.

**Validates: Requirements 2.2**

---

### Property 5: Empty/Whitespace Input Rejection

*For any* string composed entirely of whitespace characters (spaces, tabs, newlines) or the empty string, attempting to submit SHALL not send a request to the backend and SHALL leave the Message Thread unchanged.

**Validates: Requirements 2.5**

---

### Property 6: File Name Display After Attachment

*For any* file selected via the attachment control, the file's name SHALL appear in the attachment list in the `InputBar` before the message is submitted.

**Validates: Requirements 3.2**

---

### Property 7: File Content Included in Payload

*For any* attached file whose size is ≤ 10 MB, the request payload sent to the backend SHALL contain the file's content (as text or base64) and its name.

**Validates: Requirements 3.3**

---

### Property 8: File Size Enforcement

*For any* file whose size exceeds 10 MB, the Chat UI SHALL display an error message and SHALL NOT include that file in the submission payload.

**Validates: Requirements 3.5**

---

### Property 9: Conversation History Monotonically Grows

*For any* sequence of N chat requests within a session, after each request the `SessionStore` SHALL contain exactly the messages from all prior requests plus the new user message and assistant response, preserving insertion order.

**Validates: Requirements 4.3, 7.1**

---

### Property 10: Claude Request Includes Full History and Tools

*For any* call to the Claude API, the request SHALL include the complete current conversation history from `SessionStore` and the full list of MCP tool definitions cached by `MCPManager`.

**Validates: Requirements 4.2, 7.2**

---

### Property 11: Tool Call Routing Correctness

*For any* tool name returned by Claude in a `tool_use` block, `MCPManager` SHALL route the call to the MCP server that advertised that tool name at startup, and SHALL invoke it with the exact arguments provided by Claude.

**Validates: Requirements 6.1, 6.2**

---

### Property 12: Tool Call Loop Termination Invariant

*For any* Claude API response, the tool-call loop in `claudeOrchestrator` SHALL continue iterating if and only if the response contains at least one `tool_use` block, and SHALL terminate and return the assistant text when `stop_reason` is `end_turn`.

**Validates: Requirements 6.4**

---

### Property 13: Tool Failure Propagation

*For any* MCP tool invocation that returns an error, the error details SHALL be included as a `tool_result` content block with `is_error: true` in the next Claude API request, allowing Claude to handle the failure gracefully without terminating the loop.

**Validates: Requirements 6.5**

---

### Property 14: CORS Origin Enforcement

*For any* HTTP request to the backend, the `Access-Control-Allow-Origin` response header SHALL match the value of the `FRONTEND_ORIGIN` environment variable if set, or `http://localhost:5173` otherwise.

**Validates: Requirements 9.1, 9.2**

---

### Property 15: Session Reset Clears All State

*For any* session state (any number of messages, any estimate references), after a `POST /api/reset` request, `SessionStore.getAll()` SHALL return an empty array.

**Validates: Requirements 8.4**
