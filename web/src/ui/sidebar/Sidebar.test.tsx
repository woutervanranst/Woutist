import { FluentProvider, webLightTheme } from '@fluentui/react-components'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clearPrefs, usePrefs } from '../../app/prefs'
import { todayLocal } from '../../models/time'
import { newLocalTask, type Task, type TodoList } from '../../models/todo'
import type { CategoryRecord } from '../../services/db'

const state = vi.hoisted(() => ({
  accountKey: 'sidebar-test-0',
  lists: [] as TodoList[],
  tasks: [] as Task[],
  categories: [] as CategoryRecord[],
}))

vi.mock('../../app/AppServices', () => ({
  useServices: () => ({
    accountKey: state.accountKey,
    repo: { createList: vi.fn(), renameList: vi.fn(), deleteList: vi.fn() },
  }),
}))

vi.mock('../hooks', () => ({
  useLists: () => state.lists,
  useAllTasks: () => state.tasks,
  useCategories: () => state.categories,
  useAccountPrefs: () => usePrefs(state.accountKey),
  useToday: () => todayLocal(),
}))

const { Sidebar } = await import('./Sidebar')

let run = 0
beforeEach(() => {
  state.accountKey = `sidebar-test-${++run}`
  clearPrefs(state.accountKey)
  state.lists = [
    { id: 'L1', displayName: 'Tasks', wellknownListName: 'defaultList', isOwner: true, isShared: false, sortIndex: 0 },
    { id: 'L2', displayName: 'Groceries', wellknownListName: 'none', isOwner: true, isShared: false, sortIndex: 1 },
  ]
  state.categories = [
    { id: 'c1', displayName: 'Work', color: 'preset7' },
    { id: 'c2', displayName: 'Home & Garden', color: 'preset4' },
  ]
  state.tasks = [
    { ...newLocalTask('L1', 'Open work undated'), categories: ['Work'] },
    { ...newLocalTask('L2', 'Open work future'), dueDate: '2027-01-01', categories: ['Work'] },
    { ...newLocalTask('L1', 'Done work'), completed: 1, status: 'completed', categories: ['Work'] },
    { ...newLocalTask('L2', 'Ad-hoc cat'), categories: ['Legacy'] },
  ]
})

afterEach(cleanup)

function renderSidebar() {
  return render(
    <FluentProvider theme={webLightTheme}>
      <MemoryRouter>
        <Sidebar />
      </MemoryRouter>
    </FluentProvider>,
  )
}

describe('Sidebar', () => {
  it('starts with Lists collapsed and Categories expanded, and toggles both sections', () => {
    renderSidebar()

    const categoriesToggle = screen.getByRole('button', { name: 'Categories' })
    const listsToggle = screen.getByRole('button', { name: 'Lists' })

    expect(categoriesToggle).toHaveAttribute('aria-expanded', 'true')
    expect(listsToggle).toHaveAttribute('aria-expanded', 'false')

    // Categories are visible with open task counts and encoded URLs.
    const workLink = screen.getByRole('link', { name: /Work/ })
    expect(workLink).toHaveAttribute('href', '/categories/Work')
    expect(workLink).toHaveTextContent('Work2')

    const homeLink = screen.getByRole('link', { name: 'Home & Garden' })
    expect(homeLink).toHaveAttribute('href', '/categories/Home%20%26%20Garden')

    // Task-only categories appear too.
    expect(screen.getByRole('link', { name: /Legacy/ })).toHaveAttribute('href', '/categories/Legacy')

    // Lists are hidden until expanded.
    expect(screen.queryByRole('link', { name: /Groceries/ })).toBeNull()

    // Expand Lists.
    fireEvent.click(listsToggle)
    expect(listsToggle).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('link', { name: /Groceries/ })).toHaveAttribute('href', '/lists/L2')

    // Collapse Categories.
    fireEvent.click(categoriesToggle)
    expect(categoriesToggle).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('link', { name: /Work/ })).toBeNull()
  })

  it('expands Lists when clicking New list while collapsed', () => {
    renderSidebar()

    const listsToggle = screen.getByRole('button', { name: 'Lists' })
    expect(listsToggle).toHaveAttribute('aria-expanded', 'false')

    fireEvent.click(screen.getByRole('button', { name: 'New list' }))

    expect(listsToggle).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByLabelText('New list name')).toBeInTheDocument()
  })
})
