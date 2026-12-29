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

  afterEach(() => http.verify());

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

  it('stops the answer and keeps the part that was saved', async () => {
    http.expectOne('/api/messages').flush([]);
    const input = submit('hello');
    const req = http.expectOne({ method: 'POST', url: '/api/messages' });
    fixture.detectChanges();
    expect(element.querySelector('[type=submit]')).toBeNull();

    const stop = element.querySelector<HTMLButtonElement>('.stop')!;
    stop.click();
    http.expectOne({ method: 'POST', url: '/api/messages/stop' }).flush(null);
    fixture.detectChanges();
    expect(stop.disabled).toBe(true);

    const messages = [message(1, 'hello'), message(2, 'Hi', 'assistant')];
    req.flush(lines({ type: 'delta', text: 'Hi ' }, { type: 'done', messages }));
    await fixture.whenStable();
    const texts = [...element.querySelectorAll('.message p')].map((p) => p.textContent);
    expect(texts).toEqual(['hello', 'Hi']);
    expect(element.querySelector('.stop')).toBeNull();
    expect(element.querySelector('[type=submit]')).toBeTruthy();
    expect(input.value).toBe('');
  });

  it('gives the text back when the answer is stopped before the first word', async () => {
    http.expectOne('/api/messages').flush([]);
    const input = submit('hello');
    http
      .expectOne({ method: 'POST', url: '/api/messages' })
      .flush(lines({ type: 'done', messages: [] }));
    await fixture.whenStable();
    expect(element.querySelector('.message')).toBeNull();
    expect(element.querySelector('[role=alert]')).toBeNull();
    expect(input.value).toBe('hello');
  });

  it('shows an error and allows another try when stopping fails', async () => {
    http.expectOne('/api/messages').flush([]);
    submit('hello');
    const req = http.expectOne({ method: 'POST', url: '/api/messages' });
    fixture.detectChanges();
    const stop = element.querySelector<HTMLButtonElement>('.stop')!;
    stop.click();
    http.expectOne({ method: 'POST', url: '/api/messages/stop' }).error(new ProgressEvent('error'));
    fixture.detectChanges();
    expect(element.querySelector('[role=alert]')!.textContent).toContain('Could not stop');
    expect(stop.disabled).toBe(false);
    req.flush(lines({ type: 'done', messages: [] }));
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

  it('offers a button only for a message with a task and shows the task as JSON', async () => {
    const task = { title: 'Call Anna', dueDate: null, priority: 'high' };
    http
      .expectOne('/api/messages')
      .flush([
        message(1, 'hello'),
        message(2, 'Hi!', 'assistant'),
        { ...message(3, 'I need to call Anna'), suggestedTask: task },
        message(4, 'Good luck!', 'assistant'),
      ]);
    await fixture.whenStable();
    const buttons = element.querySelectorAll<HTMLButtonElement>('.make-task');
    expect(buttons.length).toBe(1);
    expect(buttons[0].closest('.message')!.textContent).toContain('I need to call Anna');
    expect(element.querySelector('.message pre')).toBeNull();

    buttons[0].click();
    http
      .expectOne({ method: 'POST', url: '/api/messages/3/task' })
      .flush({ ...message(3, 'I need to call Anna'), task });
    await fixture.whenStable();
    expect(JSON.parse(element.querySelector('.message pre')!.textContent!)).toEqual(task);
    expect(element.querySelector('.make-task')).toBeNull();
  });

  it('shows an error and keeps the button when the task cannot be created', async () => {
    const suggestedTask = { title: 'Call Anna', dueDate: null, priority: 'high' };
    http
      .expectOne('/api/messages')
      .flush([{ ...message(1, 'I need to call Anna'), suggestedTask }]);
    await fixture.whenStable();
    element.querySelector<HTMLButtonElement>('.make-task')!.click();
    http
      .expectOne({ method: 'POST', url: '/api/messages/1/task' })
      .error(new ProgressEvent('error'));
    await fixture.whenStable();
    expect(element.querySelector('[role=alert]')!.textContent).toContain('Could not create');
    expect(element.querySelector('.make-task')).toBeTruthy();
    expect(element.querySelector('.message pre')).toBeNull();
  });

  it('shows the task that the AI created', async () => {
    http.expectOne('/api/messages').flush([]);
    submit('create a task: call Anna');
    const task = { title: 'Call Anna', dueDate: null, priority: 'high' };
    const messages = [
      { ...message(1, 'create a task: call Anna'), task },
      message(2, 'Done', 'assistant'),
    ];
    http
      .expectOne({ method: 'POST', url: '/api/messages' })
      .flush(lines({ type: 'delta', text: 'Done' }, { type: 'done', messages }));
    await fixture.whenStable();
    expect(JSON.parse(element.querySelector('.message.user pre')!.textContent!)).toEqual(task);
    expect(element.querySelector('.make-task')).toBeNull();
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
