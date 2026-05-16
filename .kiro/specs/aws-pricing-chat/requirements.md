# Requirements Document

## Introduction

A web-based chat application that enables users to interactively build and refine AWS cost estimates through natural language conversation. The frontend is a React + Vite (TypeScript) single-page application providing a chat UI with message threading, a text input box, and file attachment support for architecture diagrams and spec files. A Node.js/Express backend acts as a proxy between the browser and the Claude API (Anthropic): it receives chat messages and file content, calls Claude with MCP tool definitions exposed as function-calling tools, and Claude decides which MCP tools to invoke (`aws-pricing-calculator-mcp-server` and `aws-pricing-mcp-server`). The backend spawns and connects to both MCP servers, forwards tool calls from Claude to them, and returns results back to Claude for a final natural-language response. After an initial estimate is created, users can continue chatting to refine or query the estimate. MVP scope: no authentication, no persistence, single-session in-memory state.

## Glossary

- **Chat UI**: The React + Vite TypeScript single-page application rendered in the browser.
- **Backend**: The Node.js/Express server that proxies requests between the Chat UI and the Claude API.
- **Claude API**: The Anthropic Claude API used for natural-language understanding and tool-calling orchestration.
- **MCP Server**: A Model Context Protocol server that exposes AWS pricing tools. Two servers are used: `aws-pricing-calculator-mcp-server` and `aws-pricing-mcp-server`.
- **MCP Tool**: A function exposed by an MCP Server that Claude can invoke to retrieve or manipulate AWS pricing data.
- **Session**: A single in-memory conversation context maintained by the Backend for the lifetime of the server process; no persistence across restarts.
- **Message Thread**: The ordered list of chat messages (user and assistant) displayed in the Chat UI.
- **File Attachment**: A file (architecture diagram or spec document) uploaded by the user alongside a chat message.
- **Estimate**: An AWS cost estimate created or updated via the `aws-pricing-calculator-mcp-server` tools.
- **Tool Call**: A structured invocation of an MCP Tool requested by Claude and executed by the Backend.

---

## Requirements

### Requirement 1: Chat Message Display

**User Story:** As a user, I want to see a scrollable message thread showing both my messages and the assistant's responses, so that I can follow the full conversation history.

#### Acceptance Criteria

1. THE Chat UI SHALL display all messages in the Session in chronological order within the Message Thread.
2. WHEN a new message is added to the Message Thread, THE Chat UI SHALL automatically scroll to the most recent message.
3. THE Chat UI SHALL visually distinguish user messages from assistant messages using distinct styling (e.g., alignment or color).
4. WHILE the Backend is processing a request, THE Chat UI SHALL display a loading indicator within the Message Thread.
5. IF the Backend returns an error response, THEN THE Chat UI SHALL display the error message inline in the Message Thread.

---

### Requirement 2: Message Input and Submission

**User Story:** As a user, I want to type a message and send it to the assistant, so that I can ask questions or request AWS pricing estimates.

#### Acceptance Criteria

1. THE Chat UI SHALL provide a text input box that accepts multi-line text entry.
2. WHEN the user submits a message (via button click or keyboard shortcut), THE Chat UI SHALL send the message text to the Backend and append the user message to the Message Thread immediately.
3. WHILE the Backend is processing a request, THE Chat UI SHALL disable the input box and submit button to prevent duplicate submissions.
4. WHEN the Backend returns a response, THE Chat UI SHALL re-enable the input box and submit button.
5. IF the input box is empty at submission time, THEN THE Chat UI SHALL not send a request to the Backend.

---

### Requirement 3: File Attachment Support

**User Story:** As a user, I want to attach architecture diagrams or spec files to my message, so that the assistant can use them as context when generating or refining an estimate.

#### Acceptance Criteria

1. THE Chat UI SHALL provide a file attachment control that allows the user to select one or more files per message.
2. WHEN a file is attached, THE Chat UI SHALL display the file name alongside the message input before submission.
3. WHEN the user submits a message with one or more attachments, THE Chat UI SHALL include the file content (as text or base64-encoded binary) in the request payload sent to the Backend.
4. THE Backend SHALL accept file content in the request payload and include it in the context passed to the Claude API.
5. IF a selected file exceeds 10 MB, THEN THE Chat UI SHALL display an error message and exclude that file from the submission.
6. WHEN a message is submitted, THE Chat UI SHALL clear the attachment list after successful submission.

---

### Requirement 4: Backend Proxy to Claude API

**User Story:** As a developer, I want the backend to proxy chat messages and file content to the Claude API with MCP tool definitions, so that Claude can orchestrate AWS pricing lookups on behalf of the user.

#### Acceptance Criteria

