import { act, renderHook } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { STORAGE_KEY } from './lib/storage'
import { toDateKey } from './lib/date'
import { mergeRemoteData, useTaskStore, type UndoAction } from './useTaskStore'
import type { AppData, Task } from './types'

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

describe('P0-3 cross-tab merge', () => {
  it('merges a remote snapshot once and writes back local-only tasks when storage is stale', () => {
    const localTask = makeTask({ id: 'task_local', title: '本地任务', inToday: true })
    localStorage.setItem(STORAGE_KEY, JSON.stringify(buildSeed([localTask])))
    let renderCount = 0
    const { result } = renderHook(() => {
      renderCount += 1
      return useTaskStore()
    })
    const remoteTask = makeTask({ id: 'task_remote', title: '远端任务', inToday: true })
    const remote: AppData = {
      ...buildSeed([remoteTask]),
      projects: [...result.current.data.projects].reverse(),
      tags: [...result.current.data.tags].reverse(),
    }
    const remoteRaw = JSON.stringify(remote)
    localStorage.setItem(STORAGE_KEY, remoteRaw)
    const rendersBefore = renderCount
    const setItemSpy = vi.spyOn(Storage.prototype, 'setItem')
    try {
      act(() => {
        window.dispatchEvent(new StorageEvent('storage', { key: STORAGE_KEY, newValue: remoteRaw }))
      })
      expect(setItemSpy).toHaveBeenCalledTimes(1)
      expect(result.current.data.tasks.some((task) => task.id === 'task_remote')).toBe(true)
      expect(result.current.data.tasks.some((task) => task.id === 'task_local')).toBe(true)
      const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as AppData
      expect(stored.tasks.map((task) => task.id).sort()).toEqual(['task_local', 'task_remote'])
      expect(renderCount - rendersBefore).toBe(1)

      act(() => {
        window.dispatchEvent(new StorageEvent('storage', { key: STORAGE_KEY, newValue: remoteRaw }))
      })
      expect(setItemSpy).toHaveBeenCalledTimes(1)
      expect(renderCount - rendersBefore).toBe(1)
    } finally {
      setItemSpy.mockRestore()
    }
  })

  it('does not update state or write storage when a reordered snapshot has no actual change', () => {
    const localTask = makeTask({ id: 'task_local', title: '本地任务' })
    localStorage.setItem(STORAGE_KEY, JSON.stringify(buildSeed([localTask])))
    let renderCount = 0
    const { result } = renderHook(() => {
      renderCount += 1
      return useTaskStore()
    })
    const before = result.current.data
    const reordered: AppData = {
      ...before,
      tasks: [...before.tasks].reverse(),
      projects: [...before.projects].reverse(),
      tags: [...before.tags].reverse(),
    }
    const rendersBefore = renderCount
    const setItemSpy = vi.spyOn(Storage.prototype, 'setItem')
    try {
      act(() => {
        window.dispatchEvent(new StorageEvent('storage', { key: STORAGE_KEY, newValue: JSON.stringify(reordered) }))
      })
      expect(setItemSpy).not.toHaveBeenCalled()
      expect(result.current.data).toBe(before)
      expect(renderCount).toBe(rendersBefore)
    } finally {
      setItemSpy.mockRestore()
    }
  })

  it('does not resurrect a project or tag deleted by another tab', () => {
    const now = new Date().toISOString()
    const project = { id: 'project_keep', name: '保留项目', color: '#123456', createdAt: now, updatedAt: now, version: 1 }
    const tag = { id: 'tag_keep', name: '保留标签', color: '#654321', createdAt: now, updatedAt: now, version: 1 }
    const linkedTask = makeTask({
      id: 'task_link',
      title: '关联任务',
      projectId: 'project_keep',
      tagIds: ['tag_keep'],
      inToday: true,
    })
    localStorage.setItem(STORAGE_KEY, JSON.stringify(buildSeed([linkedTask], [project], [tag])))
    const tabA = renderHook(() => useTaskStore())
    const tabB = renderHook(() => useTaskStore())
    const oldSnapshotA = tabA.result.current.data
    act(() => {
      tabB.result.current.removeProject('project_keep')
      tabB.result.current.removeTag('tag_keep')
    })
    const remote = tabB.result.current.data
    expect(remote.projects.some((item) => item.id === 'project_keep')).toBe(false)
    expect(remote.tags.some((item) => item.id === 'tag_keep')).toBe(false)
    expect(remote.projectTombstones?.some((item) => item.id === 'project_keep')).toBe(true)
    expect(remote.tagTombstones?.some((item) => item.id === 'tag_keep')).toBe(true)

    const mergedDirectly = mergeRemoteData(oldSnapshotA, remote)
    expect(mergedDirectly.data.projects.some((item) => item.id === 'project_keep')).toBe(false)
    expect(mergedDirectly.data.tags.some((item) => item.id === 'tag_keep')).toBe(false)

    const setItemSpy = vi.spyOn(Storage.prototype, 'setItem')
    try {
      act(() => {
        window.dispatchEvent(new StorageEvent('storage', { key: STORAGE_KEY, newValue: JSON.stringify(remote) }))
      })
      expect(setItemSpy).not.toHaveBeenCalled()
      expect(tabA.result.current.data.projects.some((item) => item.id === 'project_keep')).toBe(false)
      expect(tabA.result.current.data.tags.some((item) => item.id === 'tag_keep')).toBe(false)
      const linked = tabA.result.current.data.tasks.find((task) => task.id === 'task_link')
      expect(linked?.projectId).toBeNull()
      expect(linked?.tagIds).toEqual([])
    } finally {
      setItemSpy.mockRestore()
      tabB.unmount()
    }
  })

  it('does not resurrect a task deleted by another tab from an old snapshot', () => {
    const task = makeTask({ id: 'task_deleted', title: '将被删除' })
    localStorage.setItem(STORAGE_KEY, JSON.stringify(buildSeed([task])))
    const tabA = renderHook(() => useTaskStore())
    const tabB = renderHook(() => useTaskStore())
    const oldSnapshotA = tabA.result.current.data
    act(() => {
      tabB.result.current.deleteTask('task_deleted')
    })
    const merged = mergeRemoteData(oldSnapshotA, tabB.result.current.data).data
    const mergedTask = merged.tasks.find((item) => item.id === 'task_deleted')
    expect(mergedTask?.deletedAt).toBeTruthy()
    tabB.unmount()
  })

  it('resolves concurrent task edits deterministically instead of letting an old version overwrite', () => {
    const base = makeTask({
      id: 'task_concurrent',
      title: '基础标题',
      version: 2,
      updatedAt: '2026-12-30T10:00:00.000Z',
    })
    const localNewer = { ...base, title: '本地较新', updatedAt: '2026-12-30T11:00:00.000Z' }
    const remoteOlder = { ...base, title: '远端较旧', updatedAt: '2026-12-30T10:30:00.000Z' }
    const merged = mergeRemoteData(buildSeed([localNewer]), buildSeed([remoteOlder]))
    expect(merged.conflict).toBe(true)
    expect(merged.data.tasks[0].title).toBe('本地较新')

    const remoteNewer = { ...remoteOlder, version: 3, updatedAt: '2026-12-30T12:00:00.000Z' }
    const mergedNewer = mergeRemoteData(buildSeed([localNewer]), buildSeed([remoteNewer]))
    expect(mergedNewer.data.tasks[0].title).toBe('远端较旧')
    expect(mergedNewer.data.tasks[0].version).toBe(3)
  })

  it('records both sides of a field-divergent task conflict and lets the user resolve it', () => {
    const base = makeTask({
      id: 'task_diverge',
      title: '原标题',
      description: '原描述',
      version: 1,
      updatedAt: '2026-12-30T10:00:00.000Z',
    })
    const local = { ...base, title: '本地标题', version: 2, updatedAt: '2026-12-30T10:05:00.000Z' }
    const remote = { ...base, description: '远端描述', version: 2, updatedAt: '2026-12-30T10:06:00.000Z' }
    const merged = mergeRemoteData(buildSeed([local]), buildSeed([remote]))
    expect(merged.conflict).toBe(true)
    expect(merged.conflicts).toHaveLength(1)
    expect(merged.conflicts[0].local.title).toBe('本地标题')
    expect(merged.conflicts[0].remote.description).toBe('远端描述')
    expect(merged.data.taskConflicts).toHaveLength(1)
    const activeAfterMerge = merged.data.tasks.find((task) => task.id === 'task_diverge')
    expect(activeAfterMerge?.id).toBe('task_diverge')
    expect(merged.data.taskConflicts?.[0].local.title).toBe('本地标题')
    expect(merged.data.taskConflicts?.[0].remote.description).toBe('远端描述')

    localStorage.setItem(STORAGE_KEY, JSON.stringify(merged.data))
    const { result } = renderHook(() => useTaskStore())
    act(() => {
      expect(result.current.resolveTaskConflict('task_diverge', 'local')).toBe(true)
    })
    expect(result.current.data.taskConflicts).toHaveLength(0)
    const resolved = result.current.data.tasks.find((task) => task.id === 'task_diverge')
    expect(resolved?.title).toBe('本地标题')
    expect(resolved?.version).toBe(3)
  })

  it('writes back local-only tasks from simultaneous tabs so both survive refresh', () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(buildSeed([])))
    const tabA = renderHook(() => useTaskStore())
    act(() => {
      tabA.result.current.addTask({ title: '同时任务A' })
    })
    const taskB = makeTask({ id: 'task_b_simulated', title: '同时任务B' })
    const staleRemoteRaw = JSON.stringify(buildSeed([taskB]))
    localStorage.setItem(STORAGE_KEY, staleRemoteRaw)
    const setItemSpy = vi.spyOn(Storage.prototype, 'setItem')
    try {
      act(() => {
        window.dispatchEvent(new StorageEvent('storage', { key: STORAGE_KEY, newValue: staleRemoteRaw }))
      })
      expect(setItemSpy).toHaveBeenCalledTimes(1)
      expect(tabA.result.current.data.tasks.map((task) => task.title).sort()).toEqual(['同时任务A', '同时任务B'])
      const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as AppData
      expect(stored.tasks.map((task) => task.title).sort()).toEqual(['同时任务A', '同时任务B'])

      act(() => {
        window.dispatchEvent(new StorageEvent('storage', { key: STORAGE_KEY, newValue: staleRemoteRaw }))
      })
      expect(setItemSpy).toHaveBeenCalledTimes(1)

      tabA.unmount()
      const refreshed = renderHook(() => useTaskStore())
      expect(refreshed.result.current.data.tasks.map((task) => task.title).sort()).toEqual(['同时任务A', '同时任务B'])
    } finally {
      setItemSpy.mockRestore()
    }
  })

  it('writes back conflicts and tombstones without looping when remote snapshots are stale', () => {
    const local = makeTask({
      id: 'task_conflict_writeback',
      title: '本地标题',
      description: '本地描述',
      version: 2,
      updatedAt: '2026-12-30T10:05:00.000Z',
    })
    localStorage.setItem(STORAGE_KEY, JSON.stringify(buildSeed([local])))
    const { result, unmount } = renderHook(() => useTaskStore())
    const remote = { ...local, description: '远端描述', updatedAt: '2026-12-30T10:06:00.000Z' }
    const remoteRaw = JSON.stringify(buildSeed([remote]))
    localStorage.setItem(STORAGE_KEY, remoteRaw)
    const setItemSpy = vi.spyOn(Storage.prototype, 'setItem')
    try {
      act(() => {
        window.dispatchEvent(new StorageEvent('storage', { key: STORAGE_KEY, newValue: remoteRaw }))
      })
      expect(setItemSpy).toHaveBeenCalledTimes(1)
      let stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as AppData
      expect(stored.taskConflicts).toHaveLength(1)
      expect(result.current.data.taskConflicts).toHaveLength(1)

      act(() => {
        window.dispatchEvent(new StorageEvent('storage', { key: STORAGE_KEY, newValue: remoteRaw }))
      })
      expect(setItemSpy).toHaveBeenCalledTimes(1)
      stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as AppData
      expect(stored.taskConflicts).toHaveLength(1)
      unmount()
    } finally {
      setItemSpy.mockRestore()
    }

    const projectId = 'project_tombstone_writeback'
    const now = new Date().toISOString()
    const project = { id: projectId, name: '墓碑项目', color: '#123456', createdAt: now }
    localStorage.setItem(STORAGE_KEY, JSON.stringify(buildSeed([], [project])))
    const tombstoneTab = renderHook(() => useTaskStore())
    act(() => {
      tombstoneTab.result.current.removeProject(projectId)
    })
    const oldRemoteRaw = JSON.stringify(buildSeed([], [project]))
    localStorage.setItem(STORAGE_KEY, oldRemoteRaw)
    const tombstoneWriteSpy = vi.spyOn(Storage.prototype, 'setItem')
    try {
      act(() => {
        window.dispatchEvent(new StorageEvent('storage', { key: STORAGE_KEY, newValue: oldRemoteRaw }))
      })
      expect(tombstoneWriteSpy).toHaveBeenCalledTimes(1)
      const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as AppData
      expect(stored.projects.some((item) => item.id === projectId)).toBe(false)
      expect(stored.projectTombstones?.some((item) => item.id === projectId)).toBe(true)

      act(() => {
        window.dispatchEvent(new StorageEvent('storage', { key: STORAGE_KEY, newValue: oldRemoteRaw }))
      })
      expect(tombstoneWriteSpy).toHaveBeenCalledTimes(1)
    } finally {
      tombstoneWriteSpy.mockRestore()
      tombstoneTab.unmount()
    }
  })
})

