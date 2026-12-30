export type Priority = 'none' | 'low' | 'medium' | 'high'
export type TaskStatus = 'todo' | 'doing' | 'done'
export type Recurrence = 'daily' | 'weekdays' | 'weekly' | 'monthly'
export type Theme = 'light' | 'dark'
export type ViewName =
  | 'today'
  | 'upcoming'
  | 'inbox'
  | 'completed'
  | 'projects'
  | 'stats'
  | 'settings'

export interface Subtask {
  id: string
  title: string
  completed: boolean
}

export type ReminderChannel = 'in_app' | 'browser'
export type ReminderStatus = 'pending' | 'sent' | 'cancelled' | 'missed'

export interface TaskReminder {
  id: string
  remindAt: string
  channel: ReminderChannel
  status: ReminderStatus
  sentAt: string | null
}

export interface ReminderNotice {
  id: string
  taskId: string
  taskTitle: string
  message: string
  channel: ReminderChannel
  late: boolean
  sentAt: string
}

export interface Task {
  id: string
  title: string
  description: string
  status: TaskStatus
  priority: Priority
  startDate: string | null
  dueDate: string | null
  estimatedMinutes: number | null
  projectId: string | null
  tagIds: string[]
  recurrence: Recurrence | null
  inToday: boolean
  subtasks: Subtask[]
  reminders?: TaskReminder[]
  completedAt: string | null
  deletedAt: string | null
  createdAt: string
  updatedAt: string
  version?: number
  spawnedTaskId?: string | null
  recurrenceSourceId?: string | null
  isSample?: boolean
}

export interface TaskConflict {
  taskId: string
  local: Task
  remote: Task
  detectedAt: string
}

export interface Tombstone {
  id: string
  deletedAt: string
  updatedAt: string
  version: number
}

export interface Project {
  id: string
  name: string
  color: string
  createdAt: string
  updatedAt?: string
  version?: number
}

export interface Tag {
  id: string
  name: string
  color: string
  createdAt: string
  updatedAt?: string
  version?: number
}

export interface AppData {
  schemaVersion: 1
  tasks: Task[]
  projects: Project[]
  tags: Tag[]
  theme: Theme
  notificationsEnabled: boolean
  onboardingDismissed: boolean
  selectedProjectId: string | null
  taskTombstones?: Tombstone[]
  projectTombstones?: Tombstone[]
  tagTombstones?: Tombstone[]
  taskConflicts?: TaskConflict[]
}

export type ImportResult =
  | { status: 'success'; taskCount: number }
  | { status: 'invalid'; message: string }
  | { status: 'storage-error'; message: string }

export type TaskSaveResult =
  | { status: 'success'; task: Task }
  | { status: 'conflict'; message: string }
  | { status: 'not-found'; message: string }
  | { status: 'storage-error'; message: string }

export interface NewTaskInput {
  title: string
  date?: string | null
  projectId?: string | null
  priority?: Priority
  tagIds?: string[]
}

export interface TaskDraft {
  title: string
  description: string
  status: TaskStatus
  priority: Priority
  startDate: string
  dueDate: string
  estimatedMinutes: string
  projectId: string
  tagIds: string[]
  recurrence: Recurrence | ''
  inToday: boolean
  reminders?: TaskReminder[]
}
