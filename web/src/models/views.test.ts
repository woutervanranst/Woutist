import { describe, expect, it } from 'vitest'
import { newLocalTask, type Task } from './todo'
import {
  buildRecurrence,
  describeRecurrence,
  formatDate,
  nextMonday,
  reanchorRecurrence,
  recurrencePreset,
} from './presets'
import {
  collectCategories,
  groupPlanned,
  limitGroups,
  matchesSearch,
  normalizeStartPage,
  orderLists,
  plannedGroupLabel,
  searchText,
  sortTasks,
  splitListEmoji,
  startPath,
  tasksForView,
  viewKey,
} from './views'

const task = (title: string, extra: Partial<Task> = {}): Task => ({
  ...newLocalTask('L1', title),
  ...extra,
})

describe('smart lists', () => {
  const tasks = [
    task('a', { important: 1, importance: 'high' }),
    task('b', { dueDate: '2026-11-04' }),
    task('c', { completed: 1, status: 'completed', important: 1 }),
    task('d', { isReminderOn: true, reminderAt: '2026-11-06T08:00:00.000Z', listId: 'L2' }),
    task('e', { body: 'remember the Crème brûlée' }),
  ]

  it('filters important, planned, all, completed and lists', () => {
    expect(tasksForView({ kind: 'smart', id: 'important' }, tasks).open.map((t) => t.title)).toEqual(['a'])
    expect(tasksForView({ kind: 'smart', id: 'planned' }, tasks).open.map((t) => t.title)).toEqual(['b', 'd'])
    const all = tasksForView({ kind: 'smart', id: 'all' }, tasks)
    expect(all.open).toHaveLength(4)
    expect(all.completed.map((t) => t.title)).toEqual(['c'])
    expect(tasksForView({ kind: 'smart', id: 'completed' }, tasks).completed.map((t) => t.title)).toEqual(['c'])
    expect(tasksForView({ kind: 'list', listId: 'L2' }, tasks).open.map((t) => t.title)).toEqual(['d'])
  })

  it('shows due and overdue open tasks plus tasks completed today in Today', () => {
    const done = { completed: 1, status: 'completed' } as const
    const today = '2026-11-05'
    const day = [
      task('overdue', { dueDate: '2026-11-04' }),
      task('due', { dueDate: today }),
      // A reminder without a due date files the task under the reminder's day, like Planned.
      task('reminder', { isReminderOn: true, reminderAt: '2026-11-05T20:00:00.000Z' }),
      task('reminder off', { isReminderOn: false, reminderAt: '2026-11-05T08:00:00.000Z' }),
      task('tomorrow', { dueDate: '2026-11-06' }),
      task('undated'),
      task('done today', { ...done, completedDate: today, dueDate: '2026-11-08' }),
      task('done yesterday', { ...done, completedDate: '2026-11-04', dueDate: '2026-11-04' }),
    ]
    const view = tasksForView({ kind: 'smart', id: 'today' }, day, today)
    expect(view.open.map((t) => t.title)).toEqual(['overdue', 'due', 'reminder'])
    expect(view.completed.map((t) => t.title)).toEqual(['done today'])
    // A day later, yesterday's tasks are overdue and nothing is completed "today".
    const next = tasksForView({ kind: 'smart', id: 'today' }, day, '2026-11-06')
    expect(next.open.map((t) => t.title)).toEqual(['overdue', 'due', 'reminder', 'tomorrow'])
    expect(next.completed).toEqual([])
  })

  it('searches title, notes and steps, ignoring case and accents', () => {
    expect(tasksForView({ kind: 'search', query: 'creme BRULEE' }, tasks).open.map((t) => t.title)).toEqual(['e'])
  })

  it('shows all tasks in a category regardless of list, due date, reminder or importance', () => {
    const tagged = [
      task('undated', { categories: ['Work'] }),
      task('overdue', { listId: 'L2', dueDate: '2026-01-01', categories: ['Work', 'Urgent'] }),
      task('future reminder', { listId: 'L3', isReminderOn: true, reminderAt: '2027-05-01T09:00:00Z', categories: ['Work'] }),
      task('done work', { listId: 'L2', completed: 1, status: 'completed', categories: ['Work'] }),
      task('other cat', { dueDate: '2026-11-05', categories: ['Personal'] }),
      task('no cat', { important: 1, importance: 'high' }),
    ]
    const result = tasksForView({ kind: 'category', name: 'Work' }, tagged, '2026-11-05')
    expect(result.open.map((t) => t.title)).toEqual(['undated', 'overdue', 'future reminder'])
    expect(result.completed.map((t) => t.title)).toEqual(['done work'])
    expect(viewKey({ kind: 'category', name: 'Work' })).toBe('category:Work')
  })

  it('collects master categories and task-only categories in alphabetical order', () => {
    const result = collectCategories(
      [
        { displayName: 'Work', color: 'preset7' },
        { displayName: 'errands', color: 'preset4' },
      ],
      [
        task('a', { categories: ['Work', 'Legacy'] }),
        task('b', { categories: ['Legacy', ''] }),
      ],
    )
    expect(result).toEqual([
      { displayName: 'errands', color: 'preset4' },
      { displayName: 'Legacy' },
      { displayName: 'Work', color: 'preset7' },
    ])
  })
})

