/**
 * MCPManager — spawns and manages both MCP server child processes,
 * discovers their tools at startup, and routes tool calls.
 *
 * Requirements: 5.1, 5.2, 5.3, 5.4, 6.1, 6.2, 6.5
 */

import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { ContentBlock, ToolResultBlock, ToolUseBlock } from './types.js';

// ---------------------------------------------------------------------------
// Anthropic tool format (as required by the Claude API)
// ---------------------------------------------------------------------------

export interface AnthropicTool {
  name: string;
  description?: string;
  input_schema: {
    type: 'object';
    properties: Record<string, unknown>;
    required?: string[];
  };
}

// ---------------------------------------------------------------------------
// Internal server descriptor
// ---------------------------------------------------------------------------

interface ServerConfig {
  /** Human-readable label used in log messages. */
  label: string;
  /** The executable to run (e.g. "npx"). */
  command: string;
  /** Arguments passed to the executable. */
  args: string[];
  /** Optional extra environment variables for the child process. */
  env?: Record<string, string>;
}

const SERVER_CONFIGS: ServerConfig[] = [
  {
    label: 'aws-pricing-calculator-mcp-server',
    command: 'npx',
    args: ['-y', 'sample-aws-pricing-calculator-mcp@latest'],
  },
  {
    label: 'aws-pricing-mcp-server',
    command: 'uvx',
    args: ['awslabs.aws-pricing-mcp-server@latest'],
    env: {
      FASTMCP_LOG_LEVEL: 'ERROR',
      AWS_REGION: process.env.AWS_REGION ?? 'us-east-1',
    },
  },
];

/** Retry delays in milliseconds for exponential back-off (Req 5.4). */
const RETRY_DELAYS_MS = [1000, 2000, 4000];

// ---------------------------------------------------------------------------
// Per-server runtime state
// ---------------------------------------------------------------------------

interface ServerState {
  config: ServerConfig;
  /** The active MCP client for this server (replaced on each successful reconnect). */
  client: Client;
  /** Names of tools advertised by this server (used to clean up toolRoutes on failure). */
  toolNames: string[];
  /** Number of consecutive restart attempts since the last successful connection. */
  retryCount: number;
  /** Whether this server is currently considered available for tool calls. */
  available: boolean;
}

// ---------------------------------------------------------------------------
// MCPManager
// ---------------------------------------------------------------------------

export class MCPManager {
  /** Maps tool name → the MCP Client that owns it. */
  private toolRoutes: Map<string, Client> = new Map();

  /** Cached merged list of all tools in Anthropic format. */
  private cachedToolDefinitions: AnthropicTool[] = [];

  /** Per-server runtime state, keyed by server label. */
  private serverStates: Map<string, ServerState> = new Map();

  /**
   * Spawns both MCP servers, connects to them, and discovers their tools.
   * Must be called once before any other method.
   *
   * Requirements: 5.1, 5.2, 5.3
   */
  async initialize(): Promise<void> {
    const allTools: AnthropicTool[] = [];

    for (const config of SERVER_CONFIGS) {
      const { client, toolNames, anthropicTools } = await this._connectServer(config);

      // Register per-server state
      const state: ServerState = {
        config,
        client,
        toolNames,
        retryCount: 0,
        available: true,
      };
      this.serverStates.set(config.label, state);

      // Populate routing map and tool list
      for (const toolName of toolNames) {
        this.toolRoutes.set(toolName, client);
      }
      allTools.push(...anthropicTools);
    }

    this.cachedToolDefinitions = allTools;
    console.log(
      `[MCPManager] Initialised. Total tools available: ${allTools.length}`,
    );
  }

  // ---------------------------------------------------------------------------
  // Private helpers
  // ---------------------------------------------------------------------------

