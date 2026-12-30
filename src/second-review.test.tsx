import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import App from './App'
import { StatsView } from './components/StatsView'
import { createSampleData, STORAGE_KEY } from './lib/storage'
import { formatDate, toDateKey } from './lib/date'
import type { AppData, Task } from './types'

function navButton(name: string) {
  return screen.getAllByRole('button', { name })[0]
}

function makeTask(overrides: Partial<Task> & { id: string; title: string }): Task {
  const now = new Date().toISOString()
  const { id, title, ...rest } = overrides
  return {
    id,
    title,
    description: '',
    status: 'todo',
    priority: 'none',
    startDate: null,
    dueDate: null,
    estimatedMinutes: null,
    projectId: null,
    tagIds: [],
    recurrence: null,
    inToday: false,
    subtasks: [],
    reminders: [],
    completedAt: null,
    deletedAt: null,
    createdAt: now,
    updatedAt: now,
    version: 1,
    spawnedTaskId: null,
    recurrenceSourceId: null,
    ...rest,
  }
}

function buildSeed(tasks: Task[], notificationsEnabled = false): AppData {
  return {
    schemaVersion: 1,
    tasks,
    projects: [],
    tags: [],
    theme: 'light',
    notificationsEnabled,
    onboardingDismissed: true,
    selectedProjectId: null,
    taskTombstones: [],
    projectTombstones: [],
    tagTombstones: [],
    taskConflicts: [],
  }
}

describe('detail task switching and write failure guards', () => {
  it('remounts detail per task when switching through search without writing task A onto task B', async () => {
    const user = userEvent.setup()
    const taskA = makeTask({ id: 'task_a', title: '任务A标题' })
    const taskB = makeTask({ id: 'task_b', title: '任务B标题' })
    localStorage.setItem(STORAGE_KEY, JSON.stringify(buildSeed([taskA, taskB])))
    render(<App />)
    await user.click(navButton('收件箱'))
    await user.click(await screen.findByRole('button', { name: '任务A标题' }))
    let dialog = screen.getByRole('dialog')
    const titleInput = within(dialog).getByLabelText('任务标题')
    await user.clear(titleInput)
    await user.type(titleInput, 'A未保存草稿')

    fireEvent.click(document.querySelector('.top-search') as HTMLButtonElement)
    const searchDialog = await screen.findByRole('dialog', { name: '搜索任务' })
    await user.type(within(searchDialog).getByRole('textbox', { name: '搜索关键词' }), '任务B标题')
    await user.click(within(searchDialog).getByRole('button', { name: /任务B标题/ }))

    dialog = screen.getByRole('dialog')
    expect(within(dialog).getByLabelText('任务标题')).toHaveValue('任务B标题')
    await user.click(within(dialog).getByRole('button', { name: '保存更改' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as AppData
    expect(stored.tasks.find((task) => task.id === 'task_a')?.title).toBe('任务A标题')
    expect(stored.tasks.find((task) => task.id === 'task_b')?.title).toBe('任务B标题')
  })

  it('keeps subtask input and shows a failure when adding, toggling or removing a subtask cannot be written', async () => {
    const user = userEvent.setup()
    const task = makeTask({
      id: 'task_subtask_fail',
      title: '子任务失败任务',
      inToday: true,
      subtasks: [{ id: 'sub_1', title: '已有子任务', completed: false }],
    })
    localStorage.setItem(STORAGE_KEY, JSON.stringify(buildSeed([task])))
    render(<App />)
    await user.click(await screen.findByRole('button', { name: '子任务失败任务' }))
    const dialog = screen.getByRole('dialog')
    const subtaskInput = within(dialog).getByLabelText('新子任务标题')
    await user.type(subtaskInput, '失败也要保留')
    const setItemSpy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota exceeded')
    })
    try {
      await user.click(within(dialog).getByRole('button', { name: '添加' }))
      expect(await within(dialog).findByText(/子任务未能写入浏览器存储/)).toBeInTheDocument()
      expect(subtaskInput).toHaveValue('失败也要保留')

      await user.click(within(dialog).getByRole('button', { name: '完成子任务' }))
      expect(await within(dialog).findByText(/子任务状态未能写入浏览器存储/)).toBeInTheDocument()
      expect(within(dialog).getByRole('button', { name: '完成子任务' })).toBeInTheDocument()
    } finally {
      setItemSpy.mockRestore()
    }
  })

  it('keeps project and tag creation input and reports write failures', async () => {
    const user = userEvent.setup()
    localStorage.setItem(STORAGE_KEY, JSON.stringify(buildSeed([])))
    render(<App />)
    await user.click(screen.getAllByRole('button', { name: /全部项目/ })[0])
    const setItemSpy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota exceeded')
    })
    try {
      const projectInput = screen.getByLabelText('新项目名称')
      await user.type(projectInput, '写入失败项目')
      const projectForm = projectInput.closest('form') as HTMLFormElement
      await user.click(within(projectForm).getByRole('button', { name: /创建/ }))
      expect(await screen.findByText(/项目未能写入浏览器存储/)).toBeInTheDocument()
      expect(projectInput).toHaveValue('写入失败项目')

      const tagInput = screen.getByLabelText('新标签名称')
      await user.type(tagInput, '写入失败标签')
      const tagForm = tagInput.closest('form') as HTMLFormElement
      await user.click(within(tagForm).getByRole('button', { name: /创建/ }))
      expect(await screen.findByText(/标签未能写入浏览器存储/)).toBeInTheDocument()
      expect(tagInput).toHaveValue('写入失败标签')
    } finally {
      setItemSpy.mockRestore()
    }
  })

  it('refuses shortcut Enter/Space hijacking when a button has focus', async () => {
    const user = userEvent.setup()
    const today = toDateKey(new Date())
    const task = makeTask({ id: 'task_keys', title: '键盘任务', startDate: today, dueDate: today, inToday: true })
    localStorage.setItem(STORAGE_KEY, JSON.stringify(buildSeed([task])))
    render(<App />)
    const row = screen.getByText('键盘任务').closest('article') as HTMLElement
    fireEvent.click(row)
    const upcomingButton = screen.getAllByRole('button', { name: '即将到来' })[0]
    upcomingButton.focus()
    await user.keyboard('{Enter}')
    expect(screen.getByRole('heading', { name: '即将到来' })).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

    await user.click(navButton('今日'))
    const todayRow = screen.getByText('键盘任务').closest('article') as HTMLElement
    fireEvent.click(todayRow)
    const inboxButton = screen.getAllByRole('button', { name: '收件箱' })[0]
    inboxButton.focus()
    await user.keyboard(' ')
    expect(screen.getByRole('heading', { name: '收件箱' })).toBeInTheDocument()
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as AppData
    expect(stored.tasks.find((item) => item.id === 'task_keys')?.status).toBe('todo')
  })
})

