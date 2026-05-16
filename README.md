# AWS Pricing Chat

A conversational chat interface for querying AWS pricing information. Ask questions in plain English and get accurate, up-to-date pricing data powered by Claude and the AWS Pricing MCP servers.

## How it works

The app is a two-tier web application:

- **Frontend** — React + Vite + TypeScript SPA. Provides a chat UI with multi-line input, file attachments, and a conversation thread.
- **Backend** — Node.js + Express server that receives chat messages, maintains conversation history, and runs a Claude tool-call loop via **Amazon Bedrock**. Claude uses two MCP servers to fetch live AWS pricing data:
  - `aws-pricing-calculator-mcp-server` — AWS Pricing Calculator integration
  - `awslabs.aws-pricing-mcp-server` — AWS Price List API integration

```
Browser → Vite dev server (/api proxy) → Express backend → Claude API
                                                         ↕
                                              MCP servers (npx)
                                              ├── aws-pricing-calculator-mcp-server
                                              └── awslabs.aws-pricing-mcp-server
```

## Prerequisites

- **Node.js** 18 or later
- **npm** 9 or later
- **AWS credentials** with Amazon Bedrock access — a Bedrock bearer token (`AWS_BEARER_TOKEN_BEDROCK`). Get it from the [Bedrock console](https://console.aws.amazon.com/bedrock).
- **Bedrock model access** — enable `Claude Sonnet` in your AWS account via the [Bedrock console](https://console.aws.amazon.com/bedrock/home#/modelaccess) (Model access → Manage model access).

The MCP servers are fetched automatically via `npx` when the backend starts — no separate install needed.

## Setup

### 1. Install dependencies

```bash
npm run install:all
```

This installs packages for both the backend and frontend.

### 2. Configure environment variables

```bash
cp .env.example .env
```

Open `.env` and fill in your Bedrock bearer token:

```dotenv
# Required
AWS_BEARER_TOKEN_BEDROCK=ABSKQmVkcm9ja0FQSUtleS0...
AWS_REGION=us-east-1

# Optional — defaults shown
FRONTEND_ORIGIN=http://localhost:5173
PORT=3001
```

## Running locally

You need two terminals — one for the backend and one for the frontend.

**Terminal 1 — backend:**

```bash
npm run dev:backend
```

The server starts on `http://localhost:3001`. It will spawn both MCP servers and log their tool lists before accepting requests.

**Terminal 2 — frontend:**

```bash
npm run dev:frontend
```

The Vite dev server starts on `http://localhost:5173`. Open that URL in your browser.

## Usage

- **Ask a pricing question** — type in the input box and press Enter (or click Send). For example:
  - *"How much does an m5.xlarge instance cost per month in us-east-1?"*
  - *"Compare Lambda vs EC2 for 10 million requests per month"*
  - *"What's the cheapest RDS instance with at least 16 GB RAM?"*
- **Attach files** — click the 📎 icon to attach documents or images (up to 10 MB each). Claude will include them in its context.
- **Multi-line input** — use Shift+Enter for a new line; Enter alone sends the message.
- **Reset conversation** — click **New Chat** to clear the conversation history on both the client and server.

## Project structure

```
aws-pricing-chat/
├── backend/
│   ├── src/
│   │   ├── server.ts            # Entry point — env validation, MCP init, Express start
│   │   ├── app.ts               # Express app with CORS and routes
│   │   ├── chatRouter.ts        # POST /api/chat
│   │   ├── resetRouter.ts       # POST /api/reset
│   │   ├── claudeOrchestrator.ts # Claude tool-call loop
│   │   ├── MCPManager.ts        # MCP server lifecycle and tool routing
│   │   ├── SessionStore.ts      # In-memory conversation history
│   │   └── types.ts             # Shared TypeScript types
│   ├── package.json
│   └── tsconfig.json
├── frontend/
│   ├── src/
│   │   ├── App.tsx              # Root component — state, submit, reset
│   │   ├── chatApi.ts           # fetch wrapper for /api/chat
│   │   ├── types.ts             # Frontend TypeScript types
│   │   ├── index.css            # Layout and component styles
│   │   └── components/
│   │       ├── MessageThread.tsx
│   │       ├── MessageBubble.tsx
│   │       ├── InputBar.tsx
│   │       ├── FileChip.tsx
│   │       └── LoadingIndicator.tsx
│   ├── vite.config.ts           # Vite config with /api proxy
│   ├── package.json
│   └── tsconfig.json
├── .env.example
└── package.json                 # Root scripts
```

## Building for production

```bash
npm run build
```

This compiles the backend TypeScript to `backend/dist/` and bundles the frontend to `frontend/dist/`.

To run the compiled backend:

```bash
node backend/dist/server.js
```

Serve `frontend/dist/` with any static file server, pointing it at the same origin or configuring `FRONTEND_ORIGIN` on the backend to match.

## Environment variables

| Variable | Required | Default | Description |
|---|---|---|---|
| `AWS_BEARER_TOKEN_BEDROCK` | Yes | — | Bedrock bearer token (`ABSKQmVkcm9ja0FQSUtleS0...`) |
| `AWS_REGION` | Yes | — | AWS region where Bedrock is enabled (e.g. `us-east-1`) |
| `FRONTEND_ORIGIN` | No | `http://localhost:5173` | Allowed CORS origin for the frontend |
| `PORT` | No | `3001` | Port the Express server listens on |
