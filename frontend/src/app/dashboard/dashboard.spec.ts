import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { CreatedTask, TaskStore } from '../tasks/task-store';
import { Dashboard } from './dashboard';

const anna: CreatedTask = { id: 1, title: 'Call Anna', dueDate: '2026-12-30', priority: 'high' };
const bread: CreatedTask = { id: 2, title: 'Buy bread', dueDate: null, priority: 'low' };

describe('Dashboard', () => {
  let http: HttpTestingController;
  let fixture: ComponentFixture<Dashboard>;
  let element: HTMLElement;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(Dashboard);
    element = fixture.nativeElement;
    fixture.detectChanges();
  });

  afterEach(() => http.verify());

  const titles = () => [...element.querySelectorAll('.title')].map((e) => e.textContent);

  it('shows each saved task as an item', async () => {
    http.expectOne('/api/tasks').flush([anna, bread]);
    await fixture.whenStable();
    const items = element.querySelectorAll('li');
    expect(titles()).toEqual(['Call Anna', 'Buy bread']);
    expect(items[0].textContent).toContain('Dec 30, 2026');
    expect(items[0].textContent).toContain('high priority');
    expect(items[1].querySelector('time')).toBeNull();
  });

  it('says when there are no tasks', async () => {
    expect(element.textContent).not.toContain('No tasks yet');
    http.expectOne('/api/tasks').flush([]);
    await fixture.whenStable();
    expect(element.textContent).toContain('No tasks yet');
  });

  it('shows an error when the tasks cannot be loaded', async () => {
    http.expectOne('/api/tasks').error(new ProgressEvent('error'));
    await fixture.whenStable();
    expect(element.querySelector('[role=alert]')!.textContent).toContain('Could not load');
    expect(element.textContent).not.toContain('No tasks yet');
  });

  it('keeps a task added while the list was loading, without repeating it', async () => {
    const store = TestBed.inject(TaskStore);
    store.add(bread);
    http.expectOne('/api/tasks').flush([anna]);
    store.add(bread);
    await fixture.whenStable();
    expect(titles()).toEqual(['Call Anna', 'Buy bread']);
  });
});
