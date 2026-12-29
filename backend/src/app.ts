import express from 'express';
import { askChatAssistant } from './chat/chat-assistant.ts';
import { createChatRouter } from './chat/chat-router.ts';

/** Creates the server and connects the features. Each feature has its own folder and router. */
export function createApp() {
  const app = express();

  app.use(express.json());

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok' });
  });

  app.use('/api/messages', createChatRouter(askChatAssistant));

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Not found' });
  });

  return app;
}
