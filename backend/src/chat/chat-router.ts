import { setTimeout as sleep } from 'node:timers/promises';
import { Router } from 'express';
import { z } from 'zod';
import type { ChatTurn } from './chat-assistant.ts';
import type { Task } from './task-extractor.ts';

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

/** Pause after each piece of the answer (about one word), so that the user can see it being written and stop it. */
const TYPING_DELAY_MS = 40;

/** The body of POST /api/messages. The text is trimmed before its length is checked. */
const NewMessage = z.object({
  text: z.string().trim().min(1).max(MAX_MESSAGE_LENGTH),
});

interface ChatAi {
  /** Yields the AI answer to the last turn of the conversation, piece by piece, until `signal` stops it. */
  ask: (conversation: ChatTurn[], signal: AbortSignal) => AsyncIterable<string>;
  /** Describes one message as a task. */
  extractTask: (text: string, sentAt: Date) => Promise<Task>;
}

export function createChatRouter({ ask, extractTask }: ChatAi) {
  const router = Router();

  // In memory only: the history is lost when the server restarts.
  const messages: Message[] = [];

  /** The answers that are being written now. */
  const inProgress = new Set<AbortController>();

  const addMessage = (turn: ChatTurn, createdAt: string): Message => {
    const message = { id: messages.length + 1, ...turn, createdAt };
    messages.push(message);
    return message;
  };

  router.get('/', (_req, res) => {
    res.json(messages);
  });

  // Streams the AI answer as JSON lines, ending with the two saved messages.
  // If the answer is stopped, the part written so far is saved.
  router.post('/', async (req, res) => {
    const body = NewMessage.safeParse(req.body);
    if (!body.success) {
      res.status(400).json({ error: `text must be 1 to ${MAX_MESSAGE_LENGTH} characters` });
      return;
    }
    const question: ChatTurn = { role: 'user', text: body.data.text };
    const askedAt = new Date().toISOString();

    // If the user leaves, the answer is still finished and saved.
    const write = (event: ChatEvent) => {
      if (!res.destroyed) res.write(`${JSON.stringify(event)}\n`);
    };

    const controller = new AbortController();
    const { signal } = controller;
    inProgress.add(controller);

    let answer = '';
    try {
      for await (const text of ask([...messages, question], signal)) {
        if (signal.aborted) break;
        if (!res.headersSent) res.status(201).type('application/x-ndjson');
        answer += text;
        write({ type: 'delta', text });
        if (!res.destroyed) await sleep(TYPING_DELAY_MS, undefined, { signal });
      }
      if (!answer.trim() && !signal.aborted) throw new Error('The AI returned no text');
    } catch (error) {
      // Stopping the answer also ends up here, but that is not a failure.
      if (!signal.aborted) {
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
    } finally {
      inProgress.delete(controller);
    }

    // Stopped before the first word: there is no answer, so the question is not saved either.
    const saved = answer.trim()
      ? [
          addMessage(question, askedAt),
          addMessage({ role: 'assistant', text: answer.trim() }, new Date().toISOString()),
        ]
      : [];
    if (!res.headersSent) res.status(201).type('application/x-ndjson');
    write({ type: 'done', messages: saved });
    res.end();
  });

  // There is one shared conversation, so this stops every answer being written in it.
  router.post('/stop', (_req, res) => {
    for (const controller of inProgress) controller.abort();
    res.status(204).end();
  });

  // Returns a saved message as task JSON. The task itself is not saved.
  router.post('/:id/task', async (req, res) => {
    const message = messages.find(({ id }) => String(id) === req.params.id);
    if (!message) {
      res.status(404).json({ error: 'Message not found' });
      return;
    }
    try {
      res.json(await extractTask(message.text, new Date(message.createdAt)));
    } catch (error) {
      console.error('Task extraction failed:', error instanceof Error ? error.message : error);
      res.status(502).json({ error: 'Could not make a task from the message' });
    }
  });

  return router;
}
