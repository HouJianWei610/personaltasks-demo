import { useEffect, useRef, useState } from 'react'
import type {
  AppData,
  ImportResult,
  NewTaskInput,
  Priority,
  Project,
  ReminderNotice,
  Tag,
  Task,
  TaskConflict,
  TaskDraft,
  TaskSaveResult,
  Theme,
  Tombstone,
} from './types'
import { cancelReminders, completeTaskWithRecurrence, createTask as createTaskRecord } from './lib/tasks'
import {
  loadDataWithStatus,
  parseImportData,
  parseStoredDataWithStatus,
  RECOVERY_KEY,
  saveData,
  STORAGE_KEY,
  validateImportedData,
} from './lib/storage'

export interface UndoAction {
  message: string
  run: () => boolean
}

interface SyncRecord {
  id: string
  version?: number
  updatedAt?: string
  createdAt?: string
  deletedAt?: string | null
}

function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`
  if (value && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, entryValue]) => entryValue !== undefined)
      .sort(([left], [right]) => left.localeCompare(right))
    return `{${entries.map(([key, entryValue]) => `${JSON.stringify(key)}:${stableStringify(entryValue)}`).join(',')}}`
  }
  return JSON.stringify(value) ?? 'null'
}

function canonicalTaskForCompare(task: Task): unknown {
  return {
    ...task,
    tagIds: [...task.tagIds].sort(),
    subtasks: task.subtasks ?? [],
    reminders: task.reminders ?? [],
    version: task.version ?? 1,
    spawnedTaskId: task.spawnedTaskId ?? null,
    recurrenceSourceId: task.recurrenceSourceId ?? null,
  }
}

function canonicalDataForCompare(data: AppData): unknown {
  return {
    ...data,
    tasks: [...data.tasks].sort((left, right) => left.id.localeCompare(right.id)).map(canonicalTaskForCompare),
    projects: [...data.projects].sort((left, right) => left.id.localeCompare(right.id)),
    tags: [...data.tags].sort((left, right) => left.id.localeCompare(right.id)),
    taskTombstones: [...(data.taskTombstones ?? [])].sort((left, right) => left.id.localeCompare(right.id)),
    projectTombstones: [...(data.projectTombstones ?? [])].sort((left, right) => left.id.localeCompare(right.id)),
    tagTombstones: [...(data.tagTombstones ?? [])].sort((left, right) => left.id.localeCompare(right.id)),
    taskConflicts: [...(data.taskConflicts ?? [])]
      .sort((left, right) => left.taskId.localeCompare(right.taskId))
      .map((conflict) => ({
        taskId: conflict.taskId,
        local: canonicalTaskForCompare(conflict.local),
        remote: canonicalTaskForCompare(conflict.remote),
        detectedAt: conflict.detectedAt,
      })),
  }
}

export function isSameAppData(left: AppData, right: AppData): boolean {
  return stableStringify(canonicalDataForCompare(left)) === stableStringify(canonicalDataForCompare(right))
}

function recordVersion(record: SyncRecord): number {
  return record.version ?? 1
}

function recordTimestamp(record: SyncRecord): string {
  return record.updatedAt ?? record.createdAt ?? ''
}

function compareRecords(local: SyncRecord, remote: SyncRecord): number {
  const versionDifference = recordVersion(local) - recordVersion(remote)
  if (versionDifference !== 0) return versionDifference
  const timestampDifference = recordTimestamp(local).localeCompare(recordTimestamp(remote))
  if (timestampDifference !== 0) return timestampDifference
  const localDeleted = Boolean(local.deletedAt)
  const remoteDeleted = Boolean(remote.deletedAt)
  if (localDeleted !== remoteDeleted) return localDeleted ? 1 : -1
  return 0
}

function mergeById<T extends SyncRecord>(
  left: T[],
  right: T[],
  onDiverge?: (local: T, remote: T) => void,
): { items: T[]; conflict: boolean } {
  const items = [...left]
  const indexById = new Map(items.map((item, index) => [item.id, index]))
  let conflict = false
  const remoteOnly: T[] = []
  for (const remote of right) {
    const index = indexById.get(remote.id)
    if (index === undefined) {
      remoteOnly.push(remote)
      continue
    }
    const local = items[index]
    if (stableStringify(local) === stableStringify(remote)) continue
    const sameVersion = recordVersion(local) === recordVersion(remote)
    if (sameVersion) {
      conflict = true
      onDiverge?.(local, remote)
    }
    const comparison = compareRecords(local, remote)
    if (comparison < 0) {
      items[index] = remote
    } else if (comparison === 0 && stableStringify(remote) > stableStringify(local)) {
      items[index] = remote
    }
  }
  remoteOnly.sort((leftItem, rightItem) => leftItem.id.localeCompare(rightItem.id))
  items.push(...remoteOnly)
  return { items, conflict }
}

function mergeTombstones(local: Tombstone[] = [], remote: Tombstone[] = []): { items: Tombstone[]; conflict: boolean } {
  return mergeById(local, remote)
}

function mergeTaskConflicts(local: TaskConflict[] = [], remote: TaskConflict[] = []): TaskConflict[] {
  const byTaskId = new Map<string, TaskConflict>()
  const remember = (conflict: TaskConflict) => {
    const existing = byTaskId.get(conflict.taskId)
    if (!existing) {
      byTaskId.set(conflict.taskId, conflict)
      return
    }
    if (stableStringify(conflict) === stableStringify(existing)) return
    if (stableStringify(conflict) > stableStringify(existing)) {
      byTaskId.set(conflict.taskId, conflict)
    }
  }
  local.forEach(remember)
  remote.forEach(remember)
  return [...byTaskId.values()]
}

function withoutTaskConflict(data: AppData, taskId: string): AppData {
  const conflicts = data.taskConflicts ?? []
  if (!conflicts.some((conflict) => conflict.taskId === taskId)) return data
  return { ...data, taskConflicts: conflicts.filter((conflict) => conflict.taskId !== taskId) }
}

function resolveTombstones<T extends { id: string; version?: number }>(items: T[], tombstones: Tombstone[]): T[] {
  if (tombstones.length === 0) return items
  const tombstoneById = new Map(tombstones.map((tombstone) => [tombstone.id, tombstone]))
  return items.filter((item) => {
    const tombstone = tombstoneById.get(item.id)
    if (!tombstone) return true
    return recordVersion(item) > tombstone.version
  })
}

function sanitizeReferences(data: AppData): AppData {
  const projectIds = new Set(data.projects.map((project) => project.id))
  const tagIds = new Set(data.tags.map((tag) => tag.id))
  let changed = false
  const tasks = data.tasks.map((task) => {
    const projectId = task.projectId !== null && !projectIds.has(task.projectId) ? null : task.projectId
    const nextTagIds = task.tagIds.filter((tagId) => tagIds.has(tagId))
    if (projectId === task.projectId && nextTagIds.length === task.tagIds.length) return task
    changed = true
    return { ...task, projectId, tagIds: nextTagIds }
  })
  const selectedProjectId = data.selectedProjectId !== null && !projectIds.has(data.selectedProjectId)
    ? null
    : data.selectedProjectId
  if (!changed && selectedProjectId === data.selectedProjectId) return data
  return { ...data, tasks, selectedProjectId }
}

export function mergeRemoteData(local: AppData, remote: AppData): { data: AppData; conflict: boolean; conflicts: TaskConflict[] } {
  const detectedConflicts: TaskConflict[] = []
  const taskResult = mergeById(local.tasks, remote.tasks, (localTask, remoteTask) => {
    const detectedAt = localTask.updatedAt >= remoteTask.updatedAt ? localTask.updatedAt : remoteTask.updatedAt
    detectedConflicts.push({ taskId: localTask.id, local: localTask, remote: remoteTask, detectedAt })
  })
  const projectResult = mergeById(local.projects, remote.projects)
  const tagResult = mergeById(local.tags, remote.tags)
  const taskTombstoneResult = mergeTombstones(local.taskTombstones, remote.taskTombstones)
  const projectTombstoneResult = mergeTombstones(local.projectTombstones, remote.projectTombstones)
  const tagTombstoneResult = mergeTombstones(local.tagTombstones, remote.tagTombstones)
  const mergedTasks = resolveTombstones(taskResult.items, taskTombstoneResult.items)
  const conflictById = new Map(
    mergeTaskConflicts(local.taskConflicts, remote.taskConflicts).map((conflict) => [conflict.taskId, conflict]),
  )
  for (const conflict of detectedConflicts) {
    if (!conflictById.has(conflict.taskId)) conflictById.set(conflict.taskId, conflict)
  }
  const taskConflicts = [...conflictById.values()].filter((conflict) => mergedTasks.some((task) => task.id === conflict.taskId))
  const data = sanitizeReferences({
    ...local,
    tasks: mergedTasks,
    projects: resolveTombstones(projectResult.items, projectTombstoneResult.items),
    tags: resolveTombstones(tagResult.items, tagTombstoneResult.items),
    taskTombstones: taskTombstoneResult.items,
    projectTombstones: projectTombstoneResult.items,
    tagTombstones: tagTombstoneResult.items,
    taskConflicts,
  })
  return {
    data,
    conflict: taskResult.conflict
      || projectResult.conflict
      || tagResult.conflict
      || taskTombstoneResult.conflict
      || projectTombstoneResult.conflict
      || tagTombstoneResult.conflict
      || taskConflicts.length > 0,
    conflicts: taskConflicts,
  }
}

function addTombstone(tombstones: Tombstone[] | undefined, id: string, version: number, timestamp: string): Tombstone[] {
  const existing = (tombstones ?? []).filter((tombstone) => tombstone.id !== id)
  return [...existing, { id, deletedAt: timestamp, updatedAt: timestamp, version }]
}

function applyCompletionToData(
  current: AppData,
  target: Task,
  now: Date,
): { data: AppData; next: Task | null } | null {
  if (target.status === 'done') return null
  const timestamp = now.toISOString()
  const result = completeTaskWithRecurrence(target, now)
  let nextTask = result.next
  let taskTombstones = current.taskTombstones ?? []
  if (nextTask) {
    const priorTombstone = taskTombstones.find((tombstone) => tombstone.id === nextTask?.id)
    if (priorTombstone && (nextTask.version ?? 1) <= priorTombstone.version) {
      nextTask = { ...nextTask, version: priorTombstone.version + 1 }
    }
    taskTombstones = taskTombstones.filter((tombstone) => tombstone.id !== nextTask?.id)
  }
  const completed: Task = {
    ...result.completed,
    completedAt: result.completed.completedAt ?? timestamp,
    spawnedTaskId: nextTask ? nextTask.id : null,
  }
  const tasks = current.tasks
    .filter((task) => !nextTask || task.id !== nextTask.id)
    .map((task) => (task.id === completed.id ? completed : task))
  return {
    data: withoutTaskConflict({
      ...current,
      tasks: nextTask ? [nextTask, ...tasks] : tasks,
      taskTombstones,
    }, target.id),
    next: nextTask,
  }
}

function restoreTaskInData(current: AppData, target: Task, now: Date): AppData {
  const timestamp = now.toISOString()
  const existing = current.tasks.find((task) => task.id === target.id)
  if (!existing) return current
  let tasks = current.tasks
  let taskTombstones = current.taskTombstones ?? []
  const spawnedTaskId = existing.spawnedTaskId
  if (spawnedTaskId) {
    const spawned = tasks.find((task) => task.id === spawnedTaskId)
    if (spawned) {
      tasks = tasks.filter((task) => task.id !== spawnedTaskId)
      const existingTombstone = taskTombstones.find((tombstone) => tombstone.id === spawnedTaskId)
      const version = Math.max(spawned.version ?? 1, existingTombstone?.version ?? 0) + 1
      taskTombstones = addTombstone(taskTombstones, spawnedTaskId, version, timestamp)
    }
  }
  const restored: Task = {
    ...target,
    status: target.status === 'done' ? 'todo' : target.status,
    completedAt: null,
    deletedAt: target.deletedAt ?? existing.deletedAt ?? null,
    spawnedTaskId: null,
    updatedAt: timestamp,
    version: (existing.version ?? 1) + 1,
  }
  return withoutTaskConflict({
    ...current,
    tasks: tasks.map((task) => (task.id === restored.id ? restored : task)),
    taskTombstones,
  }, restored.id)
}

const LATE_REMINDER_LIMIT_MS = 30 * 60 * 1000
const REMINDER_DEDUP_MS = 5 * 60 * 1000

function formatReminderTime(timestamp: string): string {
  return new Intl.DateTimeFormat('zh-CN', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(timestamp))
}

interface ReminderDeliveryPlan {
  taskId: string
  taskTitle: string
  reminderId: string
  message: string
  late: boolean
  wantsBrowser: boolean
  sentAt: string
}

function deliverDueReminders(
  current: AppData,
  now: Date,
): { data: AppData; deliveries: ReminderDeliveryPlan[] } | null {
  const nowMs = now.getTime()
  const timestamp = now.toISOString()
  const deliveries: ReminderDeliveryPlan[] = []
  let changed = false

  const tasks = current.tasks.map((task) => {
    if (task.deletedAt || task.status === 'done') return task
    const reminders = task.reminders ?? []
    const due = reminders
      .filter((reminder) => reminder.status === 'pending' && Date.parse(reminder.remindAt) <= nowMs)
      .sort((left, right) => left.remindAt.localeCompare(right.remindAt))
    if (due.length === 0) return task
    changed = true
    const recentSent = reminders.some((reminder) => (
      reminder.status === 'sent'
      && reminder.sentAt
      && nowMs - Date.parse(reminder.sentAt) < REMINDER_DEDUP_MS
    ))
    if (recentSent) {
      const dueIds = new Set(due.map((reminder) => reminder.id))
      return {
        ...task,
        reminders: reminders.map((reminder) => (
          dueIds.has(reminder.id)
            ? { ...reminder, status: 'cancelled' as const, sentAt: null }
            : reminder
        )),
      }
    }
    const timelyDue = due.filter((reminder) => nowMs - Date.parse(reminder.remindAt) <= LATE_REMINDER_LIMIT_MS)
    const lateOnly = timelyDue.length === 0
    const primary = (lateOnly ? due : timelyDue)[0]
    const wantsBrowser = (lateOnly ? due : timelyDue).some((reminder) => reminder.channel === 'browser')
    const message = lateOnly
      ? `提醒已超过 30 分钟，改为站内汇总提醒：${task.title}（原定 ${formatReminderTime(primary.remindAt)}）`
      : `任务提醒：${task.title}（${formatReminderTime(primary.remindAt)}）`
    const dueIds = new Set(due.map((reminder) => reminder.id))
    const updatedReminders = reminders.map((reminder) => {
      if (!dueIds.has(reminder.id)) return reminder
      const late = nowMs - Date.parse(reminder.remindAt) > LATE_REMINDER_LIMIT_MS
      return {
        ...reminder,
        status: late ? 'missed' as const : 'sent' as const,
        sentAt: late ? null : timestamp,
      }
    })
    deliveries.push({
      taskId: task.id,
      taskTitle: task.title,
      reminderId: primary.id,
      message,
      late: lateOnly,
      wantsBrowser: !lateOnly && wantsBrowser,
      sentAt: timestamp,
    })
    return { ...task, reminders: updatedReminders }
  })

  if (!changed) return null
  return { data: { ...current, tasks }, deliveries }
}

export function useTaskStore() {
  const [initialLoad] = useState(() => loadDataWithStatus())
  const dataRef = useRef<AppData>(initialLoad.data)
  const lastToggleRef = useRef(new Map<string, number>())
  const [data, setData] = useState<AppData>(initialLoad.data)
  const [recoveryNotice, setRecoveryNotice] = useState(initialLoad.recovered)
  const [recoveryRaw, setRecoveryRaw] = useState(initialLoad.recoveryRaw)
  const [storageError, setStorageError] = useState('')
  const [remoteNotice, setRemoteNotice] = useState('')
  const [reminderNotices, setReminderNotices] = useState<ReminderNotice[]>([])

  function commit(next: AppData): boolean {
    try {
      saveData(next)
      dataRef.current = next
      setData(next)
      setStorageError('')
      return true
    } catch {
      setStorageError('保存失败，当前修改尚未写入。请导出备份、释放浏览器存储空间后重试。')
      return false
    }
  }

  function mutate(updater: (current: AppData) => AppData): boolean {
    return commit(updater(dataRef.current))
  }

  function checkReminders(now = new Date()): ReminderNotice[] {
    const current = dataRef.current
    const result = deliverDueReminders(current, now)
    if (!result) return []
    if (!commit(result.data)) return []
    const browserAllowed = current.notificationsEnabled
      && typeof window !== 'undefined'
      && 'Notification' in window
      && window.Notification.permission === 'granted'
    const notices: ReminderNotice[] = []
    for (const delivery of result.deliveries) {
      let browserSent = false
      if (delivery.wantsBrowser && browserAllowed && typeof window !== 'undefined' && 'Notification' in window) {
        try {
          const NotificationConstructor = window.Notification
          if (NotificationConstructor.permission === 'granted') {
            new NotificationConstructor(delivery.taskTitle, {
              body: delivery.message,
              tag: `reminder-${delivery.taskId}`,
            })
            browserSent = true
          }
        } catch {
          browserSent = false
        }
      }
      notices.push({
        id: `notice_${delivery.taskId}_${delivery.reminderId}_${delivery.sentAt}`,
        taskId: delivery.taskId,
        taskTitle: delivery.taskTitle,
        message: delivery.message,
        channel: browserSent ? 'browser' : 'in_app',
        late: delivery.late,
        sentAt: delivery.sentAt,
      })
    }
    if (notices.length > 0) {
      setReminderNotices((previous) => [...previous, ...notices])
    }
    return notices
  }

  const reminderScanRef = useRef(checkReminders)
  reminderScanRef.current = checkReminders

  useEffect(() => {
    const scan = () => { reminderScanRef.current() }
    const interval = window.setInterval(scan, 15_000)
    const onVisibility = () => {
      if (document.visibilityState === 'visible') scan()
    }
    window.addEventListener('focus', scan)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      window.clearInterval(interval)
      window.removeEventListener('focus', scan)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [])

  useEffect(() => {
    reminderScanRef.current()
  }, [data.tasks])

  useEffect(() => {
    document.documentElement.dataset.theme = data.theme
  }, [data.theme])

  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key !== STORAGE_KEY || !event.newValue) return
      const { data: remote, recovered } = parseStoredDataWithStatus(event.newValue)
      if (recovered) {
        setRemoteNotice('另一个标签页写入了无法解析的数据，本页已保留当前内容。')
        return
      }
      const merged = mergeRemoteData(dataRef.current, remote)
      if (!isSameAppData(merged.data, dataRef.current)) {
        dataRef.current = merged.data
        setData(merged.data)
        if (merged.conflict) {
          setRemoteNotice('检测到同一任务的并发修改冲突。请检查冲突条并选择要保留的版本。')
        } else {
          setRemoteNotice('已合并另一个标签页的更新。')
        }
      }
      if (isSameAppData(merged.data, remote)) return
      let storedData: AppData | null = null
      try {
        const storedRaw = localStorage.getItem(STORAGE_KEY)
        if (storedRaw) {
          const stored = parseStoredDataWithStatus(storedRaw)
          if (!stored.recovered) storedData = stored.data
        }
      } catch {
        storedData = null
      }
      if (storedData && isSameAppData(merged.data, storedData)) return
      try {
        saveData(merged.data)
        setStorageError('')
      } catch {
        setStorageError('合并了另一个标签页的更新，但结果未能写回浏览器存储。请导出备份并释放存储空间后重试。')
      }
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [])

  useEffect(() => {
    if (!remoteNotice) return
    const timer = window.setTimeout(() => setRemoteNotice(''), 6000)
    return () => window.clearTimeout(timer)
  }, [remoteNotice])

  function addTask(input: NewTaskInput): Task | null {
    const task = createTaskRecord(input, dataRef.current)
    return mutate((current) => ({ ...current, tasks: [task, ...current.tasks] })) ? task : null
  }

  function updateTask(id: string, patch: Partial<Task>): boolean {
    const current = dataRef.current
    const existing = current.tasks.find((task) => task.id === id)
    if (existing && patch.status !== undefined && patch.status !== existing.status) {
      if (patch.status === 'done') {
        const target: Task = {
          ...existing,
          ...patch,
          status: existing.status,
          version: existing.version,
          updatedAt: existing.updatedAt,
          completedAt: existing.completedAt,
          spawnedTaskId: existing.spawnedTaskId,
        }
        const applied = applyCompletionToData(current, target, new Date())
        return applied ? commit(applied.data) : false
      }
      const target: Task = { ...existing, ...patch }
      return commit(restoreTaskInData(current, target, new Date()))
    }
    const timestamp = new Date().toISOString()
    return mutate((currentData) => withoutTaskConflict({
      ...currentData,
      tasks: currentData.tasks.map((task) => {
        if (task.id !== id) return task
        const nextTask: Task = {
          ...task,
          ...patch,
          version: (task.version ?? 1) + 1,
          updatedAt: timestamp,
        }
        if (patch.deletedAt && !task.deletedAt) {
          nextTask.reminders = cancelReminders(task.reminders)
        }
        return nextTask
      }),
    }, id))
  }

  function updateTaskFromDraft(id: string, draft: TaskDraft, baseVersion?: number): TaskSaveResult {
    const current = dataRef.current
    const currentTask = current.tasks.find((task) => task.id === id)
    if (!currentTask || currentTask.deletedAt) {
      return { status: 'not-found', message: '任务不存在或已被删除。' }
    }
    const currentVersion = currentTask.version ?? 1
    if (baseVersion !== undefined && baseVersion !== currentVersion) {
      return { status: 'conflict', message: '保存冲突：任务已在其他位置更新，当前草稿未保存。请加载最新内容后再试。' }
    }
    const now = new Date()
    const timestamp = now.toISOString()
    const minutes = draft.estimatedMinutes ? Number(draft.estimatedMinutes) : null
    const draftReminders = draft.reminders === undefined ? (currentTask.reminders ?? []) : draft.reminders
    const draftFields = {
      title: draft.title.trim(),
      description: draft.description,
      priority: draft.priority,
      startDate: draft.startDate || null,
      dueDate: draft.dueDate || null,
      estimatedMinutes: minutes,
      projectId: draft.projectId || null,
      tagIds: [...draft.tagIds],
      recurrence: draft.recurrence || null,
      inToday: draft.inToday,
      reminders: draftReminders,
    }
    let next: AppData
    if (currentTask.status !== 'done' && draft.status === 'done') {
      const target: Task = { ...currentTask, ...draftFields, status: currentTask.status }
      const applied = applyCompletionToData(current, target, now)
      if (!applied) return { status: 'not-found', message: '任务状态异常，无法完成。' }
      next = applied.data
    } else if (currentTask.status === 'done' && draft.status !== 'done') {
      const target: Task = { ...currentTask, ...draftFields, status: draft.status }
      next = restoreTaskInData(current, target, now)
    } else {
      const updated: Task = {
        ...currentTask,
        ...draftFields,
        status: draft.status,
        reminders: draft.status === 'done' ? cancelReminders(draftReminders) : draftReminders,
        completedAt: draft.status === 'done' ? (currentTask.completedAt ?? timestamp) : null,
        version: currentVersion + 1,
        updatedAt: timestamp,
      }
      next = withoutTaskConflict({
        ...current,
        tasks: current.tasks.map((task) => (task.id === id ? updated : task)),
      }, id)
    }
    if (!commit(next)) {
      return { status: 'storage-error', message: '更改未能写入浏览器存储，当前输入已保留。' }
    }
    const saved = next.tasks.find((task) => task.id === id) ?? currentTask
    return { status: 'success', task: saved }
  }

  function restoreCompletedTask(id: string): boolean {
    const current = dataRef.current
    const task = current.tasks.find((item) => item.id === id)
    if (!task || task.deletedAt) return false
    if (task.status !== 'done') return false
    const next = restoreTaskInData(current, { ...task, status: 'todo' }, new Date())
    return commit(next)
  }

  function completeTask(id: string): { next: Task | null } | null {
    const current = dataRef.current
    const task = current.tasks.find((item) => item.id === id)
    if (!task || task.deletedAt || task.status === 'done') return null
    const applied = applyCompletionToData(current, task, new Date())
    if (!applied || !commit(applied.data)) return null
    return { next: applied.next }
  }

  function toggleTask(id: string): UndoAction | null {
    const now = Date.now()
    const lastToggle = lastToggleRef.current.get(id) ?? 0
    if (now - lastToggle < 450) return null
    lastToggleRef.current.set(id, now)
    const task = dataRef.current.tasks.find((item) => item.id === id)
    if (!task || task.deletedAt) return null
    if (task.status === 'done') {
      if (!restoreCompletedTask(id)) return null
      return {
        message: `“${task.title}”已恢复为待办`,
        run: () => {
          const current = dataRef.current
          const restored = current.tasks.find((item) => item.id === id)
          if (!restored || restored.status === 'done') return false
          const applied = applyCompletionToData(current, restored, new Date())
          return applied ? commit(applied.data) : false
        },
      }
    }

    const applied = applyCompletionToData(dataRef.current, task, new Date())
    if (!applied || !commit(applied.data)) return null
    const next = applied.next
    return {
      message: next
        ? `已完成，下一次安排在 ${next.dueDate ?? next.startDate}`
        : '任务已完成',
      run: () => {
        const current = dataRef.current
        const completedTask = current.tasks.find((item) => item.id === id)
        if (!completedTask) return false
        const timestamp = new Date()
        const generatedTaskId = next?.id ?? null
        let tasks = current.tasks
        let taskTombstones = current.taskTombstones ?? []
        if (generatedTaskId) {
          const spawned = tasks.find((item) => (
            item.id === generatedTaskId && item.recurrenceSourceId === id
          ))
          if (spawned) {
            tasks = tasks.filter((item) => item.id !== generatedTaskId)
            const existingTombstone = taskTombstones.find((tombstone) => tombstone.id === generatedTaskId)
            const version = Math.max(spawned.version ?? 1, existingTombstone?.version ?? 0) + 1
            taskTombstones = addTombstone(taskTombstones, generatedTaskId, version, timestamp.toISOString())
          }
        }
        const restoredReminders = (completedTask.reminders ?? []).map((reminder) => {
          if (reminder.status !== 'cancelled') return reminder
          const original = task.reminders?.find((item) => item.id === reminder.id)
          return original && original.status === 'pending'
            ? { ...reminder, status: 'pending' as const, sentAt: original.sentAt }
            : reminder
        })
        const restored: Task = {
          ...completedTask,
          status: task.status === 'done' ? 'todo' : task.status,
          completedAt: task.completedAt,
          spawnedTaskId: null,
          reminders: restoredReminders,
          updatedAt: timestamp.toISOString(),
          version: (completedTask.version ?? 1) + 1,
        }
        return commit(withoutTaskConflict({
          ...current,
          tasks: tasks.map((item) => (item.id === id ? restored : item)),
          taskTombstones,
        }, id))
      },
    }
  }

  function deleteTask(id: string): UndoAction | null {
    const task = dataRef.current.tasks.find((item) => item.id === id)
    if (!task || task.deletedAt) return null
    const timestamp = new Date().toISOString()
    const deleted: Task = {
      ...task,
      reminders: cancelReminders(task.reminders),
      deletedAt: timestamp,
      updatedAt: timestamp,
      version: (task.version ?? 1) + 1,
    }
    const written = commit(withoutTaskConflict({
      ...dataRef.current,
      tasks: dataRef.current.tasks.map((item) => (item.id === id ? deleted : item)),
    }, id))
    if (!written) return null
    return {
      message: '任务已移至回收站',
      run: () => {
        const current = dataRef.current
        const currentTask = current.tasks.find((item) => item.id === id)
        if (!currentTask) return false
        const restoredReminders = (currentTask.reminders ?? []).map((reminder) => {
          if (reminder.status !== 'cancelled') return reminder
          const original = task.reminders?.find((item) => item.id === reminder.id)
          return original && original.status === 'pending'
            ? { ...reminder, status: 'pending' as const, sentAt: original.sentAt }
            : reminder
        })
        const restored: Task = {
          ...currentTask,
          deletedAt: null,
          reminders: restoredReminders,
          updatedAt: new Date().toISOString(),
          version: (currentTask.version ?? 1) + 1,
        }
        return commit(withoutTaskConflict({
          ...current,
          tasks: current.tasks.map((item) => (item.id === id ? restored : item)),
        }, id))
      },
    }
  }

  function resolveTaskConflict(taskId: string, choice: 'local' | 'remote'): boolean {
    const current = dataRef.current
    const conflict = (current.taskConflicts ?? []).find((item) => item.taskId === taskId)
    if (!conflict) return false
    const selected = choice === 'local' ? conflict.local : conflict.remote
    const existing = current.tasks.find((task) => task.id === taskId)
    const maxVersion = Math.max(
      existing?.version ?? 1,
      conflict.local.version ?? 1,
      conflict.remote.version ?? 1,
    )
    const timestamp = new Date().toISOString()
    const resolved: Task = {
      ...selected,
      deletedAt: selected.deletedAt ?? null,
      version: maxVersion + 1,
      updatedAt: timestamp,
    }
    const tasks = existing
      ? current.tasks.map((task) => (task.id === taskId ? resolved : task))
      : [...current.tasks, resolved]
    return commit({
      ...current,
      tasks,
      taskConflicts: (current.taskConflicts ?? []).filter((item) => item.taskId !== taskId),
    })
  }

  function restoreTask(id: string): boolean {
    return updateTask(id, { deletedAt: null })
  }

  function clearRecycleBin(): boolean {
    const current = dataRef.current
    const timestamp = new Date().toISOString()
    const removedTasks = current.tasks.filter((task) => Boolean(task.deletedAt))
    if (removedTasks.length === 0) return true
    let taskTombstones = current.taskTombstones ?? []
    for (const task of removedTasks) {
      const existing = taskTombstones.find((tombstone) => tombstone.id === task.id)
      const version = Math.max(task.version ?? 1, existing?.version ?? 0) + 1
      taskTombstones = addTombstone(taskTombstones, task.id, version, timestamp)
    }
    return commit({
      ...current,
      tasks: current.tasks.filter((task) => !task.deletedAt),
      taskTombstones,
    })
  }

  function addSubtask(taskId: string, title: string): boolean {
    const task = dataRef.current.tasks.find((item) => item.id === taskId)
    if (!task || !title.trim() || task.subtasks.length >= 100) return false
    return updateTask(taskId, {
      subtasks: [...task.subtasks, { id: `sub_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`, title: title.trim(), completed: false }],
    })
  }

  function toggleSubtask(taskId: string, subtaskId: string): boolean {
    const task = dataRef.current.tasks.find((item) => item.id === taskId)
    if (!task) return false
    return updateTask(taskId, {
      subtasks: task.subtasks.map((subtask) =>
        subtask.id === subtaskId ? { ...subtask, completed: !subtask.completed } : subtask,
      ),
    })
  }

  function removeSubtask(taskId: string, subtaskId: string): boolean {
    const task = dataRef.current.tasks.find((item) => item.id === taskId)
    if (!task) return false
    return updateTask(taskId, { subtasks: task.subtasks.filter((subtask) => subtask.id !== subtaskId) })
  }

  function addProject(name: string, color: string): Project | null {
    const timestamp = new Date().toISOString()
    const project: Project = {
      id: `project_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name: name.trim(),
      color,
      createdAt: timestamp,
      updatedAt: timestamp,
      version: 1,
    }
    return mutate((current) => ({ ...current, projects: [...current.projects, project] })) ? project : null
  }

  function updateProject(id: string, patch: Partial<Project>): boolean {
    const timestamp = new Date().toISOString()
    return mutate((current) => ({
      ...current,
      projects: current.projects.map((project) => (project.id === id
        ? { ...project, ...patch, version: (project.version ?? 1) + 1, updatedAt: timestamp }
        : project)),
    }))
  }

  function removeProject(id: string): boolean {
    const current = dataRef.current
    const timestamp = new Date().toISOString()
    const project = current.projects.find((item) => item.id === id)
    const existingTombstone = (current.projectTombstones ?? []).find((tombstone) => tombstone.id === id)
    const version = Math.max(project?.version ?? 1, existingTombstone?.version ?? 0) + 1
    if (!project && existingTombstone) return true
    return commit({
      ...current,
      projects: current.projects.filter((item) => item.id !== id),
      projectTombstones: addTombstone(current.projectTombstones, id, version, timestamp),
      tasks: current.tasks.map((task) => (task.projectId === id
        ? { ...task, projectId: null, version: (task.version ?? 1) + 1, updatedAt: timestamp }
        : task)),
      selectedProjectId: current.selectedProjectId === id ? null : current.selectedProjectId,
    })
  }

  function addTag(name: string, color: string): Tag | null {
    const normalized = name.trim()
    if (!normalized) return null
    const existing = dataRef.current.tags.find((tag) => tag.name.toLocaleLowerCase() === normalized.toLocaleLowerCase())
    if (existing) return existing
    const timestamp = new Date().toISOString()
    const tag: Tag = {
      id: `tag_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name: normalized,
      color,
      createdAt: timestamp,
      updatedAt: timestamp,
      version: 1,
    }
    return mutate((current) => ({ ...current, tags: [...current.tags, tag] })) ? tag : null
  }

  function updateTag(id: string, patch: Partial<Tag>): boolean {
    const timestamp = new Date().toISOString()
    return mutate((current) => ({
      ...current,
      tags: current.tags.map((tag) => (tag.id === id
        ? { ...tag, ...patch, version: (tag.version ?? 1) + 1, updatedAt: timestamp }
        : tag)),
    }))
  }

  function removeTag(id: string): boolean {
    const current = dataRef.current
    const timestamp = new Date().toISOString()
    const tag = current.tags.find((item) => item.id === id)
    const existingTombstone = (current.tagTombstones ?? []).find((tombstone) => tombstone.id === id)
    const version = Math.max(tag?.version ?? 1, existingTombstone?.version ?? 0) + 1
    if (!tag && existingTombstone) return true
    return commit({
      ...current,
      tags: current.tags.filter((item) => item.id !== id),
      tagTombstones: addTombstone(current.tagTombstones, id, version, timestamp),
      tasks: current.tasks.map((task) => (task.tagIds.includes(id)
        ? {
          ...task,
          tagIds: task.tagIds.filter((tagId) => tagId !== id),
          version: (task.version ?? 1) + 1,
          updatedAt: timestamp,
        }
        : task)),
    })
  }

  function setTheme(theme: Theme): boolean {
    return mutate((current) => ({ ...current, theme }))
  }

  function setNotifications(enabled: boolean): boolean {
    return mutate((current) => ({ ...current, notificationsEnabled: enabled }))
  }

  function setSelectedProject(id: string | null): boolean {
    return mutate((current) => ({ ...current, selectedProjectId: id }))
  }

  function dismissOnboarding(): boolean {
    return mutate((current) => ({ ...current, onboardingDismissed: true }))
  }

  function removeSamples(): boolean {
    return mutate((current) => ({
      ...current,
      tasks: current.tasks.filter((task) => !task.isSample),
      onboardingDismissed: true,
    }))
  }

  function importData(input: unknown): ImportResult {
    const validation = typeof input === 'string' ? parseImportData(input) : validateImportedData(input)
    if (!validation.ok) {
      return { status: 'invalid', message: validation.error }
    }
    if (!commit(validation.data)) {
      return { status: 'storage-error', message: '导入数据未能写入浏览器存储，当前数据保持不变。' }
    }
    return { status: 'success', taskCount: validation.data.tasks.length }
  }

  function dismissRecovery(): void {
    try {
      localStorage.removeItem(RECOVERY_KEY)
    } catch {
      // Ignore cleanup failure; the in-memory recovery copy is still cleared below.
    }
    setRecoveryRaw(null)
    setRecoveryNotice(false)
  }

  function setPriority(id: string, priority: Priority): boolean {
    return updateTask(id, { priority })
  }

  function dismissReminderNotice(id: string): void {
    setReminderNotices((previous) => previous.filter((notice) => notice.id !== id))
  }

  return {
    data,
    recoveryNotice,
    recoveryRaw,
    storageError,
    remoteNotice,
    reminderNotices,
    dismissReminderNotice,
    dismissRecovery,
    addTask,
    updateTask,
    updateTaskFromDraft,
    toggleTask,
    completeTask,
    restoreCompletedTask,
    deleteTask,
    restoreTask,
    resolveTaskConflict,
    checkReminders,
    clearRecycleBin,
    addSubtask,
    toggleSubtask,
    removeSubtask,
    addProject,
    updateProject,
    removeProject,
    addTag,
    updateTag,
    removeTag,
    setTheme,
    setNotifications,
    setSelectedProject,
    dismissOnboarding,
    removeSamples,
    importData,
    setPriority,
  }
}
