import { useEffect, useMemo, useRef, useState } from 'react'
import { Search, X } from 'lucide-react'
import type { Priority, Project, Tag, Task } from '../types'
import { matchesSearch, sortTasks, PRIORITY_LABELS } from '../lib/tasks'
import { formatDate } from '../lib/date'

interface SearchDialogProps {
  open: boolean
  tasks: Task[]
  projects: Project[]
  tags: Tag[]
  today: string
  onClose: () => void
  onOpenTask: (id: string) => void
}

export function SearchDialog({ open, tasks, projects, tags, today, onClose, onOpenTask }: SearchDialogProps) {
  const searchRef = useRef<HTMLInputElement>(null)
  const dialogRef = useRef<HTMLElement>(null)
  const [query, setQuery] = useState('')
  const [projectId, setProjectId] = useState('')
  const [tagId, setTagId] = useState('')
  const [priority, setPriority] = useState<'' | Priority>('')

  useEffect(() => {
    if (!open) return
    setQuery('')
    const previousFocus = document.activeElement as HTMLElement | null
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const focusTimer = window.setTimeout(() => searchRef.current?.focus(), 30)
    const onTab = (event: KeyboardEvent) => {
      if (event.key !== 'Tab' || !dialogRef.current) return
      const focusable = [...dialogRef.current.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])')]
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
      window.clearTimeout(focusTimer)
      window.removeEventListener('keydown', onTab)
      document.body.style.overflow = previousOverflow
      previousFocus?.focus()
    }
  }, [open])

  const results = useMemo(() => {
    return sortTasks(tasks.filter((task) => {
      if (task.deletedAt) return false
      if (query.trim() && !matchesSearch(task, query)) return false
      if (projectId && task.projectId !== projectId) return false
      if (tagId && !task.tagIds.includes(tagId)) return false
      if (priority && task.priority !== priority) return false
      return true
    }), today)
  }, [tasks, query, projectId, tagId, priority, today])

  if (!open) return null

  function close() {
    setQuery('')
    onClose()
  }

  return (
    <div className="modal-backdrop search-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && close()}>
      <section ref={dialogRef} className="search-dialog" role="dialog" aria-modal="true" aria-label="搜索任务">
        <div className="search-input-row">
          <Search size={21} aria-hidden="true" />
          <input
            ref={searchRef}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="搜索标题、描述或子任务"
            aria-label="搜索关键词"
          />
          <button className="icon-button" onClick={close} aria-label="关闭搜索"><X size={20} /></button>
        </div>
        <div className="search-filters">
          <select value={projectId} onChange={(event) => setProjectId(event.target.value)} aria-label="按项目筛选">
            <option value="">全部项目</option>
            {projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}
          </select>
          <select value={tagId} onChange={(event) => setTagId(event.target.value)} aria-label="按标签筛选">
            <option value="">全部标签</option>
            {tags.map((tag) => <option key={tag.id} value={tag.id}>{tag.name}</option>)}
          </select>
          <select value={priority} onChange={(event) => setPriority(event.target.value as '' | Priority)} aria-label="按优先级筛选">
            <option value="">全部优先级</option>
            {Object.entries(PRIORITY_LABELS).map(([value, label]) => <option value={value} key={value}>{label}</option>)}
          </select>
          <span className="search-count">{results.length} 个结果</span>
        </div>
        <div className="search-results">
          {results.length ? results.map((task) => (
            <button className="search-result" key={task.id} onClick={() => onOpenTask(task.id)}>
              <span className={`result-status ${task.status}`} />
              <span className="result-copy">
                <strong>{task.title}</strong>
                <span>{task.description || task.subtasks.map((item) => item.title).join(' · ') || '无描述'}</span>
              </span>
              <span className="result-date">{formatDate(task.dueDate ?? task.startDate)}</span>
            </button>
          )) : (
            <div className="search-empty">
              <Search size={24} />
              <strong>{query ? '没有匹配的任务' : '输入关键词开始搜索'}</strong>
              <span>{query ? '试试更短的关键词或清除筛选条件。' : '搜索会同时查找任务标题、描述和子任务。'}</span>
            </div>
          )}
        </div>
      </section>
    </div>
  )
}
