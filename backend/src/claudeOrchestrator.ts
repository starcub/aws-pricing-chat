/**
 * claudeOrchestrator — drives the LLM tool-call loop.
 *
 * Uses the OpenAI-compatible SenseNova API with the deepseek-v4-flash model.
 * Base URL: https://token.sensenova.cn/v1
 * Auth:     Bearer token via SENSENOVA_API_KEY env var.
 *
 * Requirements: 4.2, 6.3, 6.4
 */

import OpenAI from 'openai';
import type { ClaudeMessage, ToolUseBlock, ToolResultBlock, ImageBlock, DocumentBlock } from './types.js';
import { mcpManager } from './MCPManager.js';

const MODEL_ID = 'sensenova-6.7-flash-lite';

// Lazy client — initialized on first call so dotenv has loaded by then.
let _client: OpenAI | null = null;
function getClient(): OpenAI {
  if (!_client) {
    const apiKey = process.env.SENSENOVA_API_KEY || process.env.OPENAI_API_KEY;
    if (!apiKey) {
      throw new Error('SENSENOVA_API_KEY is not set. Add it to your .env file.');
    }
    _client = new OpenAI({
      baseURL: 'https://token.sensenova.cn/v1',
      apiKey,
    });
  }
  return _client;
}

// ---------------------------------------------------------------------------
// Type helpers
// ---------------------------------------------------------------------------

type OAIMessage = OpenAI.Chat.ChatCompletionMessageParam;
type OAITool = OpenAI.Chat.ChatCompletionTool;
type OAIContentPart = OpenAI.Chat.ChatCompletionContentPart;

/**
 * Convert a single internal content block to an OpenAI content part.
 * Returns null for blocks that can't be represented (skipped).
 */
function blockToContentPart(b: any): OAIContentPart | null {

  if (b.type === 'text') {
    if (!b.text) return null;
    return { type: 'text', text: b.text } as OAIContentPart;
  }

  if (b.type === 'image') {
    const img = b as ImageBlock;
    return {
      type: 'image_url',
      image_url: {
        url: `data:${img.mimeType};base64,${img.data}`,
      },
    } as OAIContentPart;
  }

  if (b.type === 'document') {
    // Documents (PDF, Excel, etc.) — the model can't read raw base64 binary.
    // Send the filename and type so the model knows what was attached and can
    // ask the user to describe the contents or extract text client-side.
    const doc = b as DocumentBlock;
    return {
      type: 'text',
      text: `[User attached a file: "${doc.name}" (${doc.mimeType}). Please analyze this document and extract any AWS architecture components, services, instance types, storage requirements, or other infrastructure details that can be used to create a pricing estimate. If you cannot read the file directly, ask the user to describe the key components.]`,
    } as OAIContentPart;
  }

  return null;
}

/**
 * Convert our internal ClaudeMessage history to OpenAI message format.
 */
function toOAIMessages(messages: ClaudeMessage[]): OAIMessage[] {
  const result: OAIMessage[] = [];

  for (const msg of messages) {
    if (typeof msg.content === 'string') {
      result.push({ role: msg.role as 'user' | 'assistant', content: msg.content });
      continue;
    }

    // Separate tool_result blocks (become role=tool messages) from the rest
    const toolResults = msg.content.filter((b: any) => b.type === 'tool_result') as ToolResultBlock[];
    const otherBlocks = msg.content.filter((b: any) => b.type !== 'tool_result');

    // Tool results → individual role=tool messages
    for (const tr of toolResults) {
      result.push({
        role: 'tool',
        tool_call_id: tr.tool_use_id,
        content: tr.content,
      });
    }

    if (otherBlocks.length === 0) continue;

    // Check if there are tool_use blocks (assistant calling tools)
    const toolUseBlocks = otherBlocks.filter((b: any) => b.type === 'tool_use') as ToolUseBlock[];
    const textBlocks = otherBlocks.filter((b: any) => b.type !== 'tool_use');

    if (msg.role === 'assistant' && toolUseBlocks.length > 0) {
      // Assistant message with tool calls
      const textContent = textBlocks
        .map((b: any) => b.text)
        .filter(Boolean)
        .join('\n') || null;

      result.push({
        role: 'assistant',
        content: textContent,
        tool_calls: toolUseBlocks.map((tu) => ({
          id: tu.id,
          type: 'function' as const,
          function: {
            name: tu.name,
            arguments: JSON.stringify(tu.input),
          },
        })),
      });
    } else {
      // User or assistant message with content parts
      const parts = otherBlocks
        .map((b: any) => blockToContentPart(b as any))
        .filter((p): p is OAIContentPart => p !== null);

      if (parts.length === 0) continue;

      // If all parts are text, collapse to a single string
      const allText = parts.every((p) => p.type === 'text');
      const content = allText
        ? parts.map((p) => (p as { type: 'text'; text: string }).text).join('\n')
        : parts;

      result.push({ role: msg.role as 'user' | 'assistant', content } as OAIMessage);
    }
  }

  return result;
}

/**
 * Build the tools array from MCP tool definitions for the OpenAI API.
 */
function buildTools(): OAITool[] {
  return mcpManager.getToolDefinitions().map((t) => ({
    type: 'function' as const,
    function: {
      name: t.name,
      description: t.description ?? '',
      parameters: t.input_schema as Record<string, unknown>,
    },
  }));
}

/**
 * Run the LLM tool-call loop for the given conversation history.
 *
 * @param messages - The current conversation history (not mutated).
 * @returns The final assistant text response.
 */
export async function run(messages: ClaudeMessage[]): Promise<string> {
  let history = [...messages];
  const tools = buildTools();

  while (true) {
    const response = await getClient().chat.completions.create({
      model: MODEL_ID,
      messages: toOAIMessages(history),
      max_tokens: 65535,
      ...(tools.length > 0 ? { tools, tool_choice: 'auto' } : {}),
      reasoning_effort: 'none',
    } as any);

    const choice = response.choices[0];
    if (!choice) return '';

    const { finish_reason, message } = choice;

    if (finish_reason === 'stop' || finish_reason === 'length') {
      return message.content ?? '';
    }

    if (finish_reason === 'tool_calls' && message.tool_calls?.length) {
      // Build tool_use blocks for our internal history
      const toolUseBlocks: ToolUseBlock[] = message.tool_calls.map((tc: any) => ({
        type: 'tool_use' as const,
        id: tc.id,
        name: tc.function?.name ?? tc.name ?? '',
        input: JSON.parse(tc.function?.arguments ?? tc.arguments ?? '{}'),
      }));

      // Execute tool calls via MCPManager
      const toolResults = await mcpManager.executeToolCalls(toolUseBlocks);

      // Append assistant message + tool results to history, then loop
      history = [
        ...history,
        {
          role: 'assistant',
          content: [
            ...(message.content ? [{ type: 'text' as const, text: message.content }] : []),
            ...toolUseBlocks,
          ],
        } as ClaudeMessage,
        {
          role: 'user',
          content: toolResults,
        } as ClaudeMessage,
      ];
      continue;
    }

    // Fallback — return whatever content we have
    return message.content ?? '';
  }
}
