import type Groq from 'groq-sdk';
import { z } from 'zod';
import { getGroqClient, GROQ_MODEL } from './groq-client.ts';
import { describeTaskFields, Task } from '../tasks/task.ts';

export interface ChatTurn {
  role: 'user' | 'assistant';
  text: string;
}

/** A piece of the answer text, or the task in the user's message. */
export type AnswerPart =
  | { type: 'text'; text: string }
  /** `requested` is false when the user only mentioned the task and did not ask to create it. */
  | { type: 'task'; task: Task; requested: boolean };

/** What the AI sends about a task. The reply comes with it, so that one AI request is enough. */
const TaskReply = Task.extend({
  requested: z.boolean(),
  reply: z.string().trim().min(1),
});

const SYSTEM_PROMPT = `You are a friendly assistant in a small chat panel on a website.
Keep answers short unless the user asks for detail.
Write plain text without Markdown, because the panel does not render it.

First decide what the last message is:
1. A request to create, add or save a task, a to-do or a reminder, in any language: "Create a task to call Tom today", "Remind me to call Tom", "Make a task from that". Use the save_task tool with requested = true.
2. A message that mentions something the user has to do, without asking for a task: "I need to call Tom today", "Tomorrow I have a meeting", "Buy bread". Use the save_task tool with requested = false.
3. Anything else, such as greetings, thanks, questions, small talk and requests to you like "Tell me a joke". Do not use the tool, just answer.
If the user asks for a task but does not say what it is about, do not use the tool, ask them.
Never say that you created a task unless requested is true.
You cannot send reminders or notifications, so never promise to remind the user. You can only create a task.`;

const saveTaskTool = (): Groq.Chat.ChatCompletionTool => ({
  type: 'function',
  function: {
    name: 'save_task',
    description: `Saves the task that the last message asks for or mentions, together with your reply.
Use it once per message. If there are several tasks, save the first one.
${describeTaskFields(new Date())}
- requested: true if the user told you to create a task or a reminder, false if they only mentioned something they have to do.
- reply: your answer to the user, in the language of the message. If you mention the date, write the month as a word, like "7 August", so that the user can see how you understood it. If requested is true, confirm the task in one short sentence, and if they asked for several tasks, also ask them to send the others one by one. If requested is false, answer like a friend would and do not mention tasks.`,
    parameters: z.toJSONSchema(TaskReply),
  },
});

/**
 * Yields the AI answer to the last turn of the conversation, piece by piece, until `signal` stops it.
 * The AI decides if there is a task in that turn. If there is, the task is yielded too.
 */
export async function* askChatAssistant(
  conversation: ChatTurn[],
  signal: AbortSignal,
): AsyncGenerator<AnswerPart> {
  const stream = await getGroqClient().chat.completions.create(
    {
      model: GROQ_MODEL,
      max_completion_tokens: 4096,
      reasoning_effort: 'medium',
      include_reasoning: false,
      stream: true,
      tools: [saveTaskTool()],
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        ...conversation.map(({ role, text }) => ({ role, content: text })),
      ],
    },
    { signal },
  );

  let hasText = false;
  // The arguments of the tool call can arrive in several pieces.
  let toolArguments = '';
  for await (const chunk of stream) {
    const delta = chunk.choices[0]?.delta;
    if (delta?.content) {
      hasText = true;
      yield { type: 'text', text: delta.content };
    }
    for (const call of delta?.tool_calls ?? []) {
      // Only the first call counts, because a message has one task.
      if (call.index === 0) toolArguments += call.function?.arguments ?? '';
    }
  }
  if (!toolArguments) return;

  const { reply, requested, ...task } = TaskReply.parse(JSON.parse(toolArguments));
  yield { type: 'task', task, requested };
  // The reply arrives whole, so it is split into words to be shown like any other answer.
  if (!hasText) for (const text of reply.match(/\S+\s*/g) ?? []) yield { type: 'text', text };
}
