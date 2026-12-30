import { useEffect, useRef, useState } from 'react'
import {
  CalendarDays,
  Check,
  ChevronLeft,
  Circle,
  Clock3,
  RotateCcw,
  Repeat2,
  Tag as TagIcon,
  Trash2,
  X,
} from 'lucide-react'
import type {
  Priority,
  Project,
  Recurrence,
  Tag,
  Task,
  TaskDraft,
  TaskReminder,
  TaskSaveResult,
  TaskStatus,
} from '../types'
import { RECURRENCE_LABELS, STATUS_LABELS } from '../lib/tasks'

const REMINDER_STATUS_LABELS: Record<TaskReminder['status'], string> = {
  pending: '待提醒',
  sent: '已提醒',
  cancelled: '已取消',
  missed: '已过期',
}

function formatReminderTime(timestamp: string): string {
  return new Intl.DateTimeFormat('zh-CN', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(timestamp))
}

interface TaskDetailProps {
  task: Task
  projects: Project[]
  tags: Tag[]
  onClose: () => void
  onSave: (draft: TaskDraft, baseVersion: number) => TaskSaveResult | boolean
  onToggle: () => boolean | void
  onDelete: () => boolean
  onAddSubtask: (title: string) => boolean | void
  onToggleSubtask: (id: string) => boolean | void
  onRemoveSubtask: (id: string) => boolean | void
}

function draftFromTask(task: Task): TaskDraft {
  return {
    title: task.title,
    description: task.description,
    status: task.status,
    priority: task.priority,
    startDate: task.startDate ?? '',
    dueDate: task.dueDate ?? '',
    estimatedMinutes: task.estimatedMinutes ? String(task.estimatedMinutes) : '',
    projectId: task.projectId ?? '',
    tagIds: task.tagIds,
    recurrence: task.recurrence ?? '',
    inToday: task.inToday,
    reminders: [...(task.reminders ?? [])],
  }
}

