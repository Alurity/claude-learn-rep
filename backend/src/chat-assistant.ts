import Groq from 'groq-sdk';

export interface ChatTurn {
  role: 'user' | 'assistant';
  text: string;
}

const SYSTEM_PROMPT = `You are a friendly assistant in a small chat panel on a website.
Keep answers short unless the user asks for detail.
Write plain text without Markdown, because the panel does not render it.`;

let client: Groq | undefined;

/** Yields the AI answer to the last turn of the conversation, piece by piece. */
export async function* askChatAssistant(conversation: ChatTurn[]): AsyncGenerator<string> {
  // Created on first use, because the constructor throws when GROQ_API_KEY is missing
  // and the rest of the backend should work without it.
  client ??= new Groq({ timeout: 60_000, maxRetries: 1 });

  const stream = await client.chat.completions.create({
    model: 'openai/gpt-oss-120b',
    max_completion_tokens: 4096,
    reasoning_effort: 'low',
    include_reasoning: false,
    stream: true,
    messages: [
      { role: 'system', content: SYSTEM_PROMPT },
      ...conversation.map(({ role, text }) => ({ role, content: text })),
    ],
  });

  for await (const chunk of stream) {
    const text = chunk.choices[0]?.delta.content;
    if (text) yield text;
  }
}
