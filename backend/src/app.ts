import express from 'express';
import { askChatAssistant } from './chat/chat-assistant.ts';
import { createChatRouter } from './chat/chat-router.ts';
import { createTaskRouter } from './tasks/task-router.ts';
import { createTaskStore } from './tasks/task-store.ts';

/** Creates the server and connects the features. Each feature has its own folder and router. */
export function createApp() {
  const app = express();

  app.use(express.json());

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok' });
  });

  const taskStore = createTaskStore();
  app.use('/api/tasks', createTaskRouter(taskStore));
  app.use('/api/messages', createChatRouter(askChatAssistant, taskStore));

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Not found' });
  });

  return app;
}
