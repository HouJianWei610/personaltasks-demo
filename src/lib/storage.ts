import type {
  AppData,
  Priority,
  Project,
  Recurrence,
  Tag,
  Task,
  TaskConflict,
  TaskReminder,
  TaskStatus,
  Theme,
  Tombstone,
} from '../types'
import { addDays, toDateKey } from './date'

export const STORAGE_KEY = 'personal-tasks:data:latest'
export const RECOVERY_KEY = 'personal-tasks:recovery:raw'

export function createSampleData(today = new Date()): AppData {
  const now = new Date(today)
  const timestamp = now.toISOString()
  const todayKey = toDateKey(today)
  const yesterdayKey = addDays(today, -1)
  const tomorrowKey = addDays(today, 1)
  const nextWeekKey = addDays(today, 5)
  const projectId = 'project_focus'
  const personalProjectId = 'project_personal'
  const tagPhone = 'tag_phone'
  const tagDeep = 'tag_deep'
  const completedAt = new Date(now.getTime() - 86_400_000).toISOString()

  return {
    schemaVersion: 1,
    projects: [
      { id: projectId, name: '产品发布', color: '#d86b3c', createdAt: timestamp },
      { id: personalProjectId, name: '个人复盘', color: '#4d7967', createdAt: timestamp },
    ],
    tags: [
      { id: tagPhone, name: '电话', color: '#ca7045', createdAt: timestamp },
      { id: tagDeep, name: '深度工作', color: '#55746c', createdAt: timestamp },
    ],
    tasks: [
      {
        id: 'task_welcome_today',
        title: '整理本周优先级，标记最重要的三件事',
        description: '快速浏览任务，只保留今天真正重要的行动。',
        status: 'todo',
        priority: 'high',
        startDate: todayKey,
        dueDate: todayKey,
        estimatedMinutes: 25,
        projectId: projectId,
        tagIds: [tagDeep],
        recurrence: null,
        inToday: true,
        subtasks: [
          { id: 'sub_welcome_1', title: '浏览收件箱', completed: true },
          { id: 'sub_welcome_2', title: '确定前三项', completed: false },
        ],
        completedAt: null,
        deletedAt: null,
        createdAt: timestamp,
        updatedAt: timestamp,
        isSample: true,
      },
      {
        id: 'task_welcome_overdue',
        title: '回复设计评审中的两个问题',
        description: '确认空状态文案与移动端导航方案。',
        status: 'doing',
        priority: 'medium',
        startDate: yesterdayKey,
        dueDate: yesterdayKey,
        estimatedMinutes: 15,
        projectId: projectId,
        tagIds: [],
        recurrence: null,
        inToday: false,
        subtasks: [],
        completedAt: null,
        deletedAt: null,
        createdAt: timestamp,
        updatedAt: timestamp,
        isSample: true,
      },
      {
        id: 'task_welcome_inbox',
        title: '预约下一次牙医检查',
        description: '',
        status: 'todo',
        priority: 'low',
        startDate: null,
        dueDate: null,
        estimatedMinutes: null,
        projectId: null,
        tagIds: [tagPhone],
        recurrence: null,
        inToday: false,
        subtasks: [],
        completedAt: null,
        deletedAt: null,
        createdAt: timestamp,
        updatedAt: timestamp,
        isSample: true,
      },
      {
        id: 'task_welcome_upcoming',
        title: '完成季度复盘提纲',
        description: '整理成果、阻碍和下一季度的三个重点。',
        status: 'todo',
        priority: 'medium',
        startDate: tomorrowKey,
        dueDate: nextWeekKey,
        estimatedMinutes: 45,
        projectId: personalProjectId,
        tagIds: [tagDeep],
        recurrence: 'weekly',
        inToday: false,
        subtasks: [],
        completedAt: null,
        deletedAt: null,
        createdAt: timestamp,
        updatedAt: timestamp,
        isSample: true,
      },
      {
        id: 'task_welcome_done',
        title: '清理工作台',
        description: '',
        status: 'done',
        priority: 'low',
        startDate: yesterdayKey,
        dueDate: yesterdayKey,
        estimatedMinutes: 10,
        projectId: personalProjectId,
        tagIds: [],
        recurrence: null,
        inToday: false,
        subtasks: [],
        completedAt,
        deletedAt: null,
        createdAt: timestamp,
        updatedAt: completedAt,
        isSample: true,
      },
    ],
    theme: 'light',
    notificationsEnabled: false,
    onboardingDismissed: false,
    selectedProjectId: null,
    taskTombstones: [],
    projectTombstones: [],
    tagTombstones: [],
    taskConflicts: [],
  }
}

