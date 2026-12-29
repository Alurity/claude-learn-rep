import { z } from 'zod';

/** The JSON that the AI makes from a message. */
export const Task = z.object({
  title: z.string().trim().min(1),
  /** YYYY-MM-DD, or null when the message has no date. */
  dueDate: z.iso.date().nullable(),
  priority: z.enum(['low', 'medium', 'high']),
});

export type Task = z.infer<typeof Task>;

/** Tells the AI how to fill in a task. `sentAt` gives meaning to words like "tomorrow". */
export function describeTaskFields(sentAt: Date): string {
  // The AI often miscounts weekdays, so it gets the dates of the coming week.
  const [today, ...nextDays] = Array.from({ length: 8 }, (_, days) => {
    const date = new Date(sentAt.getFullYear(), sentAt.getMonth(), sentAt.getDate() + days);
    // The Swedish date format is YYYY-MM-DD.
    return `${date.toLocaleDateString('en-US', { weekday: 'long' })} ${date.toLocaleDateString('sv-SE')}`;
  });
  return `- title: a short summary of what to do, in the language of the message.
- dueDate: the date as YYYY-MM-DD, or null if the message has no date. The message was sent on ${today}. The next days are ${nextDays.join(', ')}.
  The date can be in any format and language: in numbers, in words, or relative to the day of the message.
  In numbers, the day comes before the month: 07/08 and 7.8 are 7 August. Only if that is impossible, the month comes first: 08/27 is 27 August. A date that starts with a four-digit year is year, month, day.
  If there is no year, use the first such date that is not before the day of the message, even if it is in the next year. Never use null just because the date is unclear or has passed this year.
- priority: "high" if it is urgent, "low" if it can wait, otherwise "medium".`;
}
