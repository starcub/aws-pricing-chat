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

const frontendOrigin = process.env.FRONTEND_ORIGIN ?? 'http://localhost:5173';
app.use(cors({ origin: frontendOrigin }));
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

export { app };
