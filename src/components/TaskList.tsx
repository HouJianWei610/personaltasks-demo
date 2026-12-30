import { CalendarDays, Check, CircleAlert, Clock3, Inbox, ListTodo, Repeat2, Tag as TagIcon } from 'lucide-react'
import type { Project, Tag, Task } from '../types'
import { getTaskDate, isTaskOverdue, PRIORITY_LABELS, RECURRENCE_LABELS } from '../lib/tasks'
import { formatDate, formatRelativeDate } from '../lib/date'

export type GroupMode = 'none' | 'project' | 'priority'

interface TaskListProps {
  tasks: Task[]
  projects: Project[]
  tags: Tag[]
  today: string
  selectedId: string | null
  groupBy?: GroupMode
  emptyTitle?: string
  emptyBody?: string
  onSelect: (id: string) => void
  onOpen: (id: string) => void
  onToggle: (id: string) => void
  onCreate?: () => void
}

function TaskRow({
  task,
  project,
  tags,
  today,
  selected,
  onSelect,
  onOpen,
  onToggle,
}: {
  task: Task
  project?: Project
  tags: Tag[]
  today: string
  selected: boolean
  onSelect: (id: string) => void
  onOpen: (id: string) => void
  onToggle: (id: string) => void
}) {
  const overdue = isTaskOverdue(task, today)
  const date = getTaskDate(task)
  const completedSubtasks = task.subtasks.filter((subtask) => subtask.completed).length

  return (
    <article
      className={`task-row${selected ? ' selected' : ''}${task.status === 'done' ? ' is-done' : ''}${overdue ? ' is-overdue' : ''}`}
      onClick={() => onSelect(task.id)}
      aria-current={selected ? 'true' : undefined}
    >
      <button
        type="button"
        className="task-checkbox"
        onClick={(event) => {
          event.stopPropagation()
          onToggle(task.id)
        }}
        aria-label={task.status === 'done' ? `取消完成：${task.title}` : `完成任务：${task.title}`}
      >
        {task.status === 'done' && <Check size={15} strokeWidth={3} />}
      </button>
      <div className="task-copy">
        <button
          type="button"
          className="task-title"
          onClick={(event) => {
            event.stopPropagation()
            onOpen(task.id)
          }}
        >
          {task.title}
        </button>
        <div className="task-meta">
          {date && (
            <span className={`meta-item${overdue ? ' overdue-text' : ''}`}>
              {overdue ? <CircleAlert size={13} /> : <CalendarDays size={13} />}
              {overdue ? `逾期 · ${formatDate(date)}` : formatRelativeDate(date, today)}
            </span>
          )}
          {task.inToday && !date && <span className="meta-item"><ListTodo size={13} />今日</span>}
          {task.status === 'doing' && <span className="meta-item status-doing">进行中</span>}
          {task.priority !== 'none' && (
            <span className={`meta-item priority-text-${task.priority}`}>
              <span className={`priority-pin priority-${task.priority}`} />
              {PRIORITY_LABELS[task.priority]}
            </span>
          )}
          {task.estimatedMinutes && <span className="meta-item"><Clock3 size={13} />{task.estimatedMinutes} 分钟</span>}
          {task.recurrence && <span className="meta-item"><Repeat2 size={13} />{RECURRENCE_LABELS[task.recurrence]}</span>}
          {task.subtasks.length > 0 && <span className="meta-item">{completedSubtasks}/{task.subtasks.length} 子任务</span>}
        </div>
      </div>
      <div className="task-taxonomy">
        {project && <span className="project-label"><span style={{ background: project.color }} />{project.name}</span>}
        {tags.slice(0, 2).map((tag) => (
          <span className="mini-tag" key={tag.id}><span style={{ background: tag.color }} />{tag.name}</span>
        ))}
        {tags.length > 2 && <span className="mini-tag more">+{tags.length - 2}</span>}
      </div>
    </article>
  )
}

function groupedTasks(tasks: Task[], projects: Project[], mode: GroupMode): Array<[string, Task[]]> {
  if (mode === 'none') return [['', tasks]]
  const groups = new Map<string, Task[]>()
  tasks.forEach((task) => {
    const key = mode === 'project'
      ? (projects.find((project) => project.id === task.projectId)?.name ?? '收件箱')
      : (task.priority === 'none' ? '无优先级' : `${PRIORITY_LABELS[task.priority]}优先级`)
    groups.set(key, [...(groups.get(key) ?? []), task])
  })
  return [...groups.entries()]
}

export function TaskList({
  tasks,
  projects,
  tags,
  today,
  selectedId,
  groupBy = 'none',
  emptyTitle = '这里暂时没有任务',
  emptyBody = '从上方快速记录一件要做的事。',
  onSelect,
  onOpen,
  onToggle,
  onCreate,
}: TaskListProps) {
  if (tasks.length === 0) {
    return (
      <div className="empty-state">
        <div className="empty-icon"><Inbox size={25} /></div>
        <h3>{emptyTitle}</h3>
        <p>{emptyBody}</p>
        {onCreate && <button className="button button-outline" onClick={onCreate}>添加一个任务</button>}
      </div>
    )
  }

  return (
    <div className="task-groups">
      {groupedTasks(tasks, projects, groupBy).map(([group, items]) => (
        <section className="task-group" key={group || 'all'}>
          {group && (
            <div className="group-heading">
              <span>{group}</span>
              <span className="group-count">{items.length}</span>
            </div>
          )}
          <div className="task-list">
            {items.map((task) => (
              <TaskRow
                key={task.id}
                task={task}
                project={projects.find((project) => project.id === task.projectId)}
                tags={task.tagIds.map((id) => tags.find((tag) => tag.id === id)).filter((tag): tag is Tag => Boolean(tag))}
                today={today}
                selected={selectedId === task.id}
                onSelect={onSelect}
                onOpen={onOpen}
                onToggle={onToggle}
              />
            ))}
          </div>
        </section>
      ))}
      {groupBy !== 'none' && (
        <p className="group-footnote">
          <TagIcon size={14} /> 当前按{groupBy === 'project' ? '项目' : '优先级'}分组
        </p>
      )}
    </div>
  )
}
