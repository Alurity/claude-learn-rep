import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, mock, test } from 'node:test';
import express from 'express';
import type { AnswerPart, ChatTurn } from './chat-assistant.ts';
import { createChatRouter } from './chat-router.ts';
import { createTaskStore, type TaskStore } from '../tasks/task-store.ts';
import type { Task } from '../tasks/task.ts';

let server: Server;
let baseUrl: string;
let taskStore: TaskStore;
const ask = mock.fn<(conversation: ChatTurn[], signal: AbortSignal) => AsyncIterable<AnswerPart>>();

beforeEach(async () => {
  ask.mock.resetCalls();
  ask.mock.mockImplementation(async function* (conversation) {
    yield textPart('answer to ');
    yield textPart(`${conversation.at(-1)?.text}`);
  });
  taskStore = createTaskStore();
  server = express()
    .use(express.json())
    .use('/api/messages', createChatRouter(ask, taskStore))
    .listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  baseUrl = `http://localhost:${(server.address() as AddressInfo).port}`;
});

afterEach(() => {
  server.closeAllConnections();
  server.close();
});

function textPart(text: string): AnswerPart {
  return { type: 'text', text };
}

function postMessage(body: unknown) {
  return fetch(`${baseUrl}/api/messages`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

function stopAnswer() {
  return fetch(`${baseUrl}/api/messages/stop`, { method: 'POST' });
}

async function readEvents(res: Response) {
  const lines = (await res.text()).trim().split('\n');
  return lines.map((line) => JSON.parse(line));
}

async function getHistory() {
  return (await fetch(`${baseUrl}/api/messages`)).json();
}

test('the AI answer is streamed, then both messages are saved', async () => {
  const res = await postMessage({ text: ' hello ' });
  assert.equal(res.status, 201);
  const events = await readEvents(res);
  assert.deepEqual(events.slice(0, 2), [
    { type: 'delta', text: 'answer to ' },
    { type: 'delta', text: 'hello' },
  ]);
  assert.equal(events[2].type, 'done');
  const [question, answer] = events[2].messages;
  assert.equal(question.role, 'user');
  assert.equal(question.text, 'hello');
  assert.equal(answer.role, 'assistant');
  assert.equal(answer.text, 'answer to hello');
  assert.deepEqual(await getHistory(), [question, answer]);
});

test('the AI receives the earlier conversation', async () => {
  await (await postMessage({ text: 'one' })).text();
  await (await postMessage({ text: 'two' })).text();
  const conversation = ask.mock.calls[1]?.arguments[0].map(({ role, text }) => ({ role, text }));
  assert.deepEqual(conversation, [
    { role: 'user', text: 'one' },
    { role: 'assistant', text: 'answer to one' },
    { role: 'user', text: 'two' },
  ]);
});

test('each piece is sent before the answer is finished', { timeout: 5000 }, async () => {
  let finish = () => {};
  const finished = new Promise<void>((resolve) => (finish = resolve));
  ask.mock.mockImplementation(async function* () {
    yield textPart('first');
    await finished;
    yield textPart(' second');
  });
  const reader = (await postMessage({ text: 'hello' })).body!.getReader();
  const { value } = await reader.read();
  assert.deepEqual(JSON.parse(new TextDecoder().decode(value)), { type: 'delta', text: 'first' });
  finish();
  while (!(await reader.read()).done);
  assert.equal((await getHistory())[1].text, 'first second');
});

test('the answer is saved even if the user leaves early', { timeout: 5000 }, async () => {
  let finish = () => {};
  const finished = new Promise<void>((resolve) => (finish = resolve));
  ask.mock.mockImplementation(async function* () {
    yield textPart('first');
    await finished;
    yield textPart(' second');
  });
  const reader = (await postMessage({ text: 'hello' })).body!.getReader();
  await reader.read();
  await reader.cancel();
  await new Promise((resolve) => setTimeout(resolve, 50));
  finish();
  while (!(await getHistory()).length) await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal((await getHistory())[1].text, 'first second');
});

test('stopping saves the part of the answer written so far', { timeout: 5000 }, async () => {
  ask.mock.mockImplementation(async function* () {
    for (let i = 0; i < 1000; i++) yield textPart('word ');
  });
  const reader = (await postMessage({ text: 'hello' })).body!.getReader();
  const decoder = new TextDecoder();
  let body = decoder.decode((await reader.read()).value);
  assert.equal((await stopAnswer()).status, 204);
  for (let part; !(part = await reader.read()).done; ) body += decoder.decode(part.value);

  const events = body.trim().split('\n').map((line) => JSON.parse(line));
  const shown = events.slice(0, -1).map(({ text }) => text).join('');
  assert.ok(events.length < 100);
  assert.equal(events.at(-1).type, 'done');
  assert.equal(events.at(-1).messages[1].text, shown.trim());
  assert.deepEqual(await getHistory(), events.at(-1).messages);
});

test('stopping before the first word saves nothing', { timeout: 5000 }, async () => {
  let asked = () => {};
  const waiting = new Promise<void>((resolve) => (asked = resolve));
  ask.mock.mockImplementation(async function* (_conversation, signal) {
    asked();
    await new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)));
    yield textPart('too late');
  });
  const response = postMessage({ text: 'hello' });
  await waiting;
  await stopAnswer();
  assert.deepEqual(await readEvents(await response), [{ type: 'done', messages: [] }]);
  assert.deepEqual(await getHistory(), []);
});

