import express from 'express';
import type { ChatTurn } from './chat-assistant.ts';

interface Message extends ChatTurn {
  id: number;
  createdAt: string;
}

/** One line of the streamed response to POST /api/messages. */
type ChatEvent =
  | { type: 'delta'; text: string }
  | { type: 'done'; messages: Message[] }
  | { type: 'error' };

const MAX_MESSAGE_LENGTH = 1000;

/** `ask` yields the AI answer to the last turn of the conversation, piece by piece. */
export function createApp(ask: (conversation: ChatTurn[]) => AsyncIterable<string>) {
  const app = express();

  // In memory only: the history is lost when the server restarts.
  const messages: Message[] = [];

  const addMessage = (turn: ChatTurn, createdAt: string): Message => {
    const message = { id: messages.length + 1, ...turn, createdAt };
    messages.push(message);
    return message;
  };

  app.use(express.json());

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok' });
  });

  app.get('/api/messages', (_req, res) => {
    res.json(messages);
  });

  // Streams the AI answer as JSON lines, ending with the two saved messages.
  app.post('/api/messages', async (req, res) => {
    const text: unknown = req.body?.text;
    if (typeof text !== 'string' || !text.trim() || text.trim().length > MAX_MESSAGE_LENGTH) {
      res.status(400).json({ error: `text must be 1 to ${MAX_MESSAGE_LENGTH} characters` });
      return;
    }
    const question: ChatTurn = { role: 'user', text: text.trim() };
    const askedAt = new Date().toISOString();

    // If the user leaves, the answer is still finished and saved.
    const write = (event: ChatEvent) => {
      if (!res.destroyed) res.write(`${JSON.stringify(event)}\n`);
    };

    let answer = '';
    try {
      for await (const text of ask([...messages, question])) {
        if (!res.headersSent) res.status(201).type('application/x-ndjson');
        answer += text;
        write({ type: 'delta', text });
      }
      if (!answer.trim()) throw new Error('The AI returned no text');
    } catch (error) {
      // Nothing is saved, so the user can simply send the message again.
      console.error('AI request failed:', error instanceof Error ? error.message : error);
      if (res.headersSent) {
        write({ type: 'error' });
        res.end();
      } else {
        res.status(502).json({ error: 'Could not get an answer from the AI' });
      }
      return;
    }

    const saved = [
      addMessage(question, askedAt),
      addMessage({ role: 'assistant', text: answer.trim() }, new Date().toISOString()),
    ];
    write({ type: 'done', messages: saved });
    res.end();
  });

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Not found' });
  });

  return app;
}