  /**
   * Creates a new Client + StdioClientTransport, connects, discovers tools,
   * and attaches the `onclose` handler for unexpected-exit detection.
   *
   * Returns the connected client, the list of tool names it advertises, and
   * the tools in Anthropic format.
   */
  private async _connectServer(config: ServerConfig): Promise<{
    client: Client;
    toolNames: string[];
    anthropicTools: AnthropicTool[];
  }> {
    const client = new Client(
      { name: `aws-pricing-chat/${config.label}`, version: '1.0.0' },
      { capabilities: {} },
    );

    const transport = new StdioClientTransport({
      command: config.command,
      args: config.args,
      ...(config.env ? { env: { ...process.env, ...config.env } as Record<string, string> } : {}),
    });

    // Attach the unexpected-exit handler before connecting so we don't miss
    // a close event that fires during or immediately after connect.
    transport.onclose = () => {
      this._handleUnexpectedClose(config.label);
    };

    await client.connect(transport);
    console.log(`[MCPManager] Connected to ${config.label}`);

    // Discover tools
    const { tools } = await client.listTools();
    console.log(
      `[MCPManager] ${config.label} advertises ${tools.length} tool(s): ${tools.map((t) => t.name).join(', ')}`,
    );

    const toolNames: string[] = [];
    const anthropicTools: AnthropicTool[] = [];

    for (const tool of tools) {
      toolNames.push(tool.name);
      anthropicTools.push({
        name: tool.name,
        description: tool.description,
        input_schema: {
          type: 'object',
          properties: (tool.inputSchema.properties as Record<string, unknown>) ?? {},
          required: tool.inputSchema.required,
        },
      });
    }

    return { client, toolNames, anthropicTools };
  }

  /**
   * Called when a transport's `onclose` fires unexpectedly.
   * Schedules a reconnect attempt with exponential back-off.
   *
   * Requirements: 5.4
   */
  private _handleUnexpectedClose(label: string): void {
    const state = this.serverStates.get(label);
    if (!state) return;

    // If the server was already marked unavailable (all retries exhausted),
    // ignore further close events.
    if (!state.available) return;

    const attempt = state.retryCount; // 0-based index into RETRY_DELAYS_MS
    if (attempt >= RETRY_DELAYS_MS.length) {
      // Should not normally reach here, but guard defensively.
      this._markUnavailable(state);
      return;
    }

    const delayMs = RETRY_DELAYS_MS[attempt];
    console.warn(
      `[MCPManager] ${label} exited unexpectedly. ` +
        `Retry attempt ${attempt + 1}/${RETRY_DELAYS_MS.length} in ${delayMs}ms…`,
    );

    state.retryCount += 1;

    setTimeout(() => {
      this._attemptReconnect(state).catch((err) => {
        console.error(`[MCPManager] Reconnect attempt for ${label} threw:`, err);
        // _attemptReconnect already handles scheduling the next retry or
        // marking unavailable, so nothing more to do here.
      });
    }, delayMs);
  }

  /**
   * Attempts to reconnect a single server.  On success, updates `toolRoutes`,
   * `cachedToolDefinitions`, and resets `retryCount`.  On failure, either
   * schedules the next retry or marks the server unavailable.
   */
  private async _attemptReconnect(state: ServerState): Promise<void> {
    const { config } = state;
    console.log(
      `[MCPManager] Attempting to reconnect to ${config.label} (attempt ${state.retryCount}/${RETRY_DELAYS_MS.length})…`,
    );

    try {
      const { client, toolNames, anthropicTools } = await this._connectServer(config);

      // Remove old tool entries from the routing map
      for (const toolName of state.toolNames) {
        this.toolRoutes.delete(toolName);
      }

      // Remove old tool definitions from the cache
      this.cachedToolDefinitions = this.cachedToolDefinitions.filter(
        (t) => !state.toolNames.includes(t.name),
      );

      // Install new client and tools
      state.client = client;
      state.toolNames = toolNames;
      state.retryCount = 0;
      state.available = true;

      for (const toolName of toolNames) {
        this.toolRoutes.set(toolName, client);
      }
      this.cachedToolDefinitions.push(...anthropicTools);

      console.log(`[MCPManager] Successfully reconnected to ${config.label}.`);
    } catch (err) {
      console.error(`[MCPManager] Reconnect to ${config.label} failed:`, err);

      if (state.retryCount >= RETRY_DELAYS_MS.length) {
        // All retries exhausted
        this._markUnavailable(state);
      } else {
        // Schedule the next retry
        const delayMs = RETRY_DELAYS_MS[state.retryCount];
        console.warn(
          `[MCPManager] ${config.label}: scheduling retry ${state.retryCount + 1}/${RETRY_DELAYS_MS.length} in ${delayMs}ms…`,
        );
        state.retryCount += 1;
        setTimeout(() => {
          this._attemptReconnect(state).catch((innerErr) => {
            console.error(
              `[MCPManager] Reconnect attempt for ${config.label} threw:`,
              innerErr,
            );
          });
        }, delayMs);
      }
    }
  }