test('nothing is saved when the answer breaks off', async (t) => {
  t.mock.method(console, 'error', () => {});
  ask.mock.mockImplementation(async function* () {
    yield textPart('first');
    throw new Error('connection lost');
  });
  const events = await readEvents(await postMessage({ text: 'hello' }));
  assert.deepEqual(events, [{ type: 'delta', text: 'first' }, { type: 'error' }]);
  assert.deepEqual(await getHistory(), []);
});

test('nothing is saved when the AI fails', async (t) => {
  t.mock.method(console, 'error', () => {});
  ask.mock.mockImplementation(async function* () {
    throw new Error('no key');
  });
  assert.equal((await postMessage({ text: 'hello' })).status, 502);
  assert.deepEqual(await getHistory(), []);
});

test('a task created by the AI is saved with the message', async () => {
  const task: Task = { title: 'Call Anna', dueDate: '2026-12-30', priority: 'high' };
  ask.mock.mockImplementation(async function* () {
    yield { type: 'task', task, requested: true };
    yield textPart('Done');
  });
  const events = await readEvents(await postMessage({ text: 'create a task: call Anna' }));
  assert.deepEqual(events[0], { type: 'delta', text: 'Done' });
  const [question, answer] = events[1].messages;
  assert.deepEqual(question.task, { id: 1, ...task });
  assert.deepEqual(taskStore.list(), [question.task]);
  assert.equal('task' in answer, false);
  assert.deepEqual(await getHistory(), [question, answer]);
});

test('a task that the user only mentioned is saved as a suggestion', async () => {
  const task: Task = { title: 'Call Anna', dueDate: null, priority: 'medium' };
  ask.mock.mockImplementation(async function* () {
    yield { type: 'task', task, requested: false };
    yield textPart('Good luck');
  });
  await (await postMessage({ text: 'I need to call Anna' })).text();
  const [question] = await getHistory();
  assert.deepEqual(question.suggestedTask, task);
  assert.equal('task' in question, false);
  assert.deepEqual(taskStore.list(), []);
});

test('a suggested task can be made into a created one', async () => {
  const task: Task = { title: 'Call Anna', dueDate: null, priority: 'medium' };
  ask.mock.mockImplementation(async function* () {
    yield { type: 'task', task, requested: false };
    yield textPart('Good luck');
  });
  await (await postMessage({ text: 'I need to call Anna' })).text();
  const makeTask = (id: number) =>
    fetch(`${baseUrl}/api/messages/${id}/task`, { method: 'POST' });

  // The second request must change nothing.
  for (let i = 0; i < 2; i++) {
    const res = await makeTask(1);
    assert.equal(res.status, 200);
    const [question] = await getHistory();
    assert.deepEqual(await res.json(), question);
    assert.deepEqual(question.task, { id: 1, ...task });
    assert.deepEqual(taskStore.list(), [question.task]);
    assert.equal('suggestedTask' in question, false);
  }

  // Message 2 is the answer, which has no task, and message 99 does not exist.
  for (const id of [2, 99]) assert.equal((await makeTask(id)).status, 404);
});

test('invalid messages are rejected', async () => {
  for (const body of [{}, { text: '  ' }, { text: 1 }, { text: 'a'.repeat(1001) }]) {
    assert.equal((await postMessage(body)).status, 400);
  }
  assert.equal(ask.mock.callCount(), 0);
});
