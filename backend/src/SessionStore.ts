/**
 * SessionStore — singleton in-memory conversation history.
 *
 * Holds the full Claude message history for the single active session.
 * All state is process-local; no persistence across restarts.
 *
 * Requirements: 4.3, 8.1, 8.3, 8.4
 */

import type { ClaudeMessage } from './types';

class SessionStore {
  private messages: ClaudeMessage[] = [];

  /**
   * Append a message to the end of the conversation history.
   * @param msg - The ClaudeMessage to add.
   */
  append(msg: ClaudeMessage): void {
    this.messages.push(msg);
  }

  /**
   * Return a shallow copy of the full conversation history in insertion order.
   */
  getAll(): ClaudeMessage[] {
    return [...this.messages];
  }

  /**
   * Clear the conversation history, resetting it to an empty array.
   * Satisfies Requirement 8.4: the backend clears in-memory session state
   * when a reset is requested.
   */
  clear(): void {
    this.messages = [];
  }
}

// Export a single shared instance (singleton).
export const sessionStore = new SessionStore();