const TASK_STATUSES: readonly TaskStatus[] = ['todo', 'doing', 'done']
const PRIORITIES: readonly Priority[] = ['none', 'low', 'medium', 'high']
const RECURRENCES: readonly Recurrence[] = ['daily', 'weekdays', 'weekly', 'monthly']
const THEMES: readonly Theme[] = ['light', 'dark']
const REMINDER_CHANNELS = ['in_app', 'browser'] as const
const REMINDER_STATUSES = ['pending', 'sent', 'cancelled', 'missed'] as const
const DATE_KEY_PATTERN = /^\d{4}-\d{2}-\d{2}$/

export type ValidationResult =
  | { ok: true; data: AppData }
  | { ok: false; error: string }

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

function isDateKey(value: unknown): value is string | null {
  if (value === null) return true
  if (typeof value !== 'string' || !DATE_KEY_PATTERN.test(value)) return false
  const [year, month, day] = value.split('-').map(Number)
  const date = new Date(year, month - 1, day)
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day
}

function isTimestamp(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && !Number.isNaN(Date.parse(value))
}

function isOptionalVersion(value: unknown): boolean {
  return value === undefined || (typeof value === 'number' && Number.isInteger(value) && value >= 1)
}

function isOptionalTimestamp(value: unknown): boolean {
  return value === undefined || isTimestamp(value)
}

function validateSubtasks(value: unknown, taskId: string): string | null {
  if (!Array.isArray(value)) return `任务 ${taskId} 的子任务格式非法`
  const ids = new Set<string>()
  for (const subtask of value) {
    if (!isRecord(subtask)) return `任务 ${taskId} 包含非法子任务`
    if (!isNonEmptyString(subtask.id) || typeof subtask.title !== 'string' || typeof subtask.completed !== 'boolean') {
      return `任务 ${taskId} 包含不完整的子任务`
    }
    if (ids.has(subtask.id)) return `任务 ${taskId} 包含重复的子任务 ID`
    ids.add(subtask.id)
  }
  return null
}

function validateReminders(value: unknown, taskId: string): string | null {
  if (value === undefined) return null
  if (!Array.isArray(value)) return `任务 ${taskId} 的提醒格式非法`
  if (value.length > 3) return `任务 ${taskId} 的提醒数量超过 3 个`
  const ids = new Set<string>()
  for (const reminder of value) {
    if (!isRecord(reminder)) return `任务 ${taskId} 包含非法提醒`
    if (!isNonEmptyString(reminder.id)) return `任务 ${taskId} 的提醒 ID 非法`
    if (!isTimestamp(reminder.remindAt)) return `任务 ${taskId} 的提醒时间非法`
    if (!REMINDER_CHANNELS.includes(reminder.channel as (typeof REMINDER_CHANNELS)[number])) {
      return `任务 ${taskId} 的提醒渠道非法`
    }
    if (!REMINDER_STATUSES.includes(reminder.status as (typeof REMINDER_STATUSES)[number])) {
      return `任务 ${taskId} 的提醒状态非法`
    }
    if (reminder.sentAt !== null && !isTimestamp(reminder.sentAt)) return `任务 ${taskId} 的提醒发送时间非法`
    if (ids.has(reminder.id)) return `任务 ${taskId} 包含重复的提醒 ID`
    ids.add(reminder.id)
  }
  return null
}

function normalizeReminders(value: Task['reminders']): TaskReminder[] {
  return (value ?? []).map((reminder) => ({
    id: reminder.id,
    remindAt: reminder.remindAt,
    channel: reminder.channel,
    status: reminder.status,
    sentAt: reminder.sentAt,
  }))
}

