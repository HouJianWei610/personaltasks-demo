import { act, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { STORAGE_KEY } from './lib/storage'
import { useTaskStore } from './useTaskStore'
import type { AppData, Task, TaskReminder } from './types'

const originalNotification = Object.getOwnPropertyDescriptor(window, 'Notification')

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
    inToday: true,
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

function buildSeed(tasks: Task[], notificationsEnabled = true): AppData {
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

function makeReminder(overrides: Partial<TaskReminder> = {}): TaskReminder {
  return {
    id: 'rem_1',
    remindAt: new Date(Date.now() - 60_000).toISOString(),
    channel: 'browser',
    status: 'pending',
    sentAt: null,
    ...overrides,
  }
}

function installNotification(permission: NotificationPermission) {
  const instances: Array<{ title: string; body?: string }> = []
  class MockNotification {
    static permission: NotificationPermission = permission
    static requestPermission = vi.fn(async () => permission)
    title: string
    body?: string
    constructor(title: string, options?: NotificationOptions) {
      this.title = title
      this.body = options?.body
      instances.push({ title, body: options?.body })
    }
    close() {}
  }
  Object.defineProperty(window, 'Notification', { value: MockNotification, configurable: true, writable: true })
  return { instances }
}

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  if (originalNotification) {
    Object.defineProperty(window, 'Notification', originalNotification)
  } else {
    delete (window as unknown as Record<string, unknown>).Notification
  }
})

