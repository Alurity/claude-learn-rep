import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { App } from './app';

describe('App', () => {
  let http: HttpTestingController;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    }).compileComponents();
    http = TestBed.inject(HttpTestingController);
  });

  it('shows the backend status', async () => {
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    http.expectOne('/api/messages').flush([]);
    http.expectOne('/api/health').flush({ status: 'ok' });
    await fixture.whenStable();
    expect(fixture.nativeElement.textContent).toContain('Backend: ok');
  });

  it('shows when the backend is unavailable', async () => {
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    http.expectOne('/api/messages').flush([]);
    http.expectOne('/api/health').error(new ProgressEvent('error'));
    await fixture.whenStable();
    expect(fixture.nativeElement.textContent).toContain('Backend: unavailable');
  });

  it('shows a task on the dashboard when it is created in the chat', async () => {
    const fixture = TestBed.createComponent(App);
    const element: HTMLElement = fixture.nativeElement;
    fixture.detectChanges();
    http.expectOne('/api/health').flush({ status: 'ok' });
    const message = { role: 'user', text: 'text', createdAt: '2026-01-01T10:00:00.000Z' };
    const task = { title: 'Call Anna', dueDate: null, priority: 'high' };
    const bread = { ...task, title: 'Buy bread' };
    const tom = { ...task, title: 'Call Tom' };
    http.expectOne('/api/tasks').flush([{ ...task, id: 1 }]);
    http.expectOne('/api/messages').flush([{ ...message, id: 1, suggestedTask: bread }]);
    await fixture.whenStable();
    const titles = () => [...element.querySelectorAll('main .title')].map((e) => e.textContent);
    expect(titles()).toEqual(['Call Anna']);

    element.querySelector<HTMLButtonElement>('.make-task')!.click();
    http
      .expectOne({ method: 'POST', url: '/api/messages/1/task' })
      .flush({ ...message, id: 1, task: { ...bread, id: 2 } });
    await fixture.whenStable();
    expect(titles()).toEqual(['Call Anna', 'Buy bread']);

    element.querySelector('input')!.value = 'create a task: call Tom';
    element.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    const messages = [{ ...message, id: 3, task: { ...tom, id: 3 } }];
    http
      .expectOne({ method: 'POST', url: '/api/messages' })
      .flush(`${JSON.stringify({ type: 'done', messages })}\n`);
    await fixture.whenStable();
    expect(titles()).toEqual(['Call Anna', 'Buy bread', 'Call Tom']);
  });
});