  /**
   * Marks a server as permanently unavailable after all retries are exhausted.
   * Removes its tools from `toolRoutes` and `cachedToolDefinitions` so that
   * subsequent tool calls return the "tool not found" error result.
   *
   * Requirements: 5.4
   */
  private _markUnavailable(state: ServerState): void {
    state.available = false;
    console.error(
      `[MCPManager] ${state.config.label} is now UNAVAILABLE after ${RETRY_DELAYS_MS.length} failed restart attempts. ` +
        `Tool calls for this server will return error results.`,
    );

    // Remove tools from routing map so executeToolCalls returns is_error: true
    for (const toolName of state.toolNames) {
      this.toolRoutes.delete(toolName);
    }

    // Remove tool definitions from the cached list
    this.cachedToolDefinitions = this.cachedToolDefinitions.filter(
      (t) => !state.toolNames.includes(t.name),
    );
  }

  // ---------------------------------------------------------------------------
  // Public API
  // ---------------------------------------------------------------------------

  /**
   * Returns the merged list of all MCP tools in Anthropic tool format.
   * The list is cached from startup and updated on reconnect/failure.
   *
   * Requirements: 5.3, 6.1
   */
  getToolDefinitions(): AnthropicTool[] {
    return this.cachedToolDefinitions;
  }

  /**
   * Executes all `tool_use` blocks in the given content array by routing each
   * call to the appropriate MCP server client.
   *
   * - Filters `contentBlocks` for blocks with `type === 'tool_use'`.
   * - Looks up the owning client via `toolRoutes`.
   * - If the tool name is not found, returns a `tool_result` with `is_error: true`.
   * - If the tool call throws, returns a `tool_result` with the error message and `is_error: true`.
   * - Serializes the MCP result content to a string (plain text when possible, JSON otherwise).
   *
   * Requirements: 6.2, 6.5
   */
  async executeToolCalls(contentBlocks: ContentBlock[]): Promise<ToolResultBlock[]> {
    const toolUseBlocks = contentBlocks.filter(
      (block): block is ToolUseBlock => block.type === 'tool_use',
    );

    const results: ToolResultBlock[] = [];

    for (const block of toolUseBlocks) {
      const client = this.toolRoutes.get(block.name);

      if (!client) {
        console.warn(`[MCPManager] Tool not found in routing map: ${block.name}`);
        results.push({
          type: 'tool_result',
          tool_use_id: block.id,
          content: `Tool not found: ${block.name}`,
          is_error: true,
        });
        continue;
      }

      try {
        const mcpResult = await client.callTool({
          name: block.name,
          arguments: block.input as Record<string, unknown>,
        });

        // Serialize the result content array to a string.
        // If there is exactly one text content item, use its text directly;
        // otherwise JSON-stringify the whole content array.
        let serialized: string;
        const content = mcpResult.content;
        if (
          Array.isArray(content) &&
          content.length === 1 &&
          (content[0] as { type?: string }).type === 'text' &&
          typeof (content[0] as { text?: unknown }).text === 'string'
        ) {
          serialized = (content[0] as { text: string }).text;
        } else {
          serialized = JSON.stringify(content);
        }

        results.push({
          type: 'tool_result',
          tool_use_id: block.id,
          content: serialized,
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        console.error(`[MCPManager] Tool call failed for "${block.name}":`, err);
        results.push({
          type: 'tool_result',
          tool_use_id: block.id,
          content: `Error executing tool "${block.name}": ${message}`,
          is_error: true,
        });
      }
    }

    return results;
  }

  /**
   * Returns the routing map (tool name → Client) for use by executeToolCalls.
   * Exposed for testing and for use by claudeOrchestrator.
   */
  getToolRoutes(): Map<string, Client> {
    return this.toolRoutes;
  }

  /**
   * Returns all active MCP clients (used for graceful shutdown).
   */
  getClients(): Client[] {
    return Array.from(this.serverStates.values()).map((s) => s.client);
  }

  /**
   * Returns the per-server state map (exposed for testing).
   */
  getServerStates(): Map<string, ServerState> {
    return this.serverStates;
  }
}

// Singleton instance shared across the application
export const mcpManager = new MCPManager();