describe('P0-2 completion rollback', () => {
  it('rolls back the generated next instance when undoing a completion', () => {
    const today = toDateKey(new Date())
    const recurring = makeTask({
      id: 'task_toggle_rec',
      title: '重复任务',
      startDate: today,
      dueDate: today,
      recurrence: 'daily',
      inToday: true,
    })
    localStorage.setItem(STORAGE_KEY, JSON.stringify(buildSeed([recurring])))
    const { result } = renderHook(() => useTaskStore())
    let undo: UndoAction | null = null
    act(() => {
      undo = result.current.toggleTask('task_toggle_rec')
    })
    expect(undo).not.toBeNull()
    const next = result.current.data.tasks.find((task) => task.recurrenceSourceId === 'task_toggle_rec')
    expect(next).toBeTruthy()
    expect(result.current.data.tasks.find((task) => task.id === 'task_toggle_rec')?.status).toBe('done')

    act(() => {
      const action = undo as UndoAction | null
      action?.run()
    })
    expect(result.current.data.tasks.find((task) => task.id === 'task_toggle_rec')?.status).toBe('todo')
    expect(result.current.data.tasks.some((task) => task.id === next?.id)).toBe(false)

    act(() => {
      result.current.completeTask('task_toggle_rec')
    })
    const activeNext = result.current.data.tasks.filter(
      (task) => task.recurrenceSourceId === 'task_toggle_rec' && task.status !== 'done' && !task.deletedAt,
    )
    expect(activeNext).toHaveLength(1)
    expect(activeNext[0].id).toBe(next?.id)
  })

  it('undoes only completion fields and keeps edits made after completion', () => {
    const today = toDateKey(new Date())
    const recurring = makeTask({
      id: 'task_undo_post_edit',
      title: '完成后编辑',
      description: '原描述',
      startDate: today,
      dueDate: today,
      recurrence: 'daily',
      inToday: true,
    })
    localStorage.setItem(STORAGE_KEY, JSON.stringify(buildSeed([recurring])))
    const { result } = renderHook(() => useTaskStore())
    let undo: UndoAction | null = null
    act(() => {
      undo = result.current.toggleTask('task_undo_post_edit')
    })
    expect(undo).not.toBeNull()
    const versionBeforeUndo = result.current.data.tasks.find((task) => task.id === 'task_undo_post_edit')?.version ?? 1
    act(() => {
      result.current.updateTask('task_undo_post_edit', { description: '完成后再改' })
    })
    act(() => {
      const action = undo as UndoAction | null
      action?.run()
    })
    const restored = result.current.data.tasks.find((task) => task.id === 'task_undo_post_edit')
    expect(restored?.status).toBe('todo')
    expect(restored?.description).toBe('完成后再改')
    expect(restored?.spawnedTaskId).toBeNull()
    expect((restored?.version ?? 0)).toBeGreaterThan(versionBeforeUndo)
    expect(result.current.data.tasks.some((task) => task.recurrenceSourceId === 'task_undo_post_edit')).toBe(false)
  })

  it('rejects saving against a stale base version without changing stored data', () => {
    const task = makeTask({ id: 'task_stale', title: '基准任务', inToday: true })
    localStorage.setItem(STORAGE_KEY, JSON.stringify(buildSeed([task])))
    const { result } = renderHook(() => useTaskStore())
    const before = localStorage.getItem(STORAGE_KEY)
    const resultOfSave = result.current.updateTaskFromDraft('task_stale', {
      title: '旧草稿',
      description: '',
      status: 'todo',
      priority: 'none',
      startDate: '',
      dueDate: '',
      estimatedMinutes: '',
      projectId: '',
      tagIds: [],
      recurrence: '',
      inToday: true,
    }, 99)
    expect(resultOfSave.status).toBe('conflict')
    expect(localStorage.getItem(STORAGE_KEY)).toBe(before)
    expect(result.current.data.tasks.find((item) => item.id === 'task_stale')?.title).toBe('基准任务')
  })

  it('preserves completedAt when editing an already completed task', () => {
    const task = makeTask({
      id: 'task_done_edit',
      title: '已完成任务',
      status: 'done',
      completedAt: '2026-12-28T08:00:00.000Z',
      updatedAt: '2026-12-28T08:00:00.000Z',
    })
    localStorage.setItem(STORAGE_KEY, JSON.stringify(buildSeed([task])))
    const { result } = renderHook(() => useTaskStore())
    act(() => {
      const saved = result.current.updateTaskFromDraft('task_done_edit', {
        title: '已完成任务（已编辑）',
        description: '更新描述',
        status: 'done',
        priority: 'high',
        startDate: '',
        dueDate: '',
        estimatedMinutes: '',
        projectId: '',
        tagIds: [],
        recurrence: '',
        inToday: false,
      }, 1)
      expect(saved.status).toBe('success')
    })
    const updated = result.current.data.tasks.find((item) => item.id === 'task_done_edit')
    expect(updated?.title).toBe('已完成任务（已编辑）')
    expect(updated?.completedAt).toBe('2026-12-28T08:00:00.000Z')
  })

  it('routes direct status updates through recurrence and rollback', () => {
    const today = toDateKey(new Date())
    const recurring = makeTask({
      id: 'task_update_rec',
      title: '直接状态更新',
      startDate: today,
      dueDate: today,
      recurrence: 'daily',
      inToday: true,
    })
    localStorage.setItem(STORAGE_KEY, JSON.stringify(buildSeed([recurring])))
    const { result } = renderHook(() => useTaskStore())
    act(() => {
      result.current.updateTask('task_update_rec', { status: 'done' })
    })
    const activeAfterComplete = result.current.data.tasks.filter(
      (task) => task.recurrenceSourceId === 'task_update_rec' && task.status !== 'done',
    )
    expect(activeAfterComplete).toHaveLength(1)
    expect(result.current.data.tasks.find((task) => task.id === 'task_update_rec')?.status).toBe('done')

    act(() => {
      result.current.updateTask('task_update_rec', { status: 'todo' })
    })
    expect(result.current.data.tasks.find((task) => task.id === 'task_update_rec')?.status).toBe('todo')
    expect(result.current.data.tasks.some((task) => task.id === activeAfterComplete[0].id)).toBe(false)
  })
})
