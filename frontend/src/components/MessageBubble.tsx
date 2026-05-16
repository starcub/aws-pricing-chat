import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Message } from '../types';

interface MessageBubbleProps {
  message: Message;
}

export function MessageBubble({ message }: MessageBubbleProps) {
  const classes = [
    'bubble',
    message.role === 'user' ? 'bubble--user' : 'bubble--assistant',
    message.isError ? 'bubble--error' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div className={classes}>
      <div className="bubble__content">
        <ReactMarkdown
          remarkPlugins={[remarkGfm]}
          components={{
            // Open links in a new tab safely
            a: ({ href, children }) => (
              <a href={href} target="_blank" rel="noopener noreferrer">
                {children}
              </a>
            ),
          }}
        >
          {message.content}
        </ReactMarkdown>
      </div>
      {message.attachments && message.attachments.length > 0 && (
        <ul className="bubble__attachments">
          {message.attachments.map((attachment) => (
            <li key={attachment.name} className="bubble__attachment">
              {attachment.name}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
