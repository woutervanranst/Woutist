import { FluentProvider, webLightTheme } from '@fluentui/react-components'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_PREFS } from '../../app/prefs'
import { formatDate } from '../../models/presets'
import { addDays, todayLocal } from '../../models/time'
import { newLocalTask, type Task, type TodoList } from '../../models/todo'
import type { ViewRef } from '../../models/views'

const state = vi.hoisted(() => ({ tasks: [] as Task[], addTask: vi.fn() }))

vi.mock('../../app/AppServices', () => ({
  useServices: () => ({ accountKey: 'list-test', repo: { addTask: state.addTask }, db: {} }),
}))
vi.mock('dexie-react-hooks', () => ({ useLiveQuery: () => true }))
vi.mock('../hooks', () => {
  const lists: TodoList[] = [
    { id: 'L1', displayName: 'Tasks', wellknownListName: 'defaultList', isOwner: true, isShared: false, sortIndex: 0 },
    { id: 'L2', displayName: 'Projects', wellknownListName: 'none', isOwner: true, isShared: false, sortIndex: 1 },
  ]
  return {
    useAllTasks: () => state.tasks,
    useLists: () => lists,
    useCategories: () => [{ id: 'c1', displayName: 'Work', color: 'preset7' }],
    usePendingTaskIds: () => new Set(),
    useAccountPrefs: () => [DEFAULT_PREFS, () => {}],
    useDateSettings: () => [DEFAULT_PREFS.dates, () => {}],
    useSelectedTask: () => [null, () => {}],
    useCompactLayout: () => false,
    useToday: () => todayLocal(),
    useSyncStatus: () => ({ state: 'idle', lastSyncAt: null, pendingChanges: 0, error: null }),
  }
})

const { RENDER_STEP, TaskListView } = await import('./TaskListView')

const make = (count: number, title: string, extra: Partial<Task> = {}) =>
  Array.from({ length: count }, (_, i) => ({ ...newLocalTask('L1', `${title} ${i}`), ...extra }))
const done = { completed: 1, status: 'completed', completedDate: '2026-01-01' } as const

function show(view: ViewRef, tasks: Task[]) {
  state.tasks = tasks
  const ui = (v: ViewRef) => (
    <FluentProvider theme={webLightTheme}>
      <TaskListView view={v} />
    </FluentProvider>
  )
  const { container, rerender } = render(ui(view))
  return {
    rows: () => container.querySelectorAll('[aria-pressed]').length,
    more: () => screen.queryByRole('button', { name: /^Show more/ }),
    rerender: (v: ViewRef) => rerender(ui(v)),
  }
}

afterEach(cleanup)

describe('TaskListView with many tasks', () => {
  it('renders search results in batches, open ones first, with full counts', () => {
    const v = show({ kind: 'search', query: 'milk' }, [...make(30, 'milk'), ...make(RENDER_STEP + 20, 'milk', done)])
    expect(v.rows()).toBe(RENDER_STEP)
    expect(screen.getByRole('button', { name: `Completed ${RENDER_STEP + 20}` })).toBeInTheDocument()
    expect(v.more()).toHaveTextContent('50 left')

    fireEvent.click(v.more()!)
    expect(v.rows()).toBe(RENDER_STEP + 50)
    expect(v.more()).toBeNull()
  })

  it('shows the completed section only once all open tasks are shown', () => {
    const v = show({ kind: 'list', listId: 'L1' }, [...make(RENDER_STEP + 5, 'open'), ...make(3, 'old', done)])
    expect(v.rows()).toBe(RENDER_STEP)
    expect(screen.queryByRole('button', { name: /^Completed/ })).toBeNull()

    fireEvent.click(v.more()!)
    // Completed tasks in a list are collapsed by default.
    expect(v.rows()).toBe(RENDER_STEP + 5)
    expect(screen.getByRole('button', { name: 'Completed 3' })).toBeInTheDocument()
    expect(v.more()).toBeNull()
  })

  it('starts over with one batch for a new search', () => {
    const tasks = [...make(RENDER_STEP + 10, 'milk', done), ...make(RENDER_STEP + 10, 'bread', done)]
    const v = show({ kind: 'search', query: 'milk' }, tasks)
    fireEvent.click(v.more()!)
    expect(v.rows()).toBe(RENDER_STEP + 10)
    v.rerender({ kind: 'search', query: 'bread' })
    expect(v.rows()).toBe(RENDER_STEP)
  })

  it('keeps the full count on a planned group that is cut short', () => {
    const v = show({ kind: 'smart', id: 'planned' }, make(RENDER_STEP + 1, 'due', { dueDate: todayLocal() }))
    expect(v.rows()).toBe(RENDER_STEP)
    expect(screen.getByText(`(${RENDER_STEP + 1})`)).toBeInTheDocument()
  })

  it('renders planned tasks grouped per day up to 31 days ahead and Later beyond', () => {
    const today = todayLocal()
    const day5 = addDays(today, 5)
    const day31 = addDays(today, 31)
    const day32 = addDays(today, 32)
    show({ kind: 'smart', id: 'planned' }, [
      { ...newLocalTask('L1', 'Overdue task'), dueDate: addDays(today, -2) },
      { ...newLocalTask('L1', 'Today task'), dueDate: today },
      { ...newLocalTask('L1', 'Tomorrow task'), dueDate: addDays(today, 1) },
      { ...newLocalTask('L1', 'Day 5 task'), dueDate: day5 },
      { ...newLocalTask('L1', 'Day 31 task'), dueDate: day31 },
      { ...newLocalTask('L1', 'Day 32 task'), dueDate: day32 },
    ])
    for (const heading of ['Earlier', 'Today', 'Tomorrow', formatDate(day5, today), formatDate(day31, today), 'Later']) {
      expect(screen.getByText(heading, { selector: 'div' })).toHaveTextContent(`${heading} (1)`)
    }
    expect(screen.queryByText('This week')).toBeNull()
    expect(screen.queryByText(formatDate(addDays(today, 2), today), { selector: 'div' })).toBeNull()
  })

  it('renders all tasks in a category regardless of due date or list, and tags newly added tasks', () => {
    state.addTask.mockReset()
    const today = todayLocal()
    show({ kind: 'category', name: 'Work' }, [
      { ...newLocalTask('L1', 'Undated work'), categories: ['Work'] },
      { ...newLocalTask('L2', 'Future work'), dueDate: addDays(today, 40), categories: ['Work'] },
      { ...newLocalTask('L2', 'Completed work'), ...done, categories: ['Work'] },
      { ...newLocalTask('L1', 'Personal task'), dueDate: today, categories: ['Personal'] },
    ])

    expect(screen.getByRole('heading', { name: 'Work' })).toBeInTheDocument()
    expect(screen.getByText('Undated work')).toBeInTheDocument()
    expect(screen.getByText('Future work')).toBeInTheDocument()
    expect(screen.queryByText('Personal task')).toBeNull()
    // Completed tasks are collapsed by default in category views, like regular lists.
    expect(screen.getByRole('button', { name: 'Completed 1' })).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByText('Completed work')).toBeNull()

    const addInput = screen.getByLabelText('Add a task')
    fireEvent.change(addInput, { target: { value: 'Follow up' } })
    fireEvent.keyDown(addInput, { key: 'Enter' })
    expect(state.addTask).toHaveBeenCalledWith('L1', 'Follow up', { categories: ['Work'] })
  })
})