1. THE Backend SHALL expose an HTTP POST endpoint (e.g., `/api/chat`) that accepts a JSON payload containing the conversation history and optional file content.
2. WHEN the `/api/chat` endpoint receives a request, THE Backend SHALL forward the conversation history and file content to the Claude API with all available MCP Tool definitions included as function-calling tools.
3. THE Backend SHALL maintain the full conversation history for the Session in memory and append each new user message and assistant response to it.
4. WHEN Claude returns a final natural-language response (no pending Tool Calls), THE Backend SHALL return that response to the Chat UI as a JSON payload.
5. IF the Claude API returns an error, THEN THE Backend SHALL return an HTTP error response with a descriptive message to the Chat UI.

---

### Requirement 5: MCP Server Lifecycle Management

**User Story:** As a developer, I want the backend to spawn and manage both MCP servers, so that their tools are available for Claude to invoke throughout the session.

#### Acceptance Criteria

1. WHEN the Backend process starts, THE Backend SHALL spawn both `aws-pricing-calculator-mcp-server` and `aws-pricing-mcp-server` as child processes using the MCP stdio transport.
2. WHILE the Backend is running, THE Backend SHALL maintain active connections to both MCP Servers.
3. THE Backend SHALL retrieve the list of available MCP Tools from each MCP Server at startup and cache them for the Session lifetime.
4. IF an MCP Server process exits unexpectedly, THEN THE Backend SHALL log the error and attempt to restart the MCP Server process.
5. WHEN the Backend process shuts down, THE Backend SHALL terminate all spawned MCP Server child processes.

---

### Requirement 6: Tool Call Orchestration

**User Story:** As a developer, I want the backend to forward Claude's tool call requests to the appropriate MCP server and return results to Claude, so that Claude can produce accurate AWS pricing responses.

#### Acceptance Criteria

1. WHEN Claude returns a response containing one or more Tool Calls, THE Backend SHALL identify the target MCP Server for each Tool Call based on the tool name.
2. WHEN a Tool Call is identified, THE Backend SHALL invoke the corresponding MCP Tool on the appropriate MCP Server with the arguments provided by Claude.
3. WHEN an MCP Server returns a tool result, THE Backend SHALL append the tool result to the conversation and re-submit the updated conversation to the Claude API.
4. THE Backend SHALL repeat the tool call loop until Claude returns a response with no pending Tool Calls.
5. IF an MCP Tool invocation fails, THEN THE Backend SHALL include the error details as the tool result and continue the loop so Claude can handle the failure gracefully.

---

### Requirement 7: Estimate Refinement via Continued Conversation

**User Story:** As a user, I want to continue chatting after an initial estimate is created to refine or query it, so that I can iteratively adjust the estimate without starting over.

#### Acceptance Criteria

1. THE Backend SHALL preserve the full conversation history and any Estimate state in the Session across multiple requests within the same Session.
2. WHEN the user sends a follow-up message referencing a previously created Estimate, THE Backend SHALL include the full prior conversation history in the Claude API request so Claude has context to refine or query the Estimate.
3. WHEN Claude invokes `aws-pricing-calculator-mcp-server` tools to update an existing Estimate, THE Backend SHALL forward those Tool Calls and return the updated Estimate state to Claude.
4. THE Chat UI SHALL display the assistant's refined or queried Estimate response in the Message Thread as a new assistant message.

---

### Requirement 8: Single-Session In-Memory State

**User Story:** As a developer, I want all session state to be held in memory with no persistence, so that the MVP remains simple and stateless across server restarts.

#### Acceptance Criteria

1. THE Backend SHALL store all Session state (conversation history, Estimate references) exclusively in process memory.
2. IF the Backend process restarts, THEN THE Backend SHALL initialize a new empty Session with no prior conversation history.
3. THE Backend SHALL support exactly one active Session at a time (single-user MVP).
4. THE Chat UI SHALL provide a "New Chat" or "Reset" control that sends a reset request to the Backend, causing THE Backend to clear the in-memory Session state.

---

### Requirement 9: CORS and Local Development Configuration

**User Story:** As a developer, I want the backend to allow cross-origin requests from the frontend dev server, so that local development works without proxy configuration issues.

#### Acceptance Criteria

1. THE Backend SHALL include CORS headers permitting requests from the configured frontend origin (default: `http://localhost:5173`).
2. WHERE an environment variable `FRONTEND_ORIGIN` is set, THE Backend SHALL use that value as the allowed CORS origin instead of the default.
3. WHERE an environment variable `ANTHROPIC_API_KEY` is set, THE Backend SHALL use that value to authenticate requests to the Claude API.
4. IF the `ANTHROPIC_API_KEY` environment variable is not set at startup, THEN THE Backend SHALL log a warning and exit with a non-zero status code.