describe('recycle bin, undo and local dates', () => {
  it('reports recycle restore and clear failures, keeps items, and shows local deletion dates', async () => {
    const user = userEvent.setup()
    const localMidnight = new Date(2026, 11, 30, 0, 30)
    const deletedTask = makeTask({
      id: 'task_recycled',
      title: '回收站任务',
      deletedAt: localMidnight.toISOString(),
    })
    localStorage.setItem(STORAGE_KEY, JSON.stringify(buildSeed([deletedTask])))
    render(<App />)
    await user.click(navButton('设置'))
    expect(screen.getByText(new RegExp(`删除于 ${formatDate('2026-12-30')}`))).toBeInTheDocument()

    const setItemSpy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota exceeded')
    })
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true)
    try {
      await user.click(screen.getByRole('button', { name: /恢复/ }))
      expect(await screen.findByText(/恢复失败/)).toBeInTheDocument()
      expect(screen.getByText('回收站任务')).toBeInTheDocument()

      await user.click(screen.getByRole('button', { name: /清空回收站/ }))
      expect(await screen.findByText(/清空失败/)).toBeInTheDocument()
      expect(screen.getByText('回收站任务')).toBeInTheDocument()
    } finally {
      setItemSpy.mockRestore()
      confirmSpy.mockRestore()
    }
  })

  it('keeps the undo toast open when the undo write fails', async () => {
    const user = userEvent.setup()
    const task = makeTask({ id: 'task_undo', title: '撤销失败任务', inToday: true })
    localStorage.setItem(STORAGE_KEY, JSON.stringify(buildSeed([task])))
    render(<App />)
    await user.click(await screen.findByRole('button', { name: '完成任务：撤销失败任务' }))
    expect(await screen.findByText(/任务已完成/)).toBeInTheDocument()
    const setItemSpy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota exceeded')
    })
    try {
      await user.click(screen.getByRole('button', { name: '撤销' }))
      expect(await screen.findByText(/本地保存失败/)).toBeInTheDocument()
      expect(screen.getByRole('button', { name: '撤销' })).toBeInTheDocument()
      const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as AppData
      expect(stored.tasks.find((item) => item.id === 'task_undo')?.status).toBe('done')
    } finally {
      setItemSpy.mockRestore()
    }
  })

  it('counts completed today using local dates in stats', () => {
    const localMidnight = new Date(2026, 11, 30, 0, 30)
    const doneTask = makeTask({
      id: 'task_stats_date',
      title: '本地午夜完成',
      status: 'done',
      completedAt: localMidnight.toISOString(),
    })
    render(<StatsView tasks={[doneTask]} projects={[]} today="2026-12-30" />)
    expect(screen.getByText('今天完成 1 项')).toBeInTheDocument()
  })
})

