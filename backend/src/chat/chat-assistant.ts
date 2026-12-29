import { getGroqClient, GROQ_MODEL } from './groq-client.ts';

export interface ChatTurn {
  role: 'user' | 'assistant';
  text: string;
}

const SYSTEM_PROMPT = `You are a friendly assistant in a small chat panel on a website.
Keep answers short unless the user asks for detail.
Write plain text without Markdown, because the panel does not render it.`;

/** Yields the AI answer to the last turn of the conversation, piece by piece, until `signal` stops it. */
export async function* askChatAssistant(
  conversation: ChatTurn[],
  signal: AbortSignal,
): AsyncGenerator<string> {
  const stream = await getGroqClient().chat.completions.create(
    {
      model: GROQ_MODEL,
      max_completion_tokens: 4096,
      reasoning_effort: 'low',
      include_reasoning: false,
      stream: true,
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        ...conversation.map(({ role, text }) => ({ role, content: text })),
      ],
    },
    { signal },
  );

  for await (const chunk of stream) {
    const text = chunk.choices[0]?.delta.content;
    if (text) yield text;
  }
}