describe('search', () => {
  const step = (displayName: string) => ({
    id: displayName,
    displayName,
    isChecked: false,
    createdDateTime: '2026-11-01T00:00:00Z',
    checkedDateTime: null,
  })

  it('matches title, notes, steps and categories, ignoring case and accents', () => {
    const t = task('Café order', { body: 'Ask Zoë', steps: [step('Oat milk')], categories: ['Red category'] })
    for (const q of ['cafe', 'ORDER', 'zoe', 'oat MILK', 'red cat', '  cafe  ']) expect(matchesSearch(t, q)).toBe(true)
    expect(matchesSearch(t, 'tea')).toBe(false)
  })

  it('matches nothing for an empty query', () => {
    expect(matchesSearch(task('anything'), '   ')).toBe(false)
  })

  it('does not match across fields', () => {
    const t = task('milk', { body: 'bread' })
    expect(matchesSearch(t, 'milkbread')).toBe(false)
    expect(matchesSearch(t, 'milk bread')).toBe(false)
  })

  it('reads a changed task again (records are replaced, not mutated)', () => {
    const before = task('Old title')
    expect(searchText(before)).toContain('old title')
    const after = { ...before, title: 'New title' }
    expect(matchesSearch(after, 'new')).toBe(true)
    expect(matchesSearch(after, 'old')).toBe(false)
  })

  it('keeps the normalized text per task object', () => {
    const t = task('First')
    const first = searchText(t)
    t.title = 'Mutated in place'
    expect(searchText(t)).toBe(first)
  })

  it('searches completed tasks too, apart from open ones', () => {
    const result = tasksForView({ kind: 'search', query: 'plant' }, [
      task('Water the plants'),
      task('Buy plant food', { completed: 1, status: 'completed' }),
      task('Unrelated'),
    ])
    expect(result.open.map((t) => t.title)).toEqual(['Water the plants'])
    expect(result.completed.map((t) => t.title)).toEqual(['Buy plant food'])
  })
})

