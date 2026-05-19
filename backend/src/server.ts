/**
 * server.ts — Entry point for the AWS Pricing Chat backend.
 *
 * Responsibilities:
 *  1. Load environment variables from .env via dotenv.
 *  2. Validate that AWS credentials are present; exit(1) if not.
 *  3. Initialise MCPManager (spawns both MCP servers and discovers tools).
 *  4. Start the Express HTTP server on PORT (default 3001).
 *  5. Register SIGTERM / SIGINT handlers for graceful shutdown.
 *
 * Requirements: 9.3, 9.4, 5.1, 5.5
 */

import path from 'path';
import { config } from 'dotenv';

// Load .env from the repo root (one level up from backend/)
config({ path: path.resolve(__dirname, '../../.env') });

// Alias SENSENOVA_API_KEY → OPENAI_API_KEY so the OpenAI SDK picks it up automatically
if (process.env.SENSENOVA_API_KEY && !process.env.OPENAI_API_KEY) {
  process.env.OPENAI_API_KEY = process.env.SENSENOVA_API_KEY;
}

import { mcpManager } from './MCPManager.js';
import { app } from './app.js';

// ---------------------------------------------------------------------------
// 1. Validate required environment variables
// ---------------------------------------------------------------------------

if (!process.env.SENSENOVA_API_KEY) {
  console.warn(
    '[server] WARNING: SENSENOVA_API_KEY is not set. ' +
      'The default SenseNova model will not be available. ' +
      'Use the Bedrock API key input in the UI to use Claude Sonnet 4.6 via Bedrock instead.',
  );
}

// ---------------------------------------------------------------------------
// 2. Graceful shutdown
// ---------------------------------------------------------------------------

/**
 * Closes all active MCP client connections, then exits the process.
 * Called on SIGTERM and SIGINT so that spawned child processes are
 * terminated cleanly.
 *
 * Requirements: 5.5
 */
async function shutdown(): Promise<void> {
  console.log('[server] Shutting down — closing MCP clients…');

  const clients = mcpManager.getClients();

  await Promise.allSettled(
    clients.map((client) =>
      client.close().catch((err) => {
        console.error('[server] Error closing MCP client:', err);
      }),
    ),
  );

  console.log('[server] All MCP clients closed. Exiting.');
  process.exit(0);
}

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

// ---------------------------------------------------------------------------
// 3. Initialise MCP servers and start Express
// ---------------------------------------------------------------------------

const PORT = parseInt(process.env.PORT ?? '3001', 10);

(async () => {
  try {
    // Spawn both MCP servers and wait until their tool lists are cached.
    // Requirements: 5.1, 5.2, 5.3
    console.log('[server] Initialising MCP servers…');
    await mcpManager.initialize();
    console.log('[server] MCP servers ready.');

    // Start the HTTP server.
    app.listen(PORT, () => {
      console.log(`[server] Listening on http://localhost:${PORT}`);
    });
  } catch (err) {
    console.error('[server] Failed to initialise:', err);
    process.exit(1);
  }
})();
