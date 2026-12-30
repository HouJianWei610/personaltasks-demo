import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import App from './App'
import { STORAGE_KEY, createSampleData } from './lib/storage'
import { toDateKey } from './lib/date'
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

function buildSeed(tasks: Task[], projects: AppData['projects'] = [], tags: AppData['tags'] = []): AppData {
  return {
    schemaVersion: 1,
    tasks,
    projects,
    tags,
    theme: 'light',
    notificationsEnabled: false,
    onboardingDismissed: true,
    selectedProjectId: null,
    taskTombstones: [],
    projectTombstones: [],
    tagTombstones: [],
  }
}

function uploadJson(content: string) {
  const input = screen.getByLabelText('选择导入文件') as HTMLInputElement
  const file = new File([content], 'import.json', { type: 'application/json' })
  if (typeof file.text !== 'function') {
    Object.defineProperty(file, 'text', { value: async () => content })
  }
  fireEvent.change(input, { target: { files: [file] } })
}

describe('P0-1 strict import', () => {
  it('keeps current data unchanged and never reports success for failed imports', async () => {
    const user = userEvent.setup()
    const oldTask = makeTask({ id: 'task_keep', title: '保留旧任务' })
    localStorage.setItem(STORAGE_KEY, JSON.stringify(buildSeed([oldTask])))
    render(<App />)
    await user.click(navButton('设置'))

    const valid = JSON.parse(JSON.stringify(createSampleData(new Date()))) as AppData
    const dangling = JSON.parse(JSON.stringify(valid)) as AppData
    dangling.tasks[0] = { ...dangling.tasks[0], projectId: 'missing_project' }
    const oldRaw = localStorage.getItem(STORAGE_KEY)
    const cases: Array<[string, RegExp]> = [
      ['{broken', /不是有效的 JSON/],
      [JSON.stringify({ ...valid, schemaVersion: 2 }), /不支持的数据版本/],
      [JSON.stringify(dangling), /不存在的项目/],
    ]
    for (const [raw, expected] of cases) {
      uploadJson(raw)
      expect(await screen.findByText(expected)).toBeInTheDocument()
      expect(screen.queryByText(/已导入/)).not.toBeInTheDocument()
      expect(localStorage.getItem(STORAGE_KEY)).toBe(oldRaw)
    }

    const setItemSpy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota exceeded')
    })
    try {
      uploadJson(JSON.stringify(valid))
      expect(await screen.findByText(/写入浏览器存储失败/)).toBeInTheDocument()
      expect(screen.queryByText(/已导入/)).not.toBeInTheDocument()
      expect(localStorage.getItem(STORAGE_KEY)).toBe(oldRaw)
    } finally {
      setItemSpy.mockRestore()
    }

    await user.click(navButton('收件箱'))
    expect(await screen.findByRole('button', { name: '保留旧任务' })).toBeInTheDocument()
  })

  it('replaces data and reports imported count only after a complete write', async () => {
    const user = userEvent.setup()
    const oldTask = makeTask({ id: 'task_old', title: '旧任务', inToday: true })
    localStorage.setItem(STORAGE_KEY, JSON.stringify(buildSeed([oldTask])))
    render(<App />)
    await user.click(navButton('设置'))
    const today = toDateKey(new Date())
    const importedTask = makeTask({ id: 'task_imported', title: '导入任务', startDate: today, dueDate: today, inToday: true })
    uploadJson(JSON.stringify(buildSeed([importedTask])))
    expect(await screen.findByText('已导入 1 个任务。')).toBeInTheDocument()
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as AppData
    expect(stored.tasks.map((task) => task.id)).toEqual(['task_imported'])
  })
})

