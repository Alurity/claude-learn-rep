import { HttpClient, HttpEventType } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { concatMap, defer, Observable } from 'rxjs';

export interface Message {
  id: number;
  role: 'user' | 'assistant';
  text: string;
  createdAt: string;
}

/** A piece of the AI answer, or the two saved messages once the answer is complete. */
export type ChatEvent = { type: 'delta'; text: string } | { type: 'done'; messages: Message[] };

@Injectable({ providedIn: 'root' })
export class ChatApi {
  private readonly http = inject(HttpClient);

  getHistory(): Observable<Message[]> {
    return this.http.get<Message[]>('/api/messages');
  }

  /** Sends a message and emits the AI answer while it is being written. */
  send(text: string): Observable<ChatEvent> {
    return defer(() => {
      let parsedLength = 0;
      let done = false;

      // The backend sends one JSON event per line. `body` is everything received so far.
      const parseNewLines = (body: string): ChatEvent[] => {
        const lines = body.slice(parsedLength, body.lastIndexOf('\n') + 1);
        parsedLength += lines.length;
        return lines
          .split('\n')
          .filter((line) => line)
          .map((line) => {
            const event: ChatEvent | { type: 'error' } = JSON.parse(line);
            if (event.type === 'error') throw new Error('The answer broke off');
            done ||= event.type === 'done';
            return event;
          });
      };

      return this.http
        .post(
          '/api/messages',
          { text },
          { observe: 'events', reportDownloadProgress: true, responseType: 'text' },
        )
        .pipe(
          concatMap((event) => {
            if (event.type === HttpEventType.DownloadProgress) {
              return parseNewLines(event.partialText ?? '');
            }
            if (event.type === HttpEventType.Response) {
              const events = parseNewLines(event.body ?? '');
              if (!done) throw new Error('The answer broke off');
              return events;
            }
            return [];
          }),
        );
    });
  }
}
