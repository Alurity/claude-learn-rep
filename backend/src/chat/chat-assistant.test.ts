import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { askChatAssistant } from './chat-assistant.ts';
import { getGroqClient } from './groq-client.ts';

process.env['GROQ_API_KEY'] ??= 'test';

/** Makes the AI answer with these pieces and returns what the assistant yields. */
async function ask(t: TestContext, deltas: object[]) {
  t.mock.method(getGroqClient().chat.completions, 'create', async function* () {
    for (const delta of deltas) yield { choices: [{ delta }] };
  } as never);
  const parts = [];
  for await (const part of askChatAssistant(
    [{ role: 'user', text: 'hello' }],
    new AbortController().signal,
  )) {
    parts.push(part);
  }
  return parts;
}

const toolCall = (args: string) => ({ tool_calls: [{ index: 0, function: { arguments: args } }] });

test('a normal answer has no task', async (t) => {
  assert.deepEqual(await ask(t, [{ content: 'Hi ' }, { content: 'there' }, {}]), [
    { type: 'text', text: 'Hi ' },
    { type: 'text', text: 'there' },
  ]);
});

test('a tool call that arrives in pieces becomes a task and a reply', async (t) => {
  const task = { title: 'Call Anna', dueDate: '2026-12-30', priority: 'high' };
  const args = JSON.stringify({ ...task, requested: true, reply: 'All done' });
  assert.deepEqual(await ask(t, [toolCall(args.slice(0, 20)), toolCall(args.slice(20))]), [
    { type: 'task', task, requested: true },
    { type: 'text', text: 'All ' },
    { type: 'text', text: 'done' },
  ]);
});

test('a task that does not match the schema is rejected', async (t) => {
  const task = { title: 'Call Anna', dueDate: 'tomorrow', priority: 'high' };
  const args = { ...task, requested: true, reply: 'Done' };
  await assert.rejects(ask(t, [toolCall(JSON.stringify(args))]), { name: 'ZodError' });
});
