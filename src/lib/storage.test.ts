import { describe, expect, it, vi } from 'vitest'
import {
  createSampleData,
  loadDataWithStatus,
  parseImportData,
  parseStoredData,
  parseStoredDataWithStatus,
  RECOVERY_KEY,
  STORAGE_KEY,
  validateImportedData,
} from './storage'

describe('stored data parsing', () => {
  it('round-trips the persisted model', () => {
    const source = createSampleData(new Date(2026, 11, 30, 12))
    const parsed = parseStoredData(JSON.stringify(source), source)
    expect(parsed.tasks).toHaveLength(source.tasks.length)
    expect(parsed.projects).toEqual(source.projects)
    expect(parsed.tags).toEqual(source.tags)
  })

  it('recovers invalid JSON without throwing', () => {
    const fallback = createSampleData(new Date(2026, 11, 30, 12))
    const result = parseStoredDataWithStatus('{broken', fallback)
    expect(result.recovered).toBe(true)
    expect(result.data.tasks.length).toBeGreaterThan(0)
  })

  it('rejects unknown schemas and missing collections', () => {
    const fallback = createSampleData()
    expect(parseStoredDataWithStatus(JSON.stringify({ schemaVersion: 99, tasks: [], projects: [], tags: [] }), fallback).recovered).toBe(true)
    expect(parseStoredDataWithStatus(JSON.stringify({ schemaVersion: 1, tasks: [] }), fallback).recovered).toBe(true)
  })

  it('detects dangling project and tag references', () => {
    const source = createSampleData()
    source.tasks[0] = { ...source.tasks[0], projectId: 'missing_project' }
    const result = parseStoredDataWithStatus(JSON.stringify(source), createSampleData())
    expect(result.recovered).toBe(true)
  })

  it('migrates a legacy payload without schemaVersion', () => {
    const source = createSampleData()
    const legacy = JSON.parse(JSON.stringify(source)) as Record<string, unknown>
    delete legacy.schemaVersion
    const result = parseStoredDataWithStatus(JSON.stringify(legacy), createSampleData())
    expect(result.recovered).toBe(false)
    expect(result.data.schemaVersion).toBe(1)
  })
})

describe('strict import parsing', () => {
  function samplePayload(): Record<string, unknown> {
    return JSON.parse(JSON.stringify(createSampleData(new Date(2026, 11, 30, 12)))) as Record<string, unknown>
  }

  it('rejects invalid JSON without falling back to sample data', () => {
    const result = parseImportData('{broken')
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error).toMatch(/JSON/)
  })

  it('rejects unknown versions and missing collections', () => {
    expect(parseImportData(JSON.stringify({ ...samplePayload(), schemaVersion: 99 })).ok).toBe(false)
    const missingCollections = samplePayload()
    delete missingCollections.projects
    expect(validateImportedData(missingCollections).ok).toBe(false)
  })

  it('rejects invalid task fields, incomplete tasks and duplicate IDs', () => {
    const invalidStatus = samplePayload()
    const invalidTasks = invalidStatus.tasks as Array<Record<string, unknown>>
    invalidTasks[0] = { ...invalidTasks[0], status: 'blocked' }
    expect(validateImportedData(invalidStatus).ok).toBe(false)

    const incomplete = samplePayload()
    const incompleteTasks = incomplete.tasks as Array<Record<string, unknown>>
    delete incompleteTasks[0].description
    expect(validateImportedData(incomplete).ok).toBe(false)

    const duplicate = samplePayload()
    const duplicateTasks = duplicate.tasks as Array<Record<string, unknown>>
    duplicateTasks[1] = { ...duplicateTasks[1], id: duplicateTasks[0].id }
    expect(validateImportedData(duplicate).ok).toBe(false)
  })

  it('rejects dangling project and tag references', () => {
    const danglingProject = samplePayload()
    const projectTasks = danglingProject.tasks as Array<Record<string, unknown>>
    projectTasks[0] = { ...projectTasks[0], projectId: 'missing_project' }
    expect(validateImportedData(danglingProject).ok).toBe(false)

    const danglingTag = samplePayload()
    const tagTasks = danglingTag.tasks as Array<Record<string, unknown>>
    tagTasks[0] = { ...tagTasks[0], tagIds: ['missing_tag'] }
    expect(validateImportedData(danglingTag).ok).toBe(false)
  })

  it('accepts a complete valid payload', () => {
    const payload = samplePayload()
    const result = validateImportedData(payload)
    expect(result.ok).toBe(true)
    if (result.ok) expect(result.data.tasks).toHaveLength((payload.tasks as unknown[]).length)
  })

  it('rejects malformed reminders and invalid task conflict records', () => {
    const invalidReminder = samplePayload()
    const reminderTasks = invalidReminder.tasks as Array<Record<string, unknown>>
    reminderTasks[0] = {
      ...reminderTasks[0],
      reminders: [{ id: 'rem', remindAt: 'not-a-date', channel: 'browser', status: 'pending', sentAt: null }],
    }
    expect(validateImportedData(invalidReminder).ok).toBe(false)

    const invalidConflict = samplePayload()
    invalidConflict.taskConflicts = [{ taskId: 'task_welcome_today', local: {}, remote: {}, detectedAt: 'nope' }]
    expect(validateImportedData(invalidConflict).ok).toBe(false)
  })
})

describe('corrupted stored data recovery', () => {
  it('recovers field-corrupted tasks instead of loading a crashing model', () => {
    const source = createSampleData()
    const corrupted = JSON.parse(JSON.stringify(source)) as { tasks: Array<Record<string, unknown>> }
    delete corrupted.tasks[0].createdAt
    delete corrupted.tasks[0].priority
    corrupted.tasks[1].status = 'unknown-status'
    const raw = JSON.stringify(corrupted)
    localStorage.setItem(STORAGE_KEY, raw)
    const result = loadDataWithStatus()
    expect(result.recovered).toBe(true)
    expect(result.data.tasks.length).toBeGreaterThan(0)
    expect(localStorage.getItem(RECOVERY_KEY)).toBe(raw)
  })

  it('rejects wrong timestamps and enums on individual tasks', () => {
    const source = createSampleData()
    const badEnum = JSON.parse(JSON.stringify(source)) as { tasks: Array<Record<string, unknown>> }
    badEnum.tasks[0].priority = 'urgent'
    expect(parseStoredDataWithStatus(JSON.stringify(badEnum), createSampleData()).recovered).toBe(true)

    const badTimestamp = JSON.parse(JSON.stringify(source)) as { tasks: Array<Record<string, unknown>> }
    badTimestamp.tasks[0].updatedAt = 'not-a-time'
    expect(parseStoredDataWithStatus(JSON.stringify(badTimestamp), createSampleData()).recovered).toBe(true)
  })

  it('enters recovery mode and keeps the raw payload in memory when RECOVERY_KEY write fails', () => {
    const raw = '{broken-json'
    localStorage.setItem(STORAGE_KEY, raw)
    const setItemSpy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota exceeded')
    })
    try {
      const result = loadDataWithStatus()
      expect(result.recovered).toBe(true)
      expect(result.recoveryRaw).toBe(raw)
      expect(result.data.tasks.length).toBeGreaterThan(0)
      expect(localStorage.getItem(RECOVERY_KEY)).toBeNull()
    } finally {
      setItemSpy.mockRestore()
    }
  })
})