function validateTask(value: unknown): string | null {
  if (!isRecord(value)) return '任务数据不是对象'
  const requiredFields = [
    'id', 'title', 'description', 'status', 'priority', 'startDate', 'dueDate',
    'estimatedMinutes', 'projectId', 'tagIds', 'recurrence', 'inToday', 'subtasks',
    'completedAt', 'deletedAt', 'createdAt', 'updatedAt',
  ]
  for (const field of requiredFields) {
    if (!(field in value)) return `任务缺少字段 ${field}`
  }
  if (!isNonEmptyString(value.id)) return '任务 ID 非法'
  if (typeof value.title !== 'string') return `任务 ${value.id} 的标题非法`
  if (typeof value.description !== 'string') return `任务 ${value.id} 的描述非法`
  if (!TASK_STATUSES.includes(value.status as TaskStatus)) return `任务 ${value.id} 的状态非法`
  if (!PRIORITIES.includes(value.priority as Priority)) return `任务 ${value.id} 的优先级非法`
  if (!isDateKey(value.startDate)) return `任务 ${value.id} 的开始日期非法`
  if (!isDateKey(value.dueDate)) return `任务 ${value.id} 的截止日期非法`
  if (
    value.estimatedMinutes !== null &&
    (typeof value.estimatedMinutes !== 'number' || !Number.isFinite(value.estimatedMinutes) || value.estimatedMinutes < 0)
  ) {
    return `任务 ${value.id} 的预计耗时非法`
  }
  if (value.projectId !== null && !isNonEmptyString(value.projectId)) return `任务 ${value.id} 的项目引用非法`
  if (!Array.isArray(value.tagIds) || value.tagIds.some((tagId) => !isNonEmptyString(tagId))) {
    return `任务 ${value.id} 的标签引用非法`
  }
  if (value.tagIds.length > 20) return `任务 ${value.id} 的标签数量超过 20 个`
  if (new Set(value.tagIds).size !== value.tagIds.length) return `任务 ${value.id} 包含重复标签引用`
  if (value.recurrence !== null && !RECURRENCES.includes(value.recurrence as Recurrence)) {
    return `任务 ${value.id} 的重复规则非法`
  }
  if (typeof value.inToday !== 'boolean') return `任务 ${value.id} 的今日标记非法`
  const subtaskError = validateSubtasks(value.subtasks, value.id)
  if (subtaskError) return subtaskError
  const reminderError = validateReminders(value.reminders, value.id)
  if (reminderError) return reminderError
  if (value.completedAt !== null && !isTimestamp(value.completedAt)) return `任务 ${value.id} 的完成时间非法`
  if (value.deletedAt !== null && !isTimestamp(value.deletedAt)) return `任务 ${value.id} 的删除时间非法`
  if (!isTimestamp(value.createdAt) || !isTimestamp(value.updatedAt)) return `任务 ${value.id} 的时间戳非法`
  if (!isOptionalVersion(value.version)) return `任务 ${value.id} 的版本号非法`
  if (value.spawnedTaskId !== undefined && value.spawnedTaskId !== null && !isNonEmptyString(value.spawnedTaskId)) {
    return `任务 ${value.id} 的下一实例引用非法`
  }
  if (value.recurrenceSourceId !== undefined && value.recurrenceSourceId !== null && !isNonEmptyString(value.recurrenceSourceId)) {
    return `任务 ${value.id} 的重复来源引用非法`
  }
  if (value.isSample !== undefined && typeof value.isSample !== 'boolean') return `任务 ${value.id} 的示例标记非法`
  return null
}

function normalizeTask(task: Task): Task {
  return {
    id: task.id,
    title: task.title,
    description: task.description,
    status: task.status,
    priority: task.priority,
    startDate: task.startDate,
    dueDate: task.dueDate,
    estimatedMinutes: task.estimatedMinutes,
    projectId: task.projectId,
    tagIds: [...task.tagIds],
    recurrence: task.recurrence,
    inToday: task.inToday,
    subtasks: task.subtasks.map((subtask) => ({ id: subtask.id, title: subtask.title, completed: subtask.completed })),
    reminders: normalizeReminders(task.reminders),
    completedAt: task.completedAt,
    deletedAt: task.deletedAt,
    createdAt: task.createdAt,
    updatedAt: task.updatedAt,
    version: task.version ?? 1,
    spawnedTaskId: task.spawnedTaskId ?? null,
    recurrenceSourceId: task.recurrenceSourceId ?? null,
    ...(task.isSample === undefined ? {} : { isSample: task.isSample }),
  }
}

function validateProject(value: unknown): string | null {
  if (!isRecord(value)) return '项目数据不是对象'
  for (const field of ['id', 'name', 'color', 'createdAt']) {
    if (!(field in value)) return `项目缺少字段 ${field}`
  }
  if (!isNonEmptyString(value.id)) return '项目 ID 非法'
  if (typeof value.name !== 'string' || typeof value.color !== 'string') return `项目 ${value.id} 的字段非法`
  if (!isTimestamp(value.createdAt)) return `项目 ${value.id} 的创建时间非法`
  if (!isOptionalVersion(value.version)) return `项目 ${value.id} 的版本号非法`
  if (!isOptionalTimestamp(value.updatedAt)) return `项目 ${value.id} 的更新时间非法`
  return null
}