describe('P0-2 detail draft version safety', () => {
  it('completes a recurring task in detail and saves without creating a second active instance', async () => {
    const user = userEvent.setup()
    const today = toDateKey(new Date())
    const recurring = makeTask({
      id: 'task_rec',
      title: '每日复盘',
      startDate: today,
      dueDate: today,
      inToday: true,
      recurrence: 'daily',
    })
    localStorage.setItem(STORAGE_KEY, JSON.stringify(buildSeed([recurring])))
    render(<App />)
    await user.click(await screen.findByRole('button', { name: '每日复盘' }))
    const dialog = screen.getByRole('dialog')
    await user.click(within(dialog).getByRole('button', { name: '完成任务' }))
    expect(await screen.findByText(/已完成，下一次安排在/)).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: '保存更改' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())

    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as AppData
    const originals = stored.tasks.filter((task) => task.title === '每日复盘')
    const active = originals.filter((task) => task.status !== 'done' && !task.deletedAt)
    expect(originals).toHaveLength(2)
    expect(new Set(originals.map((task) => task.id)).size).toBe(2)
    expect(active).toHaveLength(1)
    expect(originals.find((task) => task.id === 'task_rec')?.status).toBe('done')
    expect(originals.find((task) => task.id === 'task_rec')?.spawnedTaskId).toBe(active[0].id)
  })

  it('generates exactly one next instance when completing through the status field', async () => {
    const user = userEvent.setup()
    const today = toDateKey(new Date())
    const recurring = makeTask({
      id: 'task_status_rec',
      title: '状态完成重复任务',
      startDate: today,
      dueDate: today,
      inToday: true,
      recurrence: 'daily',
    })
    localStorage.setItem(STORAGE_KEY, JSON.stringify(buildSeed([recurring])))
    render(<App />)
    await user.click(await screen.findByRole('button', { name: '状态完成重复任务' }))
    const dialog = screen.getByRole('dialog')
    await user.selectOptions(within(dialog).getByLabelText('状态'), 'done')
    await user.click(within(dialog).getByRole('button', { name: '保存更改' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())

    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as AppData
    const instances = stored.tasks.filter((task) => task.title === '状态完成重复任务')
    expect(instances).toHaveLength(2)
    expect(instances.filter((task) => task.status !== 'done' && !task.deletedAt)).toHaveLength(1)
    expect(stored.tasks.find((task) => task.id === 'task_status_rec')?.status).toBe('done')
  })

  it('rejects saving a stale draft after a store version update and preserves user input', async () => {
    const user = userEvent.setup()
    const task = makeTask({ id: 'task_conflict', title: '原始标题', inToday: true })
    localStorage.setItem(STORAGE_KEY, JSON.stringify(buildSeed([task])))
    render(<App />)
    await user.click(await screen.findByRole('button', { name: '原始标题' }))
    const dialog = screen.getByRole('dialog')
    const titleInput = within(dialog).getByLabelText('任务标题')
    await user.clear(titleInput)
    await user.type(titleInput, '本地草稿')

    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as AppData
    const remote: AppData = {
      ...raw,
      tasks: raw.tasks.map((item) => (item.id === 'task_conflict'
        ? { ...item, title: '外部更新标题', version: 2, updatedAt: new Date().toISOString() }
        : item)),
    }
    const remoteRaw = JSON.stringify(remote)
    localStorage.setItem(STORAGE_KEY, remoteRaw)
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: STORAGE_KEY, newValue: remoteRaw }))
    })

    expect(await within(dialog).findByText(/任务已在其他位置更新/)).toBeInTheDocument()
    expect(within(dialog).getByLabelText('任务标题')).toHaveValue('本地草稿')
    await user.click(within(dialog).getByRole('button', { name: '保存更改' }))
    expect(await within(dialog).findByText(/当前草稿未保存/)).toBeInTheDocument()
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(within(dialog).getByLabelText('任务标题')).toHaveValue('本地草稿')

    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as AppData
    const storedTask = stored.tasks.find((item) => item.id === 'task_conflict')
    expect(storedTask?.title).toBe('外部更新标题')
    expect(storedTask?.version).toBe(2)
  })
})
