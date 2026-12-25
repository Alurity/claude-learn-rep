import { askChatAssistant } from './chat-assistant.ts';
import { createApp } from './app.ts';

const port = Number(process.env['PORT'] ?? 3000);

createApp(askChatAssistant).listen(port, (error) => {
  if (error) throw error;
  console.log(`Backend listening on http://localhost:${port}`);
});