describe('limitGroups', () => {
  const groups = [
    { group: 'today', tasks: [task('a'), task('b')] },
    { group: 'tomorrow', tasks: [task('c'), task('d'), task('e')] },
    { group: 'later', tasks: [task('f')] },
  ]
  const titles = (gs: { group: string; tasks: Task[] }[]) => gs.map((g) => [g.group, g.tasks.map((t) => t.title)])

  it('keeps whole groups while they fit', () => {
    expect(titles(limitGroups(groups, 10))).toEqual(titles(groups))
  })

  it('cuts inside the group where the limit falls and drops the rest', () => {
    expect(titles(limitGroups(groups, 3))).toEqual([
      ['today', ['a', 'b']],
      ['tomorrow', ['c']],
    ])
    expect(titles(limitGroups(groups, 2))).toEqual([['today', ['a', 'b']]])
  })

  it('returns nothing for a limit of 0', () => {
    expect(limitGroups(groups, 0)).toEqual([])
  })

  it('groups planned tasks per day up to 31 days ahead, with Earlier and Later', () => {
    const groups = groupPlanned(
      [
        task('far out', { dueDate: '2026-12-20' }),
        task('day 32', { dueDate: '2026-12-06' }),
        task('day 31', { dueDate: '2026-12-05' }),
        task('overdue older', { dueDate: '2026-10-30' }),
        task('overdue', { dueDate: '2026-11-01' }),
        task('today', { dueDate: '2026-11-04' }),
        task('tomorrow', { dueDate: '2026-11-05' }),
        task('sunday', { dueDate: '2026-11-08' }),
        task('next monday', { dueDate: '2026-11-09' }),
      ],
      '2026-11-04',
    )
    expect(groups.map((g) => [g.group, g.tasks.map((t) => t.title)])).toEqual([
      ['earlier', ['overdue older', 'overdue']],
      ['2026-11-04', ['today']],
      ['2026-11-05', ['tomorrow']],
      ['2026-11-08', ['sunday']],
      ['2026-11-09', ['next monday']],
      ['2026-12-05', ['day 31']],
      ['later', ['day 32', 'far out']],
    ])
  })

  it('orders tasks within the same planned day by reminder when requested', () => {
    const groups = groupPlanned(
      [
        task('no reminder', { dueDate: '2026-11-08' }),
        task('late', { dueDate: '2026-11-08', isReminderOn: true, reminderAt: '2026-11-08T18:00:00Z' }),
        task('early', { dueDate: '2026-11-08', isReminderOn: true, reminderAt: '2026-11-08T08:00:00Z' }),
      ],
      '2026-11-04',
      true,
    )
    expect(groups).toHaveLength(1)
    expect(groups[0].tasks.map((t) => t.title)).toEqual(['early', 'late', 'no reminder'])
  })

  it('formats planned group labels, including year rollover within 31 days', () => {
    expect(plannedGroupLabel('earlier', '2026-11-04', 'en-US')).toBe('Earlier')
    expect(plannedGroupLabel('later', '2026-11-04', 'en-US')).toBe('Later')
    expect(plannedGroupLabel('2026-11-04', '2026-11-04', 'en-US')).toBe('Today')
    expect(plannedGroupLabel('2026-11-05', '2026-11-04', 'en-US')).toBe('Tomorrow')
    expect(plannedGroupLabel('2026-11-08', '2026-11-04', 'en-US')).toBe('Sun, Nov 8')
    expect(plannedGroupLabel('2027-01-15', '2026-12-15', 'en-US')).toBe('Fri, Jan 15, 2027')
  })

  it('sorts, keeping undated tasks last for due date sorting', () => {
    const list = [task('B', { dueDate: '2026-12-01' }), task('a'), task('C', { dueDate: '2026-11-01' })]
    expect(sortTasks(list, { key: 'dueDate', dir: 'asc' }).map((t) => t.title)).toEqual(['C', 'B', 'a'])
    expect(sortTasks(list, { key: 'title', dir: 'asc' }).map((t) => t.title)).toEqual(['a', 'B', 'C'])
  })

  it('sorts by due date, then reminder time, by default', () => {
    const list = [
      task('no date, no reminder'),
      task('no date, reminder', { reminderAt: '2026-11-01T08:00:00Z', isReminderOn: true }),
      task('later due', { dueDate: '2026-11-02' }),
      task('due, 18:00', { dueDate: '2026-11-01', reminderAt: '2026-11-01T18:00:00Z', isReminderOn: true }),
      task('due, older', { dueDate: '2026-11-01', createdDateTime: '2026-01-01T00:00:00Z' }),
      task('due, 9:00', { dueDate: '2026-11-01', reminderAt: '2026-11-01T09:00:00Z', isReminderOn: true }),
      // A reminder that is switched off doesn't count; ties then go newest first.
      task('due, off', {
        dueDate: '2026-11-01',
        reminderAt: '2026-11-01T07:00:00Z',
        isReminderOn: false,
        createdDateTime: '2026-01-02T00:00:00Z',
      }),
    ]
    expect(sortTasks(list, { key: 'default', dir: 'asc' }).map((t) => t.title)).toEqual([
      'due, 9:00',
      'due, 18:00',
      'due, off',
      'due, older',
      'later due',
      'no date, reminder',
      'no date, no reminder',
    ])
  })

  it('counts a reminder without a due date as due today, by default', () => {
    const list = [
      task('tomorrow', { dueDate: '2026-11-06' }),
      task('reminder only', { reminderAt: '2026-11-05T08:00:00Z', isReminderOn: true }),
      task('nothing'),
      task('yesterday', { dueDate: '2026-11-04' }),
      task('today, 18:00', { dueDate: '2026-11-05', reminderAt: '2026-11-05T17:00:00Z', isReminderOn: true }),
    ]
    const titles = (key: 'default' | 'dueDate') =>
      sortTasks(list, { key, dir: 'asc' }, '2026-11-05').map((t) => t.title)
    expect(titles('default')).toEqual(['yesterday', 'reminder only', 'today, 18:00', 'tomorrow', 'nothing'])
    // Choosing "Due date" yourself is taken literally: no due date, last.
    expect(titles('dueDate').slice(-2).sort()).toEqual(['nothing', 'reminder only'])
  })

  it('orders lists with Tasks first', () => {
    const base = { isOwner: true, isShared: false }
    const lists = orderLists([
      { id: '2', displayName: 'Z', wellknownListName: 'none', sortIndex: 0, ...base },
      { id: '1', displayName: 'Tasks', wellknownListName: 'defaultList', sortIndex: 5, ...base },
    ])
    expect(lists.map((l) => l.id)).toEqual(['1', '2'])
  })

  it('splits a leading emoji from list names', () => {
    expect(splitListEmoji('🛒 Groceries')).toEqual({ emoji: '🛒', label: 'Groceries' })
    expect(splitListEmoji('👨‍👩‍👧 Family')).toEqual({ emoji: '👨‍👩‍👧', label: 'Family' })
    expect(splitListEmoji('Work')).toEqual({ emoji: null, label: 'Work' })
  })
})

