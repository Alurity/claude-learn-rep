import { HttpEventType, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Chat } from './chat';

const message = (id: number, text: string, role = 'user') => ({
  id,
  role,
  text,
  createdAt: '2026-01-01T10:00:00.000Z',
});

const lines = (...events: object[]) => events.map((event) => `${JSON.stringify(event)}\n`).join('');

describe('Chat', () => {
  let http: HttpTestingController;
  let fixture: ComponentFixture<Chat>;
  let element: HTMLElement;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [Chat],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(Chat);
    element = fixture.nativeElement;
    fixture.detectChanges();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    http.verify();
  });

  function submit(text: string): HTMLInputElement {
    const input = element.querySelector('input')!;
    input.value = text;
    element.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    return input;
  }

  it('shows the history', async () => {
    http.expectOne('/api/messages').flush([message(1, 'first'), message(2, 'second', 'assistant')]);
    await fixture.whenStable();
    const texts = [...element.querySelectorAll('.message p')].map((p) => p.textContent);
    expect(texts).toEqual(['first', 'second']);
  });

  it('sends a message and shows the AI answer as it arrives', async () => {
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    http.expectOne('/api/messages').flush([]);
    const input = submit('  hello ');
    const req = http.expectOne({ method: 'POST', url: '/api/messages' });
    expect(req.request.body).toEqual({ text: 'hello' });

    fixture.detectChanges();
    expect(element.querySelector('.message.user p')!.textContent).toBe('hello');
    expect(element.querySelector('.thinking')).toBeTruthy();

    // The second event has only partly arrived.
    const first = lines({ type: 'delta', text: 'Hi ' });
    const second = lines({ type: 'delta', text: 'there!' });
    const partialText = first + second.slice(0, 10);
    req.event({ type: HttpEventType.DownloadProgress, loaded: partialText.length, partialText });
    fixture.detectChanges();
    expect(element.querySelector('.message:not(.user) p')!.textContent).toBe('Hi ');
    expect(element.querySelector('.thinking')).toBeNull();

    const messages = [message(1, 'hello'), message(2, 'Hi there!', 'assistant')];
    req.flush(first + second + lines({ type: 'done', messages }));
    await fixture.whenStable();
    const texts = [...element.querySelectorAll('.message p')].map((p) => p.textContent);
    expect(texts).toEqual(['hello', 'Hi there!']);
    expect(element.querySelector('.thinking')).toBeNull();
    expect(input.value).toBe('');
  });

  it('shows the answer piece by piece even when it arrives all at once', () => {
    vi.useFakeTimers();
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
    http.expectOne('/api/messages').flush([]);
    submit('hello');
    const messages = [message(1, 'hello'), message(2, 'Hi there!', 'assistant')];
    http
      .expectOne({ method: 'POST', url: '/api/messages' })
      .flush(
        lines(
          { type: 'delta', text: 'Hi ' },
          { type: 'delta', text: 'there!' },
          { type: 'done', messages },
        ),
      );

    const shown = [0, 1, 2, 3].map((step) => {
      if (step) vi.advanceTimersByTime(40);
      fixture.detectChanges();
      return element.querySelector('.message:not(.user) p')?.textContent;
    });
    expect(shown).toEqual([undefined, 'Hi ', 'Hi there!', 'Hi there!']);
    expect(element.querySelectorAll('.message time').length).toBe(2);
  });

  it.each([
    ['reports an error', lines({ type: 'delta', text: 'Hi' }, { type: 'error' })],
    ['just stops', lines({ type: 'delta', text: 'Hi' })],
  ])('keeps the text and shows an error when the answer %s', async (_, body) => {
    http.expectOne('/api/messages').flush([]);
    const input = submit('hello');
    http.expectOne({ method: 'POST', url: '/api/messages' }).flush(body);
    await fixture.whenStable();
    expect(element.querySelector('[role=alert]')!.textContent).toContain('Could not get an answer');
    expect(element.querySelector('.message')).toBeNull();
    expect(input.value).toBe('hello');
  });

  it('does not send a blank message', () => {
    http.expectOne('/api/messages').flush([]);
    submit('   ');
    http.expectNone({ method: 'POST', url: '/api/messages' });
  });

  it('keeps the text and shows an error when sending fails', async () => {
    http.expectOne('/api/messages').flush([]);
    const input = submit('hello');
    http.expectOne({ method: 'POST', url: '/api/messages' }).error(new ProgressEvent('error'));
    await fixture.whenStable();
    expect(element.querySelector('[role=alert]')!.textContent).toContain('Could not get an answer');
    expect(input.value).toBe('hello');
  });
});
