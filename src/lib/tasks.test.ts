import { describe, expect, it } from 'vitest'
import {
  completeTaskWithRecurrence,
  filterTasks,
  isInbox,
  isTaskOverdue,
  matchesSearch,
  nextRecurrenceDate,
} from './tasks'
import { formatDate, toDateKey } from './date'
import { createSampleData } from './storage'
import type { Task } from '../types'

const baseTask: Task = {
  id: 'task_repeat',
  title: '整理每日记录',
  description: '记录今天的决定',
  status: 'todo',
  priority: 'medium',
  startDate: '2026-12-29',
  dueDate: '2026-12-29',
  estimatedMinutes: 20,
  projectId: 'project_1',
  tagIds: ['tag_1'],
  recurrence: 'daily',
  inToday: false,
  subtasks: [{ id: 'sub_1', title: '补充行动项', completed: false }],
  completedAt: null,
  deletedAt: null,
  createdAt: '2026-12-29T08:00:00.000Z',
  updatedAt: '2026-12-29T08:00:00.000Z',
  version: 1,
}

describe('task view and search', () => {
  it('places a project task without dates in the inbox', () => {
    const task = { ...baseTask, startDate: null, dueDate: null, projectId: 'project_1' }
    expect(isInbox(task, '2026-12-30')).toBe(true)
  })

  it('searches titles, descriptions and subtasks while filtering deleted task lists', () => {
    expect(matchesSearch(baseTask, '每日')).toBe(true)
    expect(matchesSearch(baseTask, '决定')).toBe(true)
    expect(matchesSearch(baseTask, '行动项')).toBe(true)
    expect(filterTasks([{ ...baseTask, deletedAt: '2026-12-30T10:00:00.000Z' }], { projectId: 'project_1' })).toHaveLength(1)
  })

  it('marks overdue using local calendar date strings', () => {
    expect(isTaskOverdue({ ...baseTask, dueDate: '2026-12-29' }, '2026-12-30')).toBe(true)
    expect(isTaskOverdue({ ...baseTask, dueDate: '2026-12-30' }, '2026-12-30')).toBe(false)
    expect(toDateKey(new Date(2026, 0, 1, 23, 59))).toBe('2026-01-01')
    expect(toDateKey(new Date(2026, 0, 2, 0, 0))).toBe('2026-01-02')
    expect(formatDate('2026-01-02')).toContain('1/2')
  })
})

describe('recurrence', () => {
  it('moves workday recurrence from Friday to Monday', () => {
    expect(nextRecurrenceDate('2026-12-25', 'weekdays')).toBe('2026-12-28')
  })

  it('clamps month-end recurrence and supports leap years', () => {
    expect(nextRecurrenceDate('2026-01-31', 'monthly')).toBe('2026-02-28')
    expect(nextRecurrenceDate('2028-01-31', 'monthly')).toBe('2028-02-29')
    expect(nextRecurrenceDate('2026-03-31', 'monthly')).toBe('2026-04-30')
  })

  it('creates one deterministic next instance and records its source', () => {
    const first = completeTaskWithRecurrence(baseTask, new Date('2026-12-30T10:00:00.000Z'))
    const second = completeTaskWithRecurrence(baseTask, new Date('2026-12-30T10:00:00.000Z'))
    expect(first.completed.status).toBe('done')
    expect(first.next?.dueDate).toBe('2026-12-30')
    expect(first.next?.recurrenceSourceId).toBe(baseTask.id)
    expect(first.completed.spawnedTaskId).toBe(first.next?.id)
    expect(second.next?.id).toBe(first.next?.id)
  })

  it('is idempotent when a completed task is completed again', () => {
    const completed = completeTaskWithRecurrence(baseTask).completed
    const repeated = completeTaskWithRecurrence(completed)
    expect(repeated.completed).toEqual(completed)
    expect(repeated.next).toBeNull()
  })

  it('gives date-less and overdue recurring tasks a valid non-past next date', () => {
    const now = new Date(2026, 11, 30, 10)
    const undated = completeTaskWithRecurrence({
      ...baseTask,
      startDate: null,
      dueDate: null,
      recurrence: 'daily',
    }, now)
    expect(undated.next?.startDate).toBe('2026-12-31')
    expect(undated.next?.dueDate).toBe('2026-12-31')
    expect(undated.next?.dueDate).not.toBeNull()

    const overdue = completeTaskWithRecurrence({
      ...baseTask,
      startDate: '2026-12-20',
      dueDate: '2026-12-20',
      recurrence: 'daily',
    }, now)
    expect(overdue.next?.dueDate).toBe('2026-12-30')
    expect(overdue.next?.dueDate && overdue.next.dueDate >= '2026-12-30').toBe(true)
  })

  it('cancels pending reminders on completion and does not copy them to the next instance', () => {
    const withReminder = {
      ...baseTask,
      reminders: [
        { id: 'rem_1', remindAt: '2026-12-30T09:00:00.000Z', channel: 'browser' as const, status: 'pending' as const, sentAt: null },
        { id: 'rem_2', remindAt: '2026-12-29T09:00:00.000Z', channel: 'in_app' as const, status: 'sent' as const, sentAt: '2026-12-29T09:00:00.000Z' },
      ],
    }
    const result = completeTaskWithRecurrence(withReminder, new Date('2026-12-30T10:00:00.000Z'))
    expect(result.completed.reminders?.find((reminder) => reminder.id === 'rem_1')?.status).toBe('cancelled')
    expect(result.completed.reminders?.find((reminder) => reminder.id === 'rem_2')?.status).toBe('sent')
    expect(result.next?.reminders).toEqual([])
  })
})

describe('sample data', () => {
  it('includes workable first-run content', () => {
    const sample = createSampleData(new Date(2026, 11, 30, 10))
    expect(sample.tasks.length).toBeGreaterThanOrEqual(3)
    expect(sample.projects.length).toBeGreaterThan(0)
    expect(sample.schemaVersion).toBe(1)
  })
})
