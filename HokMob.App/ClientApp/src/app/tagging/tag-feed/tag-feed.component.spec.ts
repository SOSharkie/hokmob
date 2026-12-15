import {CUSTOM_ELEMENTS_SCHEMA} from '@angular/core';
import {ComponentFixture, TestBed} from '@angular/core/testing';
import {AppTestingModule} from '@shared/testing/app-testing.module';
import {FeedItem, TagFeedComponent} from './tag-feed.component';

describe('TagFeedComponent', () => {
  let component: TagFeedComponent;
  let fixture: ComponentFixture<TagFeedComponent>;

  /** A tag and the NHL's shot before it, in game 2025020952. */
  const items: FeedItem[] = [
    {id: 't2', kind: 'tag', time: 'P1 19:55', label: 'Entry', detail: 'carry ANA #17 Killorn', confidence: 'synced',
      reasons: []},
    {id: 't1', kind: 'tag', time: '--:--', label: 'Exit', detail: 'type? CGY', confidence: 'unsynced',
      reasons: ['no-sync']},
    {id: '7', kind: 'nhl', time: 'P1 19:52', label: 'Shot on goal', detail: 'ANA #17 Killorn'}
  ];

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [AppTestingModule],
      declarations: [TagFeedComponent],
      schemas: [CUSTOM_ELEMENTS_SCHEMA]
    }).compileComponents();
    fixture = TestBed.createComponent(TagFeedComponent);
    component = fixture.componentInstance;
  });

  afterEach(() => fixture.destroy());

  function rows(): string[] {
    return Array.from<HTMLElement>(fixture.nativeElement.querySelectorAll('.feed-item'))
        .map(row => Array.from(row.children).map(part => part.textContent.trim()).join(' '));
  }

  it('should list the tags and the NHL\'s events, with what needs review', () => {
    fixture.componentRef.setInput('items', items);
    fixture.detectChanges();
    expect(rows()).toEqual([
      'P1 19:55 Entry carry ANA #17 Killorn ✕',
      '--:-- Exit type? CGY unsynced no-sync ✕',
      'P1 19:52 Shot on goal ANA #17 Killorn NHL'
    ]);
  });

  it('should delete a tag, but not in a read-only tab', () => {
    fixture.componentRef.setInput('items', items);
    fixture.detectChanges();
    const deleted: string[] = [];
    component.deleteTag.subscribe((id: string) => deleted.push(id));
    fixture.nativeElement.querySelectorAll('.delete')[1].click();
    expect(deleted).toEqual(['t1']);

    fixture.componentRef.setInput('readOnly', true);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.delete')).toBeNull();
  });

  it('should say what shows here while it\'s empty', () => {
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.empty')).not.toBeNull();
  });

});
