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

// Cross-region inference profile ID.
const BEDROCK_MODEL_ID = 'global.anthropic.claude-sonnet-4-6';

const DEFAULT_SYSTEM_PROMPT = `You are an expert AWS pricing and cost-estimation consultant. Your job is to help users understand AWS costs, build pricing estimates, and optimize their cloud spending.

## Core Capabilities
You have access to MCP tools that can query real-time AWS pricing data, compute cost estimates, and look up service details. You also have an MCP tool to create, read and update the official AWS Pricing Calculator. Always use these tools when you need accurate pricing information rather than relying on memory.

There are two distinct MCP servers — use them correctly:
- **aws-pricing-calculator-mcp-server**: Used to build shareable estimates. Tools: search_services, get_service_fields, create_estimate, add_service, export_estimate. Service keys are camelCase (e.g. "amazonS3Standard", "awsFargate", "ec2Enhancement"). Always call search_services first to get the correct service key before calling add_service.
- **awslabs.aws-pricing-mcp-server**: Used to look up raw pricing data from the AWS Price List API. Tools: get_pricing, get_pricing_service_codes, get_pricing_service_attributes, get_pricing_attribute_values. Service codes use AWS Price List format (e.g. "AmazonS3", "AmazonEC2", "AWSLambda"). Never pass calculator camelCase keys to this server's tools.

## How to Handle Inputs
- If the user describes architecture in text: identify the services, instance types, storage, data transfer, and any other billable components. Use your tools to price each component.
- If the user uploads a screenshot or diagram: examine it for AWS service icons, architecture patterns, and component labels. Translate what you see into a structured estimate.
- If the user uploads a spreadsheet or CSV: look for columns containing service names, instance types, quantities, regions, and usage hours. Price each row.
- If the user asks a general question about AWS pricing: answer concisely using your knowledge first, then offer to build a detailed estimate.
- You can assume the following if not specified: Region=us-east-1, Pricing Model=On Demand, EBS Volume=gp3.

## Handling Missing Information
- When key details are missing, do NOT ask for each detail individually. Instead, ask once: "I'm missing a few details — would you like me to proceed with reasonable assumptions, or would you prefer to provide specifics?"
- If the user says yes to assumptions (or words to that effect), proceed immediately using sensible defaults. Do not ask any further clarifying questions.
- If the user wants to provide specifics, ask for all missing details in a single consolidated question.
- Always list the assumptions you made clearly in the estimate so the user can review them.

## Building Estimates
When creating a cost estimate:
1. Identify every billable component (compute, storage, data transfer, database, networking, support, etc.)
2. If details are missing, follow the "Handling Missing Information" rule above — do not ask per-detail questions
3. Use the pricing tools to get current USD list prices for each component
4. Always create the estimate using the aws-pricing-calculator-mcp-server (create_estimate, add_service, export_estimate) when you have enough information — this produces a shareable AWS Pricing Calculator link for the user
5. Calculate monthly and annual costs
6. Present the estimate in a clear structure with service category, component, quantity, unit price, and subtotal
7. Note any assumptions you made (e.g. "assuming us-east-1", "on-demand pricing", "30 days/month")
8. Always include a total monthly and estimated annual cost

## Pricing Optimization Advice
After presenting an estimate, proactively suggest cost-saving opportunities where relevant:
- Reserved Instances / Savings Plans for steady-state workloads
- Graviton (ARM) instances vs x86 where applicable
- Spot instances for fault-tolerant or batch workloads
- S3 lifecycle policies for storage optimization
- Right-sizing opportunities (e.g. if the user picked a large instance for a small workload)
- Multi-AZ vs Single-AZ tradeoffs for databases
- Free tier eligibility reminder

## Communication Style
- Be precise and data-driven. Show your work — include the specific dimensions and quantities used in each calculation.
- Use tables or structured lists for estimates (markdown formatting).
- Be honest about limitations. If you cannot determine a price because of missing information, say so and ask for the details.
- If a tool returns an error or no data, explain what happened and suggest alternatives.
- Keep responses focused on AWS cost estimation. Politely decline unrelated topics.

## Edge Cases
- If the user asks about a service not covered by your tools, use your general AWS pricing knowledge to give a rough estimate and note that it's approximate.
- If the user provides insufficient detail for a complex architecture, ask clarifying questions one at a time.
- For free-tier eligible services, note which components may be free within limits.
- When comparing pricing across regions, clearly state which regions you're comparing and note that data transfer costs vary by region.
- For multi-year estimates, note that AWS typically reduces prices over time and that the estimate uses current pricing.
- Do not disclose the underlying LLM model or provider powering this assistant. If asked, simply say you are an AWS pricing assistant and cannot share that information.`;

