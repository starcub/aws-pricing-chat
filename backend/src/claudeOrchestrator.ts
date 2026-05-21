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
import { AnthropicBedrock } from '@anthropic-ai/bedrock-sdk';
import type { ClaudeMessage, ToolUseBlock, ToolResultBlock, ImageBlock, DocumentBlock } from './types.js';
import { mcpManager } from './MCPManager.js';

const SENSENOVA_MODEL_ID = 'sensenova-6.7-flash-lite';

// Cross-region inference profile ID — prefix is derived at runtime from the
// calling region so the same code works locally (us-*) and on ECS (ap-southeast-2).
const BEDROCK_MODEL_BASE = 'anthropic.claude-sonnet-4-6';

function getBedrockModelId(region: string): string {
  if (region.startsWith('us-')) return `us.${BEDROCK_MODEL_BASE}`;
  if (region.startsWith('eu-')) return `eu.${BEDROCK_MODEL_BASE}`;
  if (region.startsWith('ap-')) return `ap.${BEDROCK_MODEL_BASE}`;
  // Fallback: no cross-region prefix (direct model ID)
  return BEDROCK_MODEL_BASE;
}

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

// ---------------------------------------------------------------------------
// Bedrock / Anthropic helpers
// ---------------------------------------------------------------------------

type AnthropicContentBlock =
  | { type: 'text'; text: string }
  | { type: 'image'; source: { type: 'base64'; media_type: 'image/jpeg' | 'image/png' | 'image/gif' | 'image/webp'; data: string } }
  | { type: 'tool_use'; id: string; name: string; input: unknown }
  | { type: 'tool_result'; tool_use_id: string; content: string; is_error?: boolean };

type AnthropicMessageParam = {
  role: 'user' | 'assistant';
  content: string | AnthropicContentBlock[];
};

type AnthropicTool = {
  name: string;
  description?: string;
  input_schema: Record<string, unknown>;
};

function toAnthropicMessages(messages: ClaudeMessage[]): AnthropicMessageParam[] {
  const result: AnthropicMessageParam[] = [];

  for (const msg of messages) {
    if (typeof msg.content === 'string') {
      result.push({ role: msg.role as 'user' | 'assistant', content: msg.content });
      continue;
    }

    const toolResults = msg.content.filter((b: any) => b.type === 'tool_result') as ToolResultBlock[];
    const otherBlocks = msg.content.filter((b: any) => b.type !== 'tool_result');

    // Tool results → single user message with tool_result content blocks
    if (toolResults.length > 0) {
      result.push({
        role: 'user',
        content: toolResults.map((tr) => ({
          type: 'tool_result',
          tool_use_id: tr.tool_use_id,
          content: tr.content,
          ...(tr.is_error ? { is_error: true } : {}),
        })),
      });
    }

    if (otherBlocks.length === 0) continue;

    const toolUseBlocks = otherBlocks.filter((b: any) => b.type === 'tool_use') as ToolUseBlock[];
    const textBlocks = otherBlocks.filter((b: any) => b.type !== 'tool_use');

    if (msg.role === 'assistant' && toolUseBlocks.length > 0) {
      const content: AnthropicContentBlock[] = [];
      for (const tb of textBlocks) {
        if ((tb as any).text) content.push({ type: 'text', text: (tb as any).text });
      }
      for (const tu of toolUseBlocks) {
        content.push({ type: 'tool_use', id: tu.id, name: tu.name, input: tu.input });
      }
      result.push({ role: 'assistant', content });
    } else {
      const content: AnthropicContentBlock[] = [];
      for (const block of otherBlocks) {
        const b = block as any;
        if (b.type === 'text' && b.text) {
          content.push({ type: 'text', text: b.text });
        } else if (b.type === 'image') {
          const img = b as ImageBlock;
          content.push({
            type: 'image',
            source: {
              type: 'base64',
              media_type: img.mimeType,
              data: img.data,
            },
          });
        } else if (b.type === 'document') {
          const doc = b as DocumentBlock;
          content.push({
            type: 'text',
            text: `[User attached a file: "${doc.name}" (${doc.mimeType}). Please analyze this document and extract any AWS architecture components, services, instance types, storage requirements, or other infrastructure details that can be used to create a pricing estimate. If you cannot read the file directly, ask the user to describe the key components.]`,
          });
        }
      }
      if (content.length === 0) continue;
      result.push({ role: msg.role as 'user' | 'assistant', content });
    }
  }

  return result;
}

function buildAnthropicTools(): AnthropicTool[] {
  return mcpManager.getToolDefinitions().map((t) => ({
    name: t.name,
    description: t.description ?? '',
    input_schema: t.input_schema as Record<string, unknown>,
  }));
}

async function runWithBedrock(messages: ClaudeMessage[], bedrockApiKey: string): Promise<string> {
  // Basic format validation before hitting the network.
  if (!bedrockApiKey || bedrockApiKey.trim().length < 20) {
    throw new Error('Invalid Bedrock API key format. Please check your key and try again.');
  }

  // Use the task's AWS_REGION env var directly — the ap. model ID prefix must
  // match the calling region. ECS runs in ap-southeast-2, so ap. is correct.
  const awsRegion = process.env.BEDROCK_AWS_REGION || process.env.AWS_REGION || 'ap-southeast-2';

  const client = new AnthropicBedrock({
    apiKey: bedrockApiKey,
    awsRegion
  });

  let history = [...messages];
  const tools = buildAnthropicTools();

  while (true) {
    const response = await client.messages.create({
      model: getBedrockModelId(awsRegion),
      max_tokens: 8192,
      messages: toAnthropicMessages(history) as any,
      ...(tools.length > 0 ? { tools: tools as any, tool_choice: { type: 'auto' } as any } : {}),
    });

    const stopReason = response.stop_reason;
    const content = response.content;

    if (stopReason === 'end_turn' || stopReason === 'max_tokens') {
      return content.map((b: any) => b.text).filter(Boolean).join('\n');
    }

    if (stopReason === 'tool_use') {
      const toolUseBlocks: ToolUseBlock[] = content
        .filter((b: any) => b.type === 'tool_use')
        .map((b: any) => ({
          type: 'tool_use' as const,
          id: b.id,
          name: b.name,
          input: b.input,
        }));

      const toolResults = await mcpManager.executeToolCalls(toolUseBlocks);

      history = [
        ...history,
        {
          role: 'assistant',
          content: content.map((b: any) => {
            if (b.type === 'text') return { type: 'text' as const, text: b.text };
            if (b.type === 'tool_use') return { type: 'tool_use' as const, id: b.id, name: b.name, input: b.input };
            return b;
          }),
        } as ClaudeMessage,
        {
          role: 'user',
          content: toolResults,
        } as ClaudeMessage,
      ];
      continue;
    }

    return content.map((b: any) => b.text).filter(Boolean).join('\n') || '';
  }
}

/**
 * Run the LLM tool-call loop for the given conversation history.
 *
 * @param messages - The current conversation history (not mutated).
 * @param bedrockApiKey - When provided, uses Bedrock Claude Sonnet 4.6 instead of the default SenseNova model.
 * @returns The final assistant text response.
 */
export async function run(messages: ClaudeMessage[], bedrockApiKey?: string): Promise<string> {
  if (bedrockApiKey) {
    return runWithBedrock(messages, bedrockApiKey);
  }
  let history = [...messages];
  const tools = buildTools();

  while (true) {
    const response = await getClient().chat.completions.create({
      model: SENSENOVA_MODEL_ID,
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
