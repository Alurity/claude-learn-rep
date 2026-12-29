import { setTimeout as sleep } from 'node:timers/promises';
import { Router } from 'express';
import { z } from 'zod';
import type { AnswerPart, ChatTurn } from './chat-assistant.ts';
import type { CreatedTask, TaskStore } from '../tasks/task-store.ts';
import type { Task } from '../tasks/task.ts';

interface Message extends ChatTurn {
  id: number;
  createdAt: string;
  /** The created task: the user asked for it in this message, or made it from the suggestion. */
  task?: CreatedTask;
  /** The task that the user only mentioned in this message and has not created yet. */
  suggestedTask?: Task;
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

/**
 * `ask` yields the AI answer to the last turn of the conversation, piece by piece, until `signal` stops it.
 * If there is a task in that turn, it also yields the task.
 * The tasks that the user creates in the chat are saved in `taskStore`.
 */
export function createChatRouter(
  ask: (conversation: ChatTurn[], signal: AbortSignal) => AsyncIterable<AnswerPart>,
  taskStore: Pick<TaskStore, 'create'>,
) {
  const router = Router();

  // In memory only: the history is lost when the server restarts.
  const messages: Message[] = [];

  /** The answers that are being written now. */
  const inProgress = new Set<AbortController>();

  const addMessage = (turn: Omit<Message, 'id' | 'createdAt'>, createdAt: string): Message => {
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
    let taskPart: Extract<AnswerPart, { type: 'task' }> | undefined;
    try {
      for await (const part of ask([...messages, question], signal)) {
        if (signal.aborted) break;
        if (part.type === 'task') {
          taskPart = part;
          continue;
        }
        const { text } = part;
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

    const taskFields = (): Pick<Message, 'task' | 'suggestedTask'> => {
      if (!taskPart) return {};
      return taskPart.requested
        ? { task: taskStore.create(taskPart.task) }
        : { suggestedTask: taskPart.task };
    };
    // Stopped before the first word: there is no answer, so the question is not saved either.
    const saved = answer.trim()
      ? [
          addMessage({ ...question, ...taskFields() }, askedAt),
          addMessage({ role: 'assistant', text: answer.trim() }, new Date().toISOString()),
        ]
      : [];
    if (!res.headersSent) res.status(201).type('application/x-ndjson');
    write({ type: 'done', messages: saved });
    res.end();
  });

  // Turns the suggested task of a message into a created one. Repeating the request changes nothing.
  router.post('/:id/task', (req, res) => {
    const message = messages.find(({ id }) => String(id) === req.params.id);
    if (message?.suggestedTask) {
      message.task = taskStore.create(message.suggestedTask);
      delete message.suggestedTask;
    }
    if (!message?.task) {
      res.status(404).json({ error: 'There is no task in this message' });
      return;
    }
    res.json(message);
  });

  // There is one shared conversation, so this stops every answer being written in it.
  router.post('/stop', (_req, res) => {
    for (const controller of inProgress) controller.abort();
    res.status(204).end();
  });

  return router;
}