describe('reminder delivery', () => {
  it('delivers an in-app notice and a browser notification when permission is granted', () => {
    const { instances } = installNotification('granted')
    const task = makeTask({ id: 'task_reminder', title: '提醒任务', reminders: [makeReminder()] })
    localStorage.setItem(STORAGE_KEY, JSON.stringify(buildSeed([task])))
    const { result, unmount } = renderHook(() => useTaskStore())
    expect(result.current.reminderNotices).toHaveLength(1)
    expect(result.current.reminderNotices[0].channel).toBe('browser')
    expect(result.current.reminderNotices[0].message).toContain('提醒任务')
    expect(instances).toHaveLength(1)
    expect(instances[0].title).toBe('提醒任务')
    const delivered = result.current.data.tasks.find((item) => item.id === 'task_reminder')
    expect(delivered?.reminders?.[0].status).toBe('sent')
    expect(delivered?.reminders?.[0].sentAt).toBeTruthy()

    unmount()
    const reopened = renderHook(() => useTaskStore())
    expect(reopened.result.current.reminderNotices).toHaveLength(0)
    expect(instances).toHaveLength(1)
  })

  it('still delivers an in-app notice when browser permission is denied', () => {
    const { instances } = installNotification('denied')
    const task = makeTask({ id: 'task_reminder', title: '拒绝通知任务', reminders: [makeReminder()] })
    localStorage.setItem(STORAGE_KEY, JSON.stringify(buildSeed([task])))
    const { result } = renderHook(() => useTaskStore())
    expect(instances).toHaveLength(0)
    expect(result.current.reminderNotices).toHaveLength(1)
    expect(result.current.reminderNotices[0].channel).toBe('in_app')
    expect(result.current.reminderNotices[0].message).toContain('拒绝通知任务')
    expect(result.current.data.tasks[0].reminders?.[0].status).toBe('sent')
  })

  it('turns reminders delayed more than 30 minutes into a late in-app summary without browser notification', () => {
    const { instances } = installNotification('granted')
    const lateReminder = makeReminder({
      remindAt: new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString(),
    })
    const task = makeTask({ id: 'task_late', title: '迟到提醒任务', reminders: [lateReminder] })
    localStorage.setItem(STORAGE_KEY, JSON.stringify(buildSeed([task])))
    const { result } = renderHook(() => useTaskStore())
    expect(instances).toHaveLength(0)
    expect(result.current.reminderNotices).toHaveLength(1)
    expect(result.current.reminderNotices[0].late).toBe(true)
    expect(result.current.reminderNotices[0].message).toContain('超过 30 分钟')
    expect(result.current.reminderNotices[0].message).toContain('站内汇总')
    const stored = result.current.data.tasks[0].reminders?.[0]
    expect(stored?.status).toBe('missed')
    expect(stored?.sentAt).toBeNull()
  })

  it('schedules future reminders and does not duplicate them', () => {
    vi.useFakeTimers()
    const baseTime = new Date(2026, 11, 30, 10, 0, 0)
    vi.setSystemTime(baseTime)
    const { instances } = installNotification('granted')
    const future = makeReminder({ remindAt: new Date(baseTime.getTime() + 30_000).toISOString() })
    const task = makeTask({ id: 'task_future', title: '未来提醒', reminders: [future] })
    localStorage.setItem(STORAGE_KEY, JSON.stringify(buildSeed([task])))
    const { result } = renderHook(() => useTaskStore())
    expect(instances).toHaveLength(0)
    act(() => {
      vi.advanceTimersByTime(60_000)
    })
    expect(instances).toHaveLength(1)
    expect(result.current.reminderNotices).toHaveLength(1)
    act(() => {
      vi.advanceTimersByTime(60_000)
    })
    expect(instances).toHaveLength(1)
    expect(result.current.reminderNotices).toHaveLength(1)
    expect(result.current.data.tasks[0].reminders?.[0].status).toBe('sent')
  })

  it('cancels pending reminders when the task is completed', () => {
    const future = makeReminder({ remindAt: new Date(Date.now() + 60 * 60 * 1000).toISOString() })
    const task = makeTask({ id: 'task_cancel', title: '完成后取消提醒', reminders: [future] })
    localStorage.setItem(STORAGE_KEY, JSON.stringify(buildSeed([task])))
    const { result } = renderHook(() => useTaskStore())
    act(() => {
      result.current.completeTask('task_cancel')
    })
    const completed = result.current.data.tasks.find((item) => item.id === 'task_cancel')
    expect(completed?.status).toBe('done')
    expect(completed?.reminders?.[0].status).toBe('cancelled')
  })

  it('does not notify or mark sent when the reminder state cannot be committed', () => {
    const { instances } = installNotification('granted')
    const task = makeTask({ id: 'task_write_fail', title: '写入失败提醒', reminders: [makeReminder()] })
    const raw = JSON.stringify(buildSeed([task]))
    localStorage.setItem(STORAGE_KEY, raw)
    const setItemSpy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota exceeded')
    })
    try {
      const { result } = renderHook(() => useTaskStore())
      expect(instances).toHaveLength(0)
      expect(result.current.reminderNotices).toHaveLength(0)
      const pending = result.current.data.tasks[0].reminders?.[0]
      expect(pending?.status).toBe('pending')
      expect(pending?.sentAt).toBeNull()
      expect(localStorage.getItem(STORAGE_KEY)).toBe(raw)

      setItemSpy.mockRestore()
      act(() => {
        result.current.checkReminders()
      })
      expect(instances).toHaveLength(1)
      expect(result.current.reminderNotices).toHaveLength(1)
      expect(result.current.data.tasks[0].reminders?.[0].status).toBe('sent')
    } finally {
      setItemSpy.mockRestore()
    }
  })

  it('cancels pending reminders on delete and restores them when deletion is undone', () => {
    const future = makeReminder({ remindAt: new Date(Date.now() + 60 * 60 * 1000).toISOString() })
    const task = makeTask({ id: 'task_delete_reminder', title: '删除取消提醒', reminders: [future] })
    localStorage.setItem(STORAGE_KEY, JSON.stringify(buildSeed([task])))
    const { result } = renderHook(() => useTaskStore())
    let undo: ReturnType<typeof result.current.deleteTask> = null
    act(() => {
      undo = result.current.deleteTask('task_delete_reminder')
    })
    expect(undo).not.toBeNull()
    const deleted = result.current.data.tasks.find((item) => item.id === 'task_delete_reminder')
    expect(deleted?.deletedAt).toBeTruthy()
    expect(deleted?.reminders?.[0].status).toBe('cancelled')

    act(() => {
      undo?.run()
    })
    const restored = result.current.data.tasks.find((item) => item.id === 'task_delete_reminder')
    expect(restored?.deletedAt).toBeNull()
    expect(restored?.reminders?.[0].status).toBe('pending')
  })

  it('sends at most one same-task reminder within five minutes', () => {
    vi.useFakeTimers()
    const baseTime = new Date(2026, 11, 30, 10, 0, 0)
    vi.setSystemTime(baseTime)
    const { instances } = installNotification('granted')
    const first = makeReminder({
      id: 'rem_first',
      remindAt: new Date(baseTime.getTime() - 60_000).toISOString(),
    })
    const second = makeReminder({
      id: 'rem_second',
      remindAt: new Date(baseTime.getTime() + 2 * 60_000).toISOString(),
    })
    const task = makeTask({ id: 'task_dedup', title: '去重提醒', reminders: [first, second] })
    localStorage.setItem(STORAGE_KEY, JSON.stringify(buildSeed([task])))
    const { result } = renderHook(() => useTaskStore())
    expect(instances).toHaveLength(1)
    act(() => {
      vi.advanceTimersByTime(2 * 60_000 + 30_000)
    })
    expect(instances).toHaveLength(1)
    expect(result.current.reminderNotices).toHaveLength(1)
    expect(result.current.data.tasks[0].reminders?.find((reminder) => reminder.id === 'rem_second')?.status).toBe('cancelled')
  })
})