function validateTag(value: unknown): string | null {
  if (!isRecord(value)) return '标签数据不是对象'
  for (const field of ['id', 'name', 'color', 'createdAt']) {
    if (!(field in value)) return `标签缺少字段 ${field}`
  }
  if (!isNonEmptyString(value.id)) return '标签 ID 非法'
  if (typeof value.name !== 'string' || typeof value.color !== 'string') return `标签 ${value.id} 的字段非法`
  if (!isTimestamp(value.createdAt)) return `标签 ${value.id} 的创建时间非法`
  if (!isOptionalVersion(value.version)) return `标签 ${value.id} 的版本号非法`
  if (!isOptionalTimestamp(value.updatedAt)) return `标签 ${value.id} 的更新时间非法`
  return null
}

function validateTombstones(value: unknown, label: string): { tombstones: Tombstone[] } | { error: string } {
  if (value === undefined) return { tombstones: [] }
  if (!Array.isArray(value)) return { error: `${label}删除记录格式非法` }
  const ids = new Set<string>()
  const tombstones: Tombstone[] = []
  for (const item of value) {
    if (!isRecord(item)) return { error: `${label}删除记录格式非法` }
    if (!isNonEmptyString(item.id)) return { error: `${label}删除记录 ID 非法` }
    if (!isTimestamp(item.deletedAt) || !isTimestamp(item.updatedAt)) return { error: `${label}删除记录时间非法` }
    if (typeof item.version !== 'number' || !Number.isInteger(item.version) || item.version < 1) {
      return { error: `${label}删除记录版本非法` }
    }
    if (ids.has(item.id)) return { error: `${label}包含重复的删除记录 ID` }
    ids.add(item.id)
    tombstones.push({ id: item.id, deletedAt: item.deletedAt, updatedAt: item.updatedAt, version: item.version })
  }
  return { tombstones }
}

function validateTaskConflicts(value: unknown): { conflicts: TaskConflict[] } | { error: string } {
  if (value === undefined) return { conflicts: [] }
  if (!Array.isArray(value)) return { error: '任务冲突记录格式非法' }
  const seen = new Set<string>()
  const conflicts: TaskConflict[] = []
  for (const item of value) {
    if (!isRecord(item)) return { error: '任务冲突记录格式非法' }
    if (!isNonEmptyString(item.taskId)) return { error: '任务冲突记录的任务 ID 非法' }
    if (!isTimestamp(item.detectedAt)) return { error: '任务冲突记录的检测时间非法' }
    if (seen.has(item.taskId)) return { error: '包含重复的任务冲突记录' }
    const localError = validateTask(item.local)
    if (localError) return { error: localError }
    const remoteError = validateTask(item.remote)
    if (remoteError) return { error: remoteError }
    seen.add(item.taskId)
    conflicts.push({
      taskId: item.taskId,
      local: normalizeTask(item.local as unknown as Task),
      remote: normalizeTask(item.remote as unknown as Task),
      detectedAt: item.detectedAt,
    })
  }
  return { conflicts }
}

