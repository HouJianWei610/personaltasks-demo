import type {
  AppData,
  NewTaskInput,
  Priority,
  Project,
  Recurrence,
  Tag,
  Task,
  TaskStatus,
} from '../types'
import { addDays, addMonthsClamped, nextWeekday, recentDateKeys, toDateKey } from './date'

export const PRIORITY_LABELS: Record<Priority, string> = {
  none: '无优先级',
  low: '低',
  medium: '中',
  high: '高',
}

export const PRIORITY_RANK: Record<Priority, number> = {
  high: 3,
  medium: 2,
  low: 1,
  none: 0,
}

export const STATUS_LABELS: Record<TaskStatus, string> = {
  todo: '未开始',
  doing: '进行中',
  done: '已完成',
}

export const RECURRENCE_LABELS: Record<Recurrence, string> = {
  daily: '每天',
  weekdays: '工作日',
  weekly: '每周',
  monthly: '每月',
}

export function createId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`
}

export function isTaskOverdue(task: Task, today: string): boolean {
  return task.status !== 'done' && Boolean(task.dueDate && task.dueDate < today)
}

export function isTaskDueToday(task: Task, today: string): boolean {
  return task.status !== 'done' && (task.dueDate === today || task.startDate === today)
}

export function belongsToToday(task: Task, today: string): boolean {
  if (task.status === 'done' || task.deletedAt) return false
  return task.inToday || Boolean(task.dueDate && task.dueDate <= today) || Boolean(task.startDate && task.startDate <= today)
}

export function isUpcoming(task: Task, today: string): boolean {
  if (task.status === 'done' || task.deletedAt) return false
  return Boolean((task.dueDate && task.dueDate > today) || (task.startDate && task.startDate > today))
}

export function isInbox(task: Task, today: string): boolean {
  void today
  return task.status !== 'done' && !task.deletedAt && !task.startDate && !task.dueDate && !task.inToday
}

export function getTaskDate(task: Task): string | null {
  return task.dueDate ?? task.startDate
}

export function getVisibleDate(task: Task, today: string): string | null {
  if (task.inToday) return today
  return getTaskDate(task)
}

export function sortTasks(tasks: Task[], today: string): Task[] {
  return [...tasks].sort((left, right) => {
    const overdueDifference = Number(isTaskOverdue(right, today)) - Number(isTaskOverdue(left, today))
    if (overdueDifference) return overdueDifference
    const priorityDifference = PRIORITY_RANK[right.priority] - PRIORITY_RANK[left.priority]
    if (priorityDifference) return priorityDifference
    const leftDate = getTaskDate(left) ?? '9999-12-31'
    const rightDate = getTaskDate(right) ?? '9999-12-31'
    if (leftDate !== rightDate) return leftDate.localeCompare(rightDate)
    return right.createdAt.localeCompare(left.createdAt)
  })
}

export function matchesSearch(task: Task, query: string): boolean {
  const normalized = query.trim().toLocaleLowerCase()
  if (!normalized) return true
  const content = [task.title, task.description, ...task.subtasks.map((subtask) => subtask.title)]
  return content.some((value) => value.toLocaleLowerCase().includes(normalized))
}

export function filterTasks(
  tasks: Task[],
  filters: { query?: string; projectId?: string | null; tagId?: string | null; priority?: Priority | null },
): Task[] {
  return tasks.filter((task) => {
    if (filters.query && !matchesSearch(task, filters.query)) return false
    if (filters.projectId === '__inbox__' && task.projectId !== null) return false
    if (filters.projectId && filters.projectId !== '__inbox__' && task.projectId !== filters.projectId) return false
    if (filters.tagId && !task.tagIds.includes(filters.tagId)) return false
    if (filters.priority && task.priority !== filters.priority) return false
    return true
  })
}

export function tasksForView(tasks: Task[], view: 'today' | 'upcoming' | 'inbox', today: string): Task[] {
  const predicate = view === 'today' ? belongsToToday : view === 'upcoming' ? isUpcoming : isInbox
  return sortTasks(tasks.filter((task) => predicate(task, today)), today)
}

export function groupTasksByDate(tasks: Task[], today: string): Array<[string, Task[]]> {
  const groups = new Map<string, Task[]>()
  tasks.forEach((task) => {
    const key = getVisibleDate(task, today) ?? '未安排'
    groups.set(key, [...(groups.get(key) ?? []), task])
  })
  return [...groups.entries()].sort(([left], [right]) => left.localeCompare(right))
}

export function nextRecurrenceDate(baseDate: string, recurrence: Recurrence): string {
  if (recurrence === 'daily') return addDays(baseDate, 1)
  if (recurrence === 'weekdays') return nextWeekday(baseDate)
  if (recurrence === 'weekly') return addDays(baseDate, 7)
  return addMonthsClamped(baseDate, 1)
}

export function cancelReminders(reminders?: Task['reminders']): NonNullable<Task['reminders']> {
  return (reminders ?? []).map((reminder) => (
    reminder.status === 'pending' ? { ...reminder, status: 'cancelled' as const } : reminder
  ))
}

export function nextRecurringDateForTask(task: Task, now = new Date()): string {
  const today = toDateKey(now)
  let candidate = nextRecurrenceDate(getTaskDate(task) ?? today, task.recurrence as Recurrence)
  let guard = 0
  while (candidate < today && guard < 10_000) {
    candidate = nextRecurrenceDate(candidate, task.recurrence as Recurrence)
    guard += 1
  }
  return candidate
}

export function completeTaskWithRecurrence(task: Task, now = new Date()): { completed: Task; next: Task | null } {
  if (task.status === 'done') return { completed: task, next: null }
  const timestamp = now.toISOString()
  const completedReminders = cancelReminders(task.reminders)
  if (!task.recurrence) {
    const completed: Task = {
      ...task,
      status: 'done',
      reminders: completedReminders,
      completedAt: timestamp,
      updatedAt: timestamp,
      version: (task.version ?? 1) + 1,
      spawnedTaskId: null,
    }
    return { completed, next: null }
  }

  const nextDate = nextRecurringDateForTask(task, now)
  const nextId = `recurring_${task.id}_${nextDate}_${task.recurrence}`
  const hasExplicitDate = Boolean(task.startDate || task.dueDate)
  const next: Task = {
    ...task,
    id: nextId,
    title: task.title,
    status: 'todo',
    startDate: task.startDate || !hasExplicitDate ? nextDate : null,
    dueDate: task.dueDate || !hasExplicitDate ? nextDate : null,
    inToday: false,
    subtasks: task.subtasks.map((subtask, index) => ({ ...subtask, id: `${nextId}_sub_${index}`, completed: false })),
    reminders: [],
    completedAt: null,
    deletedAt: null,
    createdAt: timestamp,
    updatedAt: timestamp,
    isSample: false,
    version: 1,
    recurrenceSourceId: task.id,
    spawnedTaskId: null,
  }
  const completed: Task = {
    ...task,
    status: 'done',
    reminders: completedReminders,
    completedAt: timestamp,
    updatedAt: timestamp,
    version: (task.version ?? 1) + 1,
    spawnedTaskId: next.id,
  }
  return { completed, next }
}

export function trendForLastDays(tasks: Task[], today: string, days = 7) {
  return recentDateKeys(today, days).map((date) => ({
    date,
    count: tasks.filter((task) => task.status === 'done' && task.completedAt && toDateKey(new Date(task.completedAt)) === date).length,
  }))
}

export function createTask(input: NewTaskInput, existing: AppData): Task {
  void existing
  const now = new Date().toISOString()
  const date = input.date || null
  const duplicateTagIds = [...new Set(input.tagIds ?? [])]
  return {
    id: createId('task'),
    title: input.title.trim(),
    description: '',
    status: 'todo',
    priority: input.priority ?? 'none',
    startDate: date,
    dueDate: date,
    estimatedMinutes: null,
    projectId: input.projectId || null,
    tagIds: duplicateTagIds,
    recurrence: null,
    inToday: date === toDateKey(new Date()),
    subtasks: [],
    reminders: [],
    completedAt: null,
    deletedAt: null,
    createdAt: now,
    updatedAt: now,
    version: 1,
    spawnedTaskId: null,
    recurrenceSourceId: null,
  }
}

export function countProjectTasks(tasks: Task[], project: Project): { open: number; done: number } {
  const projectTasks = tasks.filter((task) => !task.deletedAt && task.projectId === project.id)
  return {
    open: projectTasks.filter((task) => task.status !== 'done').length,
    done: projectTasks.filter((task) => task.status === 'done').length,
  }
}

export function getTagNames(tagIds: string[], tags: Tag[]): Tag[] {
  return tagIds.map((id) => tags.find((tag) => tag.id === id)).filter((tag): tag is Tag => Boolean(tag))
}