describe('conflicts, recovery and reminders UI', () => {
  it('shows an explicit conflict UI for same-version field divergence and allows choosing a version', async () => {
    const user = userEvent.setup()
    const base = makeTask({ id: 'task_ui_conflict', title: '本地标题', description: '本地描述', inToday: true })
    const local = { ...base, version: 2, updatedAt: '2026-12-30T10:05:00.000Z' }
    localStorage.setItem(STORAGE_KEY, JSON.stringify(buildSeed([local])))
    render(<App />)
    const remote = {
      ...local,
      description: '远端描述',
      updatedAt: '2026-12-30T10:06:00.000Z',
    }
    const remoteRaw = JSON.stringify({ ...buildSeed([remote]), taskConflicts: [] })
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: STORAGE_KEY, newValue: remoteRaw }))
    })
    expect(await screen.findByText(/任务冲突：本地标题/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '保留本地版本' }))
    await waitFor(() => expect(screen.queryByText(/任务冲突：本地标题/)).not.toBeInTheDocument())
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as AppData
    const resolved = stored.tasks.find((task) => task.id === 'task_ui_conflict')
    expect(resolved?.title).toBe('本地标题')
    expect(resolved?.description).toBe('本地描述')
    expect(resolved?.version).toBe(3)
  })

  it('enters recovery mode instead of crashing on field-corrupted stored tasks', () => {
    const corrupted = JSON.parse(JSON.stringify(createSampleData())) as { tasks: Array<Record<string, unknown>> }
    delete corrupted.tasks[0].createdAt
    delete corrupted.tasks[0].priority
    const raw = JSON.stringify(corrupted)
    localStorage.setItem(STORAGE_KEY, raw)
    render(<App />)
    expect(screen.getByText(/本地数据无法读取/)).toBeInTheDocument()
    expect(screen.getByText(/整理本周优先级/)).toBeInTheDocument()
  })

  it('allows adding a reminder in detail and displays an in-app reminder notice when it is due', async () => {
    const user = userEvent.setup()
    const task = makeTask({ id: 'task_ui_reminder', title: '提醒UI任务', inToday: true })
    localStorage.setItem(STORAGE_KEY, JSON.stringify(buildSeed([task])))
    render(<App />)
    await user.click(await screen.findByRole('button', { name: '提醒UI任务' }))
    const dialog = screen.getByRole('dialog')
    const dueTime = new Date(Date.now() - 60_000)
    const localValue = `${dueTime.getFullYear()}-${String(dueTime.getMonth() + 1).padStart(2, '0')}-${String(dueTime.getDate()).padStart(2, '0')}T${String(dueTime.getHours()).padStart(2, '0')}:${String(dueTime.getMinutes()).padStart(2, '0')}`
    fireEvent.change(within(dialog).getByLabelText('提醒时间'), { target: { value: localValue } })
    await user.click(within(dialog).getByRole('button', { name: '添加提醒' }))
    expect(within(dialog).getByText(/待提醒/)).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: '保存更改' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(await screen.findByText(/任务提醒：提醒UI任务/)).toBeInTheDocument()
    await waitFor(() => {
      const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as AppData
      expect(stored.tasks.find((item) => item.id === 'task_ui_reminder')?.reminders?.[0].status).toBe('sent')
    })
    await user.click(screen.getByRole('button', { name: '知道了' }))
    expect(screen.queryByText(/任务提醒：提醒UI任务/)).not.toBeInTheDocument()
  })
})