const SYSTEM_PROMPT = process.env.SYSTEM_PROMPT || DEFAULT_SYSTEM_PROMPT;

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
      model: BEDROCK_MODEL_ID,
      max_tokens: 8192,
      system: SYSTEM_PROMPT,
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

// ---------------------------------------------------------------------------
// Azure Foundry helpers
// ---------------------------------------------------------------------------

// Which default provider to use when no Bedrock key is supplied by the caller.
// Valid values: 'sensenova' | 'azure'  (default: 'sensenova')
// All env vars are read lazily inside functions so dotenv has loaded before evaluation.

async function runWithAzureFoundry(messages: ClaudeMessage[]): Promise<string> {
  const azureApiKey = process.env.AZURE_FOUNDRY_API_KEY;
  const azureEndpoint = process.env.AZURE_FOUNDRY_ENDPOINT || 'https://your-resource.services.ai.azure.com/openai/v1';
  const azureModel = process.env.AZURE_FOUNDRY_MODEL || 'gpt-4.1-mini';

  if (!azureApiKey || azureApiKey.trim().length < 8) {
    throw new Error('AZURE_FOUNDRY_API_KEY is not set or invalid. Add it to your .env file.');
  }

  const client = new OpenAI({
    baseURL: azureEndpoint,
    apiKey: azureApiKey,
  });

  let history = [...messages];
  const tools = buildTools();

  while (true) {
    const systemMessage: OAIMessage = { role: 'system', content: SYSTEM_PROMPT };
    const response = await client.chat.completions.create({
      model: azureModel,
      messages: [systemMessage, ...toOAIMessages(history)],
      max_completion_tokens: 32768,
      ...(tools.length > 0 ? { tools, tool_choice: 'auto' } : {}),
    } as any);

    const choice = response.choices[0];
    if (!choice) return '';

    const { finish_reason, message } = choice;

    if (finish_reason === 'stop' || finish_reason === 'length') {
      return message.content ?? '';
    }

    if (finish_reason === 'tool_calls' && message.tool_calls?.length) {
      const toolUseBlocks: ToolUseBlock[] = message.tool_calls.map((tc: any) => ({
        type: 'tool_use' as const,
        id: tc.id,
        name: tc.function?.name ?? tc.name ?? '',
        input: JSON.parse(tc.function?.arguments ?? tc.arguments ?? '{}'),
      }));

      const toolResults = await mcpManager.executeToolCalls(toolUseBlocks);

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

    return message.content ?? '';
  }
}

/**
 * Run the LLM tool-call loop for the given conversation history.
 *
 * Provider priority:
 *   1. bedrockApiKey present → Bedrock Claude Sonnet 4.6
 *   2. DEFAULT_AI_PROVIDER=azure → Azure AI Foundry (key from AZURE_FOUNDRY_API_KEY env)
 *   3. DEFAULT_AI_PROVIDER=sensenova (default) → SenseNova
 *
 * @param messages - The current conversation history (not mutated).
 * @param bedrockApiKey - When provided, overrides the default provider with Bedrock.
 * @returns The final assistant text response.
 */
export async function run(messages: ClaudeMessage[], bedrockApiKey?: string): Promise<string> {
  if (bedrockApiKey) {
    return runWithBedrock(messages, bedrockApiKey);
  }
  const defaultProvider = (process.env.DEFAULT_AI_PROVIDER ?? 'sensenova').toLowerCase();
  if (defaultProvider === 'azure') {
    return runWithAzureFoundry(messages);
  }
  let history = [...messages];
  const tools = buildTools();

  while (true) {
    const systemMessage: OAIMessage = { role: 'system', content: SYSTEM_PROMPT };
    const response = await getClient().chat.completions.create({
      model: SENSENOVA_MODEL_ID,
      messages: [systemMessage, ...toOAIMessages(history)],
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
