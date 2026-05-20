/**
 * Express application factory.
 * Registers CORS middleware, JSON body parsing, and API routes.
 * Requirements: 9.1, 9.2
 */

import express from 'express';
import cors from 'cors';
import { chatRouter } from './chatRouter';
import { resetRouter } from './resetRouter';
import { mcpManager } from './MCPManager';

const app = express();

// Support multiple CORS origins (comma-separated or single value)
const frontendOriginEnv = process.env.FRONTEND_ORIGIN ?? 'http://localhost:5173';
const allowedOrigins = frontendOriginEnv.split(',').map((o) => o.trim());

console.log('[app] CORS allowed origins:', allowedOrigins);

app.use(
  cors({
    origin: (origin, callback) => {
      // Allow requests with no origin (like mobile apps, curl, or same-origin requests)
      if (!origin) return callback(null, true);
      if (allowedOrigins.includes(origin)) {
        return callback(null, true);
      }
      console.warn(`[app] CORS blocked origin: ${origin}`);
      return callback(new Error(`Origin ${origin} not allowed by CORS`));
    },
    methods: ['GET', 'POST', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
    credentials: true,
  }),
);
app.use(express.json({ limit: '50mb' }));

app.use('/api/chat', chatRouter);
app.use('/api/reset', resetRouter);

// Diagnostic endpoint — shows which MCP tools are loaded
app.get('/api/tools', (_req, res) => {
  const tools = mcpManager.getToolDefinitions();
  const states = mcpManager.getServerStates();
  res.json({
    totalTools: tools.length,
    tools: tools.map((t) => t.name),
    servers: Array.from(states.entries()).map(([label, s]) => ({
      label,
      available: s.available,
      toolCount: s.toolNames.length,
      tools: s.toolNames,
    })),
  });
});

// Global error handler — must be registered after all routes.
// Ensures CORS headers are present even on unhandled errors so the browser
// receives a readable error message rather than a CORS-blocked 502.
app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  const message = err instanceof Error ? err.message : String(err);
  console.error('[app] Unhandled error:', message);
  if (!res.headersSent) {
    res.status(500).json({ error: message });
  }
});

export { app };