describe('presets', () => {
  it('finds next Monday', () => {
    expect(nextMonday('2026-11-04')).toBe('2026-11-09')
    expect(nextMonday('2026-11-09')).toBe('2026-11-16')
  })

  it('builds and describes recurrences', () => {
    const weekdays = buildRecurrence('weekdays', '2026-11-04')
    expect(weekdays.pattern?.daysOfWeek).toEqual(['monday', 'tuesday', 'wednesday', 'thursday', 'friday'])
    expect(describeRecurrence(weekdays)).toBe('Weekdays')
    expect(recurrencePreset(weekdays)).toBe('weekdays')

    const weekly = buildRecurrence('weekly', '2026-11-04')
    expect(weekly.pattern?.daysOfWeek).toEqual(['wednesday'])
    expect(describeRecurrence(weekly)).toBe('Weekly')

    const monthly = buildRecurrence('monthly', '2026-11-04', 'Europe/Brussels')
    expect(monthly.pattern).toMatchObject({ type: 'absoluteMonthly', dayOfMonth: 4 })
    expect(monthly.range).toEqual({ type: 'noEnd', startDate: '2026-11-04', recurrenceTimeZone: 'Europe/Brussels' })

    const custom = buildRecurrence({ interval: 2, unit: 'week', days: ['monday', 'thursday'] }, '2026-11-04')
    expect(describeRecurrence(custom)).toBe('Every 2 weeks on Mon, Thu')
    expect(recurrencePreset(custom)).toBe('custom')
    expect(describeRecurrence(buildRecurrence({ interval: 3, unit: 'month' }, '2026-11-04'))).toBe('Every 3 months')
  })

  it('re-anchors recurrences onto a new due date', () => {
    const weekly = buildRecurrence('weekly', '2026-11-04', 'Europe/Brussels')
    expect(reanchorRecurrence(weekly, '2026-11-06', 'Europe/Brussels')).toMatchObject({
      pattern: { type: 'weekly', interval: 1, daysOfWeek: ['friday'] },
      range: { type: 'noEnd', startDate: '2026-11-06', recurrenceTimeZone: 'Europe/Brussels' },
    })

    const multi = buildRecurrence({ interval: 2, unit: 'week', days: ['monday', 'thursday'] }, '2026-11-04', 'Europe/Brussels')
    expect(reanchorRecurrence(multi, '2026-11-06', 'Europe/Brussels').pattern?.daysOfWeek).toEqual(['monday', 'thursday'])

    const monthly = buildRecurrence('monthly', '2026-11-04', 'Europe/Brussels')
    expect(reanchorRecurrence(monthly, '2026-12-15', 'Europe/Brussels').pattern).toMatchObject({ dayOfMonth: 15 })

    const yearly = buildRecurrence('yearly', '2026-11-04', 'Europe/Brussels')
    expect(reanchorRecurrence(yearly, '2027-02-20', 'Europe/Brussels').pattern).toMatchObject({ month: 2, dayOfMonth: 20 })
  })

  it('formats relative dates', () => {
    expect(formatDate('2026-11-04', '2026-11-04')).toBe('Today')
    expect(formatDate('2026-11-05', '2026-11-04')).toBe('Tomorrow')
    expect(formatDate('2026-11-11', '2026-11-04', 'en-US')).toBe('Wed, Nov 11')
    expect(formatDate('2027-01-11', '2026-11-04', 'en-US')).toBe('Mon, Jan 11, 2027')
  })
})

describe('start page', () => {
  const all = { today: true, important: true, planned: true, all: true, completed: true }

  it('knows only the default list and the smart lists', () => {
    expect(normalizeStartPage('today')).toBe('today')
    expect(normalizeStartPage('tasks')).toBe('tasks')
    for (const bad of ['search', 'AAMkAD=', '', null, undefined, 3]) expect(normalizeStartPage(bad)).toBe('tasks')
  })

  it('opens the default list unless a smart list was chosen', () => {
    expect(startPath('tasks', all)).toBeNull()
    expect(startPath('today', all)).toBe('/today')
  })

  it('falls back to the default list when the chosen smart list is switched off', () => {
    expect(startPath('today', { ...all, today: false })).toBeNull()
  })
})
