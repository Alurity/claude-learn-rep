import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, mock, test } from 'node:test';
import type { ChatTurn } from './chat-assistant.ts';
import { createApp } from './app.ts';

let server: Server;
let baseUrl: string;
const ask = mock.fn<(conversation: ChatTurn[]) => AsyncIterable<string>>();

beforeEach(async () => {
  ask.mock.resetCalls();
  ask.mock.mockImplementation(async function* (conversation) {
    yield 'answer to ';
    yield `${conversation.at(-1)?.text}`;
  });
  server = createApp(ask).listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  baseUrl = `http://localhost:${(server.address() as AddressInfo).port}`;
});

afterEach(() => {
  server.closeAllConnections();
  server.close();
});

function postMessage(body: unknown) {
  return fetch(`${baseUrl}/api/messages`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

async function readEvents(res: Response) {
  const lines = (await res.text()).trim().split('\n');
  return lines.map((line) => JSON.parse(line));
}

async function getHistory() {
  return (await fetch(`${baseUrl}/api/messages`)).json();
}

test('GET /api/health returns ok', async () => {
  const res = await fetch(`${baseUrl}/api/health`);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { status: 'ok' });
});

test('unknown API routes return a JSON 404', async () => {
  const res = await fetch(`${baseUrl}/api/nope`);
  assert.equal(res.status, 404);
  assert.deepEqual(await res.json(), { error: 'Not found' });
});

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
    yield 'first';
    await finished;
    yield ' second';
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
    yield 'first';
    await finished;
    yield ' second';
  });
  const reader = (await postMessage({ text: 'hello' })).body!.getReader();
  await reader.read();
  await reader.cancel();
  await new Promise((resolve) => setTimeout(resolve, 50));
  finish();
  while (!(await getHistory()).length) await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal((await getHistory())[1].text, 'first second');
});

test('nothing is saved when the answer breaks off', async (t) => {
  t.mock.method(console, 'error', () => {});
  ask.mock.mockImplementation(async function* () {
    yield 'first';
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

test('invalid messages are rejected', async () => {
  for (const body of [{}, { text: '  ' }, { text: 1 }, { text: 'a'.repeat(1001) }]) {
    assert.equal((await postMessage(body)).status, 400);
  }
  assert.equal(ask.mock.callCount(), 0);
});
