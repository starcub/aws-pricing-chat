export interface AttachmentMeta {
  name: string;
  mimeType: string;
}

export interface Message {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  isError?: boolean;
  attachments?: AttachmentMeta[];
}

export interface FilePayload {
  name: string;
  mimeType: string;
  data: string; // base64
}

export interface ChatRequest {
  messages: Message[];
  attachments?: FilePayload[];
}

export interface SendMessageRequest {
  message: string;
  attachments?: FilePayload[];
  bedrockApiKey?: string;
}

export interface ChatResponse {
  message: string;
}