function validateAppData(value: unknown, allowLegacySchemaVersion: boolean): ValidationResult {
  if (!isRecord(value)) return { ok: false, error: '数据根节点不是对象' }
  const rawSchemaVersion = value.schemaVersion ?? value.version
  if (rawSchemaVersion === undefined) {
    if (!allowLegacySchemaVersion) return { ok: false, error: '缺少数据版本号' }
  } else if (rawSchemaVersion !== 1) {
    return { ok: false, error: '不支持的数据版本' }
  }
  if (!Array.isArray(value.tasks) || !Array.isArray(value.projects) || !Array.isArray(value.tags)) {
    return { ok: false, error: '数据缺少任务、项目或标签集合' }
  }
  if (typeof value.theme !== 'string' || !THEMES.includes(value.theme as Theme)) {
    return { ok: false, error: '主题字段非法' }
  }
  if (typeof value.notificationsEnabled !== 'boolean') return { ok: false, error: '通知设置字段非法' }
  if (typeof value.onboardingDismissed !== 'boolean') return { ok: false, error: '引导状态字段非法' }
  if (value.selectedProjectId !== null && !isNonEmptyString(value.selectedProjectId)) {
    return { ok: false, error: '选中项目字段非法' }
  }

  const seenIds = new Set<string>()
  const tasks: Task[] = []
  for (const rawTask of value.tasks) {
    const error = validateTask(rawTask)
    if (error) return { ok: false, error }
    const task = rawTask as unknown as Task
    if (seenIds.has(task.id)) return { ok: false, error: `存在重复的 ID：${task.id}` }
    seenIds.add(task.id)
    tasks.push(normalizeTask(task))
  }

  const projects: Project[] = []
  for (const rawProject of value.projects) {
    const error = validateProject(rawProject)
    if (error) return { ok: false, error }
    const project = rawProject as unknown as Project
    if (seenIds.has(project.id)) return { ok: false, error: `存在重复的 ID：${project.id}` }
    seenIds.add(project.id)
    projects.push({
      id: project.id,
      name: project.name,
      color: project.color,
      createdAt: project.createdAt,
      ...(project.version === undefined ? {} : { version: project.version }),
      ...(project.updatedAt === undefined ? {} : { updatedAt: project.updatedAt }),
    })
  }

  const tags: Tag[] = []
  for (const rawTag of value.tags) {
    const error = validateTag(rawTag)
    if (error) return { ok: false, error }
    const tag = rawTag as unknown as Tag
    if (seenIds.has(tag.id)) return { ok: false, error: `存在重复的 ID：${tag.id}` }
    seenIds.add(tag.id)
    tags.push({
      id: tag.id,
      name: tag.name,
      color: tag.color,
      createdAt: tag.createdAt,
      ...(tag.version === undefined ? {} : { version: tag.version }),
      ...(tag.updatedAt === undefined ? {} : { updatedAt: tag.updatedAt }),
    })
  }

  const taskTombstonesResult = validateTombstones(value.taskTombstones, '任务')
  if ('error' in taskTombstonesResult) return { ok: false, error: taskTombstonesResult.error }
  const projectTombstonesResult = validateTombstones(value.projectTombstones, '项目')
  if ('error' in projectTombstonesResult) return { ok: false, error: projectTombstonesResult.error }
  const tagTombstonesResult = validateTombstones(value.tagTombstones, '标签')
  if ('error' in tagTombstonesResult) return { ok: false, error: tagTombstonesResult.error }
  const taskConflictsResult = validateTaskConflicts(value.taskConflicts)
  if ('error' in taskConflictsResult) return { ok: false, error: taskConflictsResult.error }

  const projectIds = new Set(projects.map((project) => project.id))
  const tagIds = new Set(tags.map((tag) => tag.id))
  for (const task of tasks) {
    if (task.projectId !== null && !projectIds.has(task.projectId)) {
      return { ok: false, error: `任务 ${task.id} 引用了不存在的项目` }
    }
    if (task.tagIds.some((tagId) => !tagIds.has(tagId))) {
      return { ok: false, error: `任务 ${task.id} 引用了不存在的标签` }
    }
  }
  if (value.selectedProjectId !== null && !projectIds.has(value.selectedProjectId as string)) {
    return { ok: false, error: '选中项目引用了不存在的项目' }
  }

  const data: AppData = {
    schemaVersion: 1,
    tasks,
    projects,
    tags,
    theme: value.theme as Theme,
    notificationsEnabled: value.notificationsEnabled,
    onboardingDismissed: value.onboardingDismissed,
    selectedProjectId: value.selectedProjectId as string | null,
    taskTombstones: taskTombstonesResult.tombstones,
    projectTombstones: projectTombstonesResult.tombstones,
    tagTombstones: tagTombstonesResult.tombstones,
    taskConflicts: taskConflictsResult.conflicts,
  }
  return { ok: true, data }
}

export function validateImportedData(value: unknown): ValidationResult {
  return validateAppData(value, false)
}

export function parseImportData(raw: string): ValidationResult {
  if (typeof raw !== 'string' || raw.trim().length === 0) {
    return { ok: false, error: '导入文件为空' }
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return { ok: false, error: '文件不是有效的 JSON' }
  }
  return validateImportedData(parsed)
}

export interface StoredDataResult {
  data: AppData
  recovered: boolean
  recoveryRaw: string | null
}

export function parseStoredDataWithStatus(raw: string | null, fallback: AppData = createSampleData()): StoredDataResult {
  if (!raw) return { data: fallback, recovered: false, recoveryRaw: null }
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return { data: fallback, recovered: true, recoveryRaw: raw }
  }
  const result = validateAppData(parsed, true)
  if (!result.ok) return { data: fallback, recovered: true, recoveryRaw: raw }
  return { data: result.data, recovered: false, recoveryRaw: null }
}

export function parseStoredData(raw: string | null, fallback: AppData = createSampleData()): AppData {
  return parseStoredDataWithStatus(raw, fallback).data
}

export function loadDataWithStatus(): StoredDataResult {
  const raw = localStorage.getItem(STORAGE_KEY)
  const result = parseStoredDataWithStatus(raw)
  if (result.recovered && raw) {
    try {
      localStorage.setItem(RECOVERY_KEY, raw)
    } catch {
      // Keep the original payload in memory via recoveryRaw so it can still be exported.
    }
  }
  return result
}

export function loadData(): AppData {
  return loadDataWithStatus().data
}

export function saveData(data: AppData): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(data))
}
