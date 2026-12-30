import { useEffect, useRef, useState } from 'react'
import { CalendarDays, ChevronDown, Plus, Tag as TagIcon, X } from 'lucide-react'
import type { Project, Tag, NewTaskInput, Priority } from '../types'
import { PRIORITY_LABELS } from '../lib/tasks'

interface QuickAddProps {
  projects: Project[]
  tags: Tag[]
  defaultProjectId?: string | null
  focusToken: number
  onAdd: (input: NewTaskInput) => boolean
}

export function QuickAdd({ projects, tags, defaultProjectId, focusToken, onAdd }: QuickAddProps) {
  const inputRef = useRef<HTMLInputElement>(null)
  const submitGuard = useRef(0)
  const [title, setTitle] = useState('')
  const [date, setDate] = useState('')
  const [projectId, setProjectId] = useState(defaultProjectId ?? '')
  const [priority, setPriority] = useState<Priority>('none')
  const [tagIds, setTagIds] = useState<string[]>([])
  const [showTags, setShowTags] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (focusToken > 0) inputRef.current?.focus()
  }, [focusToken])

  useEffect(() => {
    setProjectId(defaultProjectId ?? '')
  }, [defaultProjectId])

  function submit(event: React.FormEvent) {
    event.preventDefault()
    if (Date.now() < submitGuard.current) return
    submitGuard.current = Date.now() + 350
    if (!title.trim()) {
      setError('请先写下任务标题')
      inputRef.current?.focus()
      return
    }
    if (title.trim().length > 500) {
      setError('标题不能超过 500 个字符')
      return
    }
    const saved = onAdd({ title, date: date || null, projectId: projectId || null, priority, tagIds })
    if (!saved) {
      setError('任务未能保存，请检查浏览器存储空间后重试。')
      inputRef.current?.focus()
      return
    }
    setTitle('')
    setTagIds([])
    setPriority('none')
    setError('')
    setShowTags(false)
    inputRef.current?.focus()
  }

  return (
    <form className="quick-add" onSubmit={submit} aria-label="快速创建任务">
      <div className="quick-add-main">
        <Plus size={20} aria-hidden="true" />
        <label className="sr-only" htmlFor="quick-task-title">任务标题</label>
        <input
          ref={inputRef}
          id="quick-task-title"
          value={title}
          maxLength={500}
          onChange={(event) => {
            setTitle(event.target.value)
            if (error) setError('')
          }}
          placeholder="记下一件事，按 Enter 添加…"
          autoComplete="off"
        />
        <button className="button button-ink quick-submit" type="submit">添加</button>
      </div>
      <div className="quick-add-options">
        <label className="plain-select">
          <CalendarDays size={16} aria-hidden="true" />
          <span className="sr-only">日期</span>
          <input type="date" value={date} onChange={(event) => setDate(event.target.value)} aria-label="安排日期" />
        </label>
        <label className="plain-select">
          <span className="project-dot" style={{ background: projects.find((item) => item.id === projectId)?.color ?? '#aaa' }} />
          <span className="sr-only">项目</span>
          <select value={projectId} onChange={(event) => setProjectId(event.target.value)} aria-label="所属项目">
            <option value="">收件箱</option>
            {projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}
          </select>
          <ChevronDown size={14} aria-hidden="true" />
        </label>
        <label className="plain-select">
          <span className={`priority-pin priority-${priority}`} aria-hidden="true" />
          <span className="sr-only">优先级</span>
          <select value={priority} onChange={(event) => setPriority(event.target.value as Priority)} aria-label="优先级">
            {Object.entries(PRIORITY_LABELS).map(([value, label]) => <option key={value} value={value}>{value === 'none' ? '优先级' : label}</option>)}
          </select>
          <ChevronDown size={14} aria-hidden="true" />
        </label>
        <div className="tag-picker-wrap">
          <button
            type="button"
            className="plain-select tag-picker-trigger"
            onClick={() => setShowTags((visible) => !visible)}
            aria-expanded={showTags}
          >
            <TagIcon size={15} aria-hidden="true" />
            {tagIds.length ? `${tagIds.length} 个标签` : '标签'}
          </button>
          {showTags && (
            <div className="tag-picker-popover">
              <div className="tag-picker-header">
                <strong>添加标签</strong>
                <button type="button" className="icon-button compact" onClick={() => setShowTags(false)} aria-label="关闭标签选择">
                  <X size={15} />
                </button>
              </div>
              {tags.length ? (
                <div className="tag-picker-list">
                  {tags.map((tag) => {
                    const checked = tagIds.includes(tag.id)
                    return (
                      <button
                        key={tag.id}
                        type="button"
                        className={`tag-option${checked ? ' selected' : ''}`}
                        onClick={() => setTagIds((current) => checked ? current.filter((id) => id !== tag.id) : [...current, tag.id])}
                        aria-pressed={checked}
                      >
                        <span className="tag-dot" style={{ background: tag.color }} />
                        {tag.name}
                      </button>
                    )
                  })}
                </div>
              ) : <p className="muted small">还没有标签，可在项目和标签页创建。</p>}
            </div>
          )}
        </div>
        {tagIds.length > 0 && (
          <div className="quick-selected-tags">
            {tagIds.map((id) => {
              const tag = tags.find((item) => item.id === id)
              return tag ? (
                <button key={id} type="button" className="tag-chip" onClick={() => setTagIds((current) => current.filter((tagId) => tagId !== id))}>
                  {tag.name}<X size={12} />
                </button>
              ) : null
            })}
          </div>
        )}
      </div>
      {error && <p className="form-error" role="alert">{error}</p>}
    </form>
  )
}