export function TaskDetail({
  task,
  projects,
  tags,
  onClose,
  onSave,
  onToggle,
  onDelete,
  onAddSubtask,
  onToggleSubtask,
  onRemoveSubtask,
}: TaskDetailProps) {
  const titleRef = useRef<HTMLInputElement>(null)
  const dialogRef = useRef<HTMLElement>(null)
  const [draft, setDraft] = useState<TaskDraft>(() => draftFromTask(task))
  const [baseVersion, setBaseVersion] = useState(() => task.version ?? 1)
  const [conflict, setConflict] = useState(false)
  const [conflictMessage, setConflictMessage] = useState('')
  const [subtaskTitle, setSubtaskTitle] = useState('')
  const [reminderAt, setReminderAt] = useState('')
  const [error, setError] = useState('')
  const expectedInternalRef = useRef<{ version: number; syncStatus: boolean } | null>(null)

  useEffect(() => {
    const version = task.version ?? 1
    if (version === baseVersion) return
    const expected = expectedInternalRef.current
    if (expected && expected.version === version) {
      expectedInternalRef.current = null
      setBaseVersion(version)
      if (expected.syncStatus) {
        setDraft((current) => ({ ...current, status: task.status, inToday: task.inToday }))
      }
      setConflict(false)
      setConflictMessage('')
      setError('')
      return
    }
    expectedInternalRef.current = null
    setConflict(true)
    setConflictMessage('冲突提示：任务已在其他位置更新。你的输入已保留，保存前请先加载最新内容。')
  }, [task, baseVersion])

  useEffect(() => {
    const previousFocus = document.activeElement as HTMLElement | null
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    titleRef.current?.focus()
    const onTab = (event: KeyboardEvent) => {
      if (event.key !== 'Tab' || !dialogRef.current) return
      const focusable = [...dialogRef.current.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])')]
      if (!focusable.length) return
      const first = focusable[0]
      const last = focusable[focusable.length - 1]
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }
    window.addEventListener('keydown', onTab)
    return () => {
      window.removeEventListener('keydown', onTab)
      document.body.style.overflow = previousOverflow
      previousFocus?.focus()
    }
  }, [])

  const completion = task.subtasks.length
    ? Math.round((task.subtasks.filter((subtask) => subtask.completed).length / task.subtasks.length) * 100)
    : 0

  function setField<K extends keyof TaskDraft>(key: K, value: TaskDraft[K]) {
    setDraft((current) => ({ ...current, [key]: value }))
    setError('')
  }

  function runInternal(syncStatus: boolean, action: () => boolean | void, failureMessage: string) {
    const expectedVersion = (task.version ?? 1) + 1
    const succeeded = action()
    if (succeeded === false) {
      setError(failureMessage)
      return false
    }
    expectedInternalRef.current = { version: expectedVersion, syncStatus }
    setError('')
    return true
  }

  function handleToggleClick() {
    runInternal(true, onToggle, '任务状态未能写入浏览器存储，请稍后重试。')
  }

  function reloadLatest() {
    setDraft(draftFromTask(task))
    setBaseVersion(task.version ?? 1)
    expectedInternalRef.current = null
    setReminderAt('')
    setConflict(false)
    setConflictMessage('')
    setError('')
  }

  function addReminder() {
    if (!reminderAt) {
      setError('请选择提醒时间')
      return
    }
    const date = new Date(reminderAt)
    if (Number.isNaN(date.getTime())) {
      setError('提醒时间无效')
      return
    }
    const currentReminders = draft.reminders ?? []
    if (currentReminders.length >= 3) {
      setError('最多设置 3 个提醒时间')
      return
    }
    const reminder: TaskReminder = {
      id: `reminder_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      remindAt: date.toISOString(),
      channel: 'browser',
      status: 'pending',
      sentAt: null,
    }
    setDraft((current) => ({ ...current, reminders: [...(current.reminders ?? []), reminder] }))
    setReminderAt('')
    setError('')
  }

  function removeReminder(reminderId: string) {
    setDraft((current) => ({
      ...current,
      reminders: (current.reminders ?? []).filter((reminder) => reminder.id !== reminderId),
    }))
    setError('')
  }

  function submit(event: React.FormEvent) {
    event.preventDefault()
    if (!draft.title.trim()) {
      setError('任务标题不能为空')
      titleRef.current?.focus()
      return
    }
    const minutes = Number(draft.estimatedMinutes)
    if (draft.estimatedMinutes && (!Number.isFinite(minutes) || minutes < 5 || minutes > 1440)) {
      setError('预计耗时需在 5 到 1,440 分钟之间')
      return
    }
    if (draft.startDate && draft.dueDate && draft.startDate > draft.dueDate) {
      setError('截止日期不能早于开始日期')
      return
    }
    const result = onSave(draft, baseVersion)
    if (result === true || (typeof result === 'object' && result.status === 'success')) {
      onClose()
      return
    }
    if (result === false) {
      setError('更改未能写入浏览器存储，当前输入已保留。')
      return
    }
    if (typeof result !== 'object') {
      setError('更改未能保存，当前输入已保留。')
      return
    }
    if (result.status === 'conflict') {
      setConflict(true)
      setConflictMessage(result.message)
      setError('')
      return
    }
    setError(result.message || '更改未能保存，当前输入已保留。')
  }

  function addSubtask(event: React.FormEvent) {
    event.preventDefault()
    if (!subtaskTitle.trim()) return
    const added = runInternal(
      false,
      () => onAddSubtask(subtaskTitle),
      '子任务未能写入浏览器存储，当前输入已保留。',
    )
    if (added) setSubtaskTitle('')
  }

  return (
    <div className="detail-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <aside ref={dialogRef} className="task-detail" role="dialog" aria-modal="true" aria-labelledby="detail-heading">
        <header className="detail-header">
          <button className="icon-button detail-back" onClick={onClose} aria-label="关闭任务详情"><ChevronLeft size={22} /></button>
          <span>任务详情</span>
          <button className="icon-button" onClick={onClose} aria-label="关闭任务详情"><X size={21} /></button>
        </header>

        <form className="detail-form" onSubmit={submit}>
          <div className="detail-title-block">
            <button
              type="button"
              className={`task-checkbox detail-check${task.status === 'done' ? ' checked' : ''}`}
              onClick={handleToggleClick}
              aria-label={task.status === 'done' ? '恢复任务' : '完成任务'}
            >
              {task.status === 'done' && <Check size={16} strokeWidth={3} />}
            </button>
            <div className="detail-title-input-wrap">
              <label htmlFor="detail-heading">任务标题</label>
              <input
                ref={titleRef}
                id="detail-heading"
                value={draft.title}
                maxLength={500}
                onChange={(event) => setField('title', event.target.value)}
                className="detail-title-input"
              />
            </div>
          </div>

          <label className="field-block">
            <span>描述</span>
            <textarea
              value={draft.description}
              maxLength={10000}
              onChange={(event) => setField('description', event.target.value)}
              placeholder="补充背景、下一步或验收标准…"
              rows={4}
            />
            <small>{draft.description.length}/10,000</small>
          </label>

          <div className="field-grid two">
            <label className="field-block">
              <span><CalendarDays size={15} />开始日期</span>
              <input type="date" value={draft.startDate} onChange={(event) => setField('startDate', event.target.value)} />
            </label>
            <label className="field-block">
              <span><CalendarDays size={15} />截止日期</span>
              <input type="date" value={draft.dueDate} onChange={(event) => setField('dueDate', event.target.value)} />
            </label>
          </div>

          <div className="field-grid two">
            <label className="field-block">
              <span>状态</span>
              <select
                value={draft.status}
                onChange={(event) => {
                  const status = event.target.value as TaskStatus
                  setField('status', status)
                  if (status === 'done' && task.status !== 'done') setField('inToday', false)
                }}
              >
                {Object.entries(STATUS_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </label>
            <label className="field-block">
              <span>优先级</span>
              <select value={draft.priority} onChange={(event) => setField('priority', event.target.value as Priority)}>
                <option value="none">无优先级</option>
                <option value="high">高</option>
                <option value="medium">中</option>
                <option value="low">低</option>
              </select>
            </label>
          </div>

          <div className="field-grid two">
            <label className="field-block">
              <span>项目</span>
              <select value={draft.projectId} onChange={(event) => setField('projectId', event.target.value)}>
                <option value="">收件箱</option>
                {projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}
              </select>
            </label>
            <label className="field-block">
              <span><Clock3 size={15} />预计耗时（分钟）</span>
              <input
                type="number"
                min="5"
                max="1440"
                inputMode="numeric"
                value={draft.estimatedMinutes}
                onChange={(event) => setField('estimatedMinutes', event.target.value)}
                placeholder="例如 30"
              />
            </label>
          </div>

          <div className="field-grid two">
            <label className="field-block">
              <span><Repeat2 size={15} />重复</span>
              <select value={draft.recurrence} onChange={(event) => setField('recurrence', event.target.value as '' | Recurrence)}>
                <option value="">不重复</option>
                {Object.entries(RECURRENCE_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </label>
            <label className="toggle-field">
              <input type="checkbox" checked={draft.inToday} onChange={(event) => setField('inToday', event.target.checked)} />
              <span><strong>加入今日</strong><small>在今日视图中关注此任务</small></span>
            </label>
          </div>

          <section className="reminder-section">
            <div className="subtask-heading">
              <span>提醒</span>
              <span>{(draft.reminders ?? []).length}/3</span>
            </div>
            {(draft.reminders ?? []).length > 0 && (
              <div className="reminder-list">
                {(draft.reminders ?? []).map((reminder) => (
                  <div className="reminder-row" key={reminder.id}>
                    <span>{REMINDER_STATUS_LABELS[reminder.status]} · {formatReminderTime(reminder.remindAt)}</span>
                    <button
                      type="button"
                      className="icon-button compact"
                      onClick={() => removeReminder(reminder.id)}
                      aria-label={`移除提醒 ${formatReminderTime(reminder.remindAt)}`}
                    >
                      <X size={14} />
                    </button>
                  </div>
                ))}
              </div>
            )}
            {(draft.reminders ?? []).length < 3 && (
              <div className="subtask-add reminder-add">
                <input
                  type="datetime-local"
                  value={reminderAt}
                  onChange={(event) => setReminderAt(event.target.value)}
                  aria-label="提醒时间"
                />
                <button type="button" className="button button-outline compact-button" onClick={addReminder}>添加提醒</button>
              </div>
            )}
            <small className="muted small">到期时显示站内提醒；浏览器允许通知时同时发送系统通知。超过 30 分钟的过期提醒改为站内汇总。</small>
          </section>

          <fieldset className="tag-fieldset">
            <legend><TagIcon size={15} />标签</legend>
            {tags.length ? (
              <div className="tag-choice-grid">
                {tags.map((tag) => {
                  const selected = draft.tagIds.includes(tag.id)
                  return (
                    <button
                      key={tag.id}
                      type="button"
                      className={`tag-choice${selected ? ' selected' : ''}`}
                      onClick={() => setField('tagIds', selected ? draft.tagIds.filter((id) => id !== tag.id) : [...draft.tagIds, tag.id])}
                      aria-pressed={selected}
                    >
                      <span style={{ background: tag.color }} />{tag.name}
                    </button>
                  )
                })}
              </div>
            ) : <p className="muted small">还没有标签，可在“项目和标签”页创建。</p>}
          </fieldset>

          <section className="subtasks-section">
            <div className="subtask-heading">
              <span>子任务</span>
              {task.subtasks.length > 0 && <span>{completion}%</span>}
            </div>
            {task.subtasks.length > 0 && (
              <div className="subtask-progress" aria-label={`子任务完成 ${completion}%`}>
                <span style={{ width: `${completion}%` }} />
              </div>
            )}
            <div className="subtask-list">
              {task.subtasks.map((subtask) => (
                <div className="subtask-row" key={subtask.id}>
                  <button
                    type="button"
                    className={`subtask-check${subtask.completed ? ' checked' : ''}`}
                    onClick={() => runInternal(false, () => onToggleSubtask(subtask.id), '子任务状态未能写入浏览器存储，请稍后重试。')}
                    aria-label={subtask.completed ? '取消完成子任务' : '完成子任务'}
                  >
                    {subtask.completed ? <Check size={13} /> : <Circle size={13} />}
                  </button>
                  <span className={subtask.completed ? 'completed-text' : ''}>{subtask.title}</span>
                  <button type="button" className="icon-button compact" onClick={() => runInternal(false, () => onRemoveSubtask(subtask.id), '子任务未能删除，请稍后重试。')} aria-label="删除子任务"><X size={14} /></button>
                </div>
              ))}
            </div>
            {task.subtasks.length < 100 && (
              <div className="subtask-add">
                <input
                  value={subtaskTitle}
                  onChange={(event) => setSubtaskTitle(event.target.value)}
                  placeholder="添加一个子任务"
                  aria-label="新子任务标题"
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                      event.preventDefault()
                      addSubtask(event)
                    }
                  }}
                />
                <button type="button" className="button button-outline compact-button" onClick={addSubtask}>添加</button>
              </div>
            )}
          </section>

          {conflict && (
            <div className="detail-conflict" role="alert">
              <span>{conflictMessage}</span>
              <button type="button" className="text-button" onClick={reloadLatest}>加载最新内容</button>
            </div>
          )}
          {error && <p className="form-error" role="alert">{error}</p>}

          <div className="detail-actions">
            <button type="button" className="text-button danger" onClick={() => { if (onDelete()) onClose() }}><Trash2 size={16} />删除</button>
            <div className="detail-actions-right">
              {task.status === 'done' && (
                <button type="button" className="button button-outline" onClick={handleToggleClick}><RotateCcw size={16} />恢复任务</button>
              )}
              <button className="button button-ink" type="submit">保存更改</button>
            </div>
          </div>
        </form>
        <footer className="detail-footer">
          <span>创建于 {new Intl.DateTimeFormat('zh-CN', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(task.createdAt))}</span>
          <span>更新于 {new Intl.DateTimeFormat('zh-CN', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(task.updatedAt))}</span>
        </footer>
      </aside>
    </div>
  )
}
