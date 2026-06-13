import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import type { Message, AttachmentMeta } from './types';
import { MessageThread } from './components/MessageThread';
import { InputBar } from './components/InputBar';
import { sendMessage, resetSession } from './chatApi';

function generateId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}

// AWS smile SVG logo mark
function AwsLogo() {
  return (
    <svg className="app__logo" viewBox="0 0 32 32" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <rect width="32" height="32" rx="4" fill="#232F3E"/>
      <path d="M9 20.5c3.9 1.8 8.3 2.8 13 2.8" stroke="#FF9900" strokeWidth="2" strokeLinecap="round"/>
      <path d="M20.5 21.5l2.5 1.8-2.5 1.2" stroke="#FF9900" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
      <text x="5" y="17" fontFamily="Arial" fontWeight="bold" fontSize="10" fill="white">AWS</text>
    </svg>
  );
}

const EXAMPLE_PROMPTS = [
  'Create an estimate for 5x t3.medium EC2 in us-east-1',
  'Create a cost estimate for a serverless API with 50M requests/month in Singapore',
  'What is the cost for RDS PostgreSQL db.r6g.large, Multi-AZ in Sydney'
];

function App() {
  const [messages, setMessages] = useState<Message[]>(() => {
    try {
      const saved = sessionStorage.getItem('chat:messages');
      return saved ? JSON.parse(saved) : [];
    } catch { return []; }
  });
  const [isLoading, setIsLoading] = useState(false);
  const [inputText, setInputText] = useState('');
  const [menuOpen, setMenuOpen] = useState(false);
  const [bedrockApiKey, setBedrockApiKey] = useState(() => {
    try { return sessionStorage.getItem('chat:bedrockKey') ?? ''; } catch { return ''; }
  });

  useEffect(() => {
    sessionStorage.setItem('chat:messages', JSON.stringify(messages));
  }, [messages]);

  useEffect(() => {
    sessionStorage.setItem('chat:bedrockKey', bedrockApiKey);
  }, [bedrockApiKey]);

  async function handleSubmit(text: string, files: File[]) {
    setInputText('');
    const attachments: AttachmentMeta[] = files.map((f) => ({
      name: f.name,
      mimeType: f.type || 'application/octet-stream',
    }));

    const userMessage: Message = {
      id: generateId(),
      role: 'user',
      content: text,
      attachments: attachments.length > 0 ? attachments : undefined,
    };
    setMessages((prev) => [...prev, userMessage]);
    setIsLoading(true);

    try {
      const responseText = await sendMessage(text, files, bedrockApiKey);
      setMessages((prev) => [
        ...prev,
        { id: generateId(), role: 'assistant', content: responseText },
      ]);
    } catch (err) {
      const errorText = err instanceof Error ? err.message : 'An unexpected error occurred.';
      setMessages((prev) => [
        ...prev,
        { id: generateId(), role: 'assistant', content: errorText, isError: true },
      ]);
    } finally {
      setIsLoading(false);
    }
  }

  async function handleReset() {
    try {
      await resetSession();
    } catch {
      // best-effort
    }
    setMessages([]);
    setInputText('');
    sessionStorage.removeItem('chat:messages');
  }

  const isEmpty = messages.length === 0;

  return (
    <div className="app">
      <header className="app__header">
        <div className="app__header-left">
          <button
            type="button"
            className={`app__hamburger ${menuOpen ? 'app__hamburger--open' : ''}`}
            onClick={() => setMenuOpen(!menuOpen)}
            aria-label="Toggle menu"
            aria-expanded={menuOpen}
          >
            <span className="app__hamburger-icon">
              <span></span>
              <span></span>
              <span></span>
            </span>
            {menuOpen && (
              <nav className={`app__menu ${menuOpen ? 'app__menu--open' : ''}`}>
                <Link to="/how-it-works" className="app__menu-link" onClick={() => setMenuOpen(false)}>
                  <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
                    <path d="M8 1a7 7 0 100 14A7 7 0 008 1zm0 13A6 6 0 118 2a6 6 0 010 12zM7 4h2v5H7V4zm0 6h2v2H7v-2z"/>
                  </svg>
                  How it Works
                </Link>
                <Link to="/about" className="app__menu-link" onClick={() => setMenuOpen(false)}>
                  <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
                    <path d="M8 1a7 7 0 100 14A7 7 0 008 1zm0 13A6 6 0 118 2a6 6 0 010 12zM7 4h2v5H7V4zm0 6h2v2H7v-2z"/>
                  </svg>
                  About
                </Link>
              </nav>
            )}
          </button>
          <a href="/" className="app__header-logo">
            <AwsLogo />
            <h1 className="app__title">
              AWS <span>Pricing</span> Chat
            </h1>
          </a>
        </div>
        <button
          type="button"
          className="app__reset"
          onClick={handleReset}
          disabled={isLoading}
          aria-label="Start a new conversation"
          title="Start a new conversation"
        >
          {/* Refresh / new-chat icon */}
          <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true" style={{ flexShrink: 0 }}>
            <path d="M13.65 2.35A8 8 0 1 0 15 8h-1.5a6.5 6.5 0 1 1-1.1-3.6L10 6h5V1l-1.35 1.35z"/>
          </svg>
          New Chat
        </button>
      </header>

      <div className="app__bedrock-bar">
        <label className="app__bedrock-label">
          <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
            <path d="M8 1a7 7 0 100 14A7 7 0 008 1zM7 4h2v5H7V4zm0 6h2v2H7v-2z"/>
          </svg>
          Bedrock API Key
        </label>
        <input
          type="password"
          className="app__bedrock-input"
          value={bedrockApiKey}
          onChange={(e) => setBedrockApiKey(e.target.value)}
          placeholder="Enter your Bedrock API Key to use Claude Sonnet 4.6. Leave empty to use default model."
          aria-label="Bedrock API Key"
        />
        {bedrockApiKey && (
          <span className="app__bedrock-active">
            Using Claude Sonnet 4.6 via Bedrock
            <button
              type="button"
              className="app__bedrock-clear"
              onClick={() => setBedrockApiKey('')}
              aria-label="Switch to default model"
            >
              Use Default Model
            </button>
          </span>
        )}
      </div>

      {isEmpty ? (
        <div className="app__welcome">
          <div className="app__welcome-icon">💰</div>
          <h2>AWS Cost Estimator</h2>
          <p>
            Describe your architecture in plain English, attach a diagram or spreadsheet,
            and get an instant AWS pricing estimate.
          </p>
          <div className="app__welcome-chips">
            {EXAMPLE_PROMPTS.map((p) => (
              <button
                key={p}
                type="button"
                className="app__welcome-chip"
                onClick={() => setInputText(p)}
              >
                {p}
              </button>
            ))}
          </div>
        </div>
      ) : (
        <MessageThread messages={messages} isLoading={isLoading} />
      )}

      <InputBar onSubmit={handleSubmit} isLoading={isLoading} value={inputText} onChangeText={setInputText} />
    </div>
  );
}

export default App;
