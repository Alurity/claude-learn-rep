import Groq from 'groq-sdk';

export const GROQ_MODEL = 'openai/gpt-oss-120b';

let client: Groq | undefined;

export function getGroqClient(): Groq {
  // Created on first use, because the constructor throws when GROQ_API_KEY is missing
  // and the rest of the backend should work without it.
  client ??= new Groq({ timeout: 60_000, maxRetries: 1 });
  return client;
}
