import { useState } from 'react'
import { ArrowRight, Folder, Pencil, Plus, Tag as TagIcon, Trash2, X } from 'lucide-react'
import type { Project, Tag, Task } from '../types'
import { countProjectTasks } from '../lib/tasks'
import { TaskList, type GroupMode } from './TaskList'

const COLORS = ['#d86b3c', '#4d7967', '#b58a35', '#547a99', '#9a5d69', '#7b6853']

interface ManageViewProps {
  projects: Project[]
  tags: Tag[]
  tasks: Task[]
  today: string
  selectedProjectId: string | null
  selectedTaskId: string | null
  groupBy: GroupMode
  onSelectProject: (id: string) => void
  onCreateProject: (name: string, color: string) => boolean | void
  onUpdateProject: (id: string, patch: Partial<Project>) => boolean | void
  onRemoveProject: (id: string) => boolean | void
  onCreateTag: (name: string, color: string) => boolean | void
  onUpdateTag: (id: string, patch: Partial<Tag>) => boolean | void
  onRemoveTag: (id: string) => boolean | void
  onSelectTask: (id: string) => void
  onOpenTask: (id: string) => void
  onToggleTask: (id: string) => void
}

export function ManageView({
  projects,
  tags,
  tasks,
  today,
  selectedProjectId,
  selectedTaskId,
  groupBy,
  onSelectProject,
  onCreateProject,
  onUpdateProject,
  onRemoveProject,
  onCreateTag,
  onUpdateTag,
  onRemoveTag,
  onSelectTask,
  onOpenTask,
  onToggleTask,
}: ManageViewProps) {
  const [projectName, setProjectName] = useState('')
  const [projectColor, setProjectColor] = useState(COLORS[0])
  const [tagName, setTagName] = useState('')
  const [tagColor, setTagColor] = useState(COLORS[1])
  const [editingProject, setEditingProject] = useState<string | null>(null)
  const [editingTag, setEditingTag] = useState<string | null>(null)
  const [projectError, setProjectError] = useState('')
  const [tagError, setTagError] = useState('')

  const activeProject = projects.find((project) => project.id === selectedProjectId) ?? projects[0]
  const activeTasks = tasks.filter((task) => !task.deletedAt && task.projectId === activeProject?.id && task.status !== 'done')

  function createProject(event: React.FormEvent) {
    event.preventDefault()
    if (!projectName.trim()) {
      setProjectError('请输入项目名称')
      return
    }
    if (projectName.trim().length > 80) {
      setProjectError('项目名称不能超过 80 个字符')
      return
    }
    const created = onCreateProject(projectName, projectColor)
    if (created === false) {
      setProjectError('项目未能写入浏览器存储，名称已保留，请稍后重试。')
      return
    }
    setProjectName('')
    setProjectError('')
  }

  function createTag(event: React.FormEvent) {
    event.preventDefault()
    if (!tagName.trim()) {
      setTagError('请输入标签名称')
      return
    }
    if (tagName.trim().length > 30) {
      setTagError('标签名称不能超过 30 个字符')
      return
    }
    const created = onCreateTag(tagName, tagColor)
    if (created === false) {
      setTagError('标签未能写入浏览器存储，名称已保留，请稍后重试。')
      return
    }
    setTagName('')
    setTagError('')
  }

  return (
    <div className="browse-layout">
      <section className="browse-projects">
        <div className="section-heading">
          <div><span className="eyebrow">组织事务</span><h2>项目</h2></div>
        </div>
        <div className="project-grid">
          {projects.map((project) => {
            const counts = countProjectTasks(tasks.filter((task) => !task.deletedAt), project)
            return (
              <div className={`project-card${activeProject?.id === project.id ? ' active' : ''}`} key={project.id}>
                <button className="project-card-main" onClick={() => onSelectProject(project.id)}>
                  <span className="large-project-dot" style={{ background: project.color }} />
                  <span><strong>{project.name}</strong><small>{counts.open} 个待办 · {counts.done} 个完成</small></span>
                  <ArrowRight size={17} />
                </button>
                <button className="icon-button compact project-edit" onClick={() => setEditingProject(editingProject === project.id ? null : project.id)} aria-label={`编辑项目 ${project.name}`}>
                  <Pencil size={14} />
                </button>
                {editingProject === project.id && (
                  <div className="inline-editor">
                    <label><span className="sr-only">项目名称</span><input defaultValue={project.name} onBlur={(event) => {
                      if (!event.target.value.trim()) return
                      if (onUpdateProject(project.id, { name: event.target.value.trim().slice(0, 80) }) === false) {
                        setProjectError('项目名称未能写入浏览器存储，请稍后重试。')
                      }
                    }} /></label>
                    <div className="color-row">
                      {COLORS.map((color) => <button key={color} type="button" className={project.color === color ? 'selected' : ''} style={{ background: color }} onClick={() => {
                        if (onUpdateProject(project.id, { color }) === false) setProjectError('项目颜色未能写入浏览器存储，请稍后重试。')
                      }} aria-label={`选择颜色 ${color}`} />)}
                    </div>
                    <div className="inline-editor-actions">
                      <button type="button" className="text-button danger" onClick={() => {
                        const removed = onRemoveProject(project.id)
                        if (removed === false) {
                          setProjectError('项目未能删除，请稍后重试。')
                          return
                        }
                        setEditingProject(null)
                      }}><Trash2 size={14} />删除</button>
                      <button type="button" className="text-button" onClick={() => setEditingProject(null)}>完成</button>
                    </div>
                  </div>
                )}
              </div>
            )
          })}
        </div>
        <form className="inline-create-card" onSubmit={createProject}>
          <Folder size={18} />
          <input value={projectName} onChange={(event) => { setProjectName(event.target.value); setProjectError('') }} placeholder="新项目名称" maxLength={80} aria-label="新项目名称" />
          <div className="color-row compact">
            {COLORS.map((color) => <button key={color} type="button" className={projectColor === color ? 'selected' : ''} style={{ background: color }} onClick={() => setProjectColor(color)} aria-label={`选择项目颜色 ${color}`} />)}
          </div>
          <button className="button button-outline compact-button" type="submit"><Plus size={15} />创建</button>
        </form>
        {projectError && <p className="form-error" role="alert">{projectError}</p>}
      </section>

      <section className="active-project-panel">
        {activeProject ? (
          <>
            <div className="project-detail-header">
              <div>
                <span className="eyebrow">项目任务</span>
                <h2><span className="project-title-dot" style={{ background: activeProject.color }} />{activeProject.name}</h2>
              </div>
              <span className="open-count">{activeTasks.length} 项待完成</span>
            </div>
            <TaskList
              tasks={activeTasks}
              projects={projects}
              tags={tags}
              today={today}
              selectedId={selectedTaskId}
              groupBy={groupBy}
              emptyTitle="这个项目还很清爽"
              emptyBody="在快速录入中选择此项目，或为现有任务调整项目。"
              onSelect={onSelectTask}
              onOpen={onOpenTask}
              onToggle={onToggleTask}
            />
          </>
        ) : (
          <div className="empty-state"><Folder size={26} /><h3>还没有项目</h3><p>先创建项目，再按工作、学习或个人生活组织任务。</p></div>
        )}
      </section>

      <section className="tags-panel">
        <div className="section-heading">
          <div><span className="eyebrow">横向分类</span><h2>标签</h2></div>
        </div>
        <p className="section-intro">标签适合跨项目标记场景，例如电话、外出或深度工作。</p>
        <div className="tag-manage-list">
          {tags.map((tag) => (
            <div className="tag-manage-row" key={tag.id}>
              <span className="tag-dot large" style={{ background: tag.color }} />
              {editingTag === tag.id ? (
                <>
                  <input defaultValue={tag.name} maxLength={30} aria-label="标签名称" onBlur={(event) => {
                    if (!event.target.value.trim()) return
                    if (onUpdateTag(tag.id, { name: event.target.value.trim() }) === false) {
                      setTagError('标签名称未能写入浏览器存储，请稍后重试。')
                    }
                  }} />
                  <div className="color-row compact">
                    {COLORS.map((color) => <button key={color} type="button" className={tag.color === color ? 'selected' : ''} style={{ background: color }} onClick={() => {
                      if (onUpdateTag(tag.id, { color }) === false) setTagError('标签颜色未能写入浏览器存储，请稍后重试。')
                    }} aria-label={`选择标签颜色 ${color}`} />)}
                  </div>
                  <button className="icon-button compact" onClick={() => setEditingTag(null)} aria-label="完成编辑"><X size={14} /></button>
                </>
              ) : (
                <>
                  <strong>{tag.name}</strong>
                  <span className="muted small">{tasks.filter((task) => task.tagIds.includes(tag.id)).length} 个任务</span>
                  <button className="icon-button compact" onClick={() => setEditingTag(tag.id)} aria-label={`编辑标签 ${tag.name}`}><Pencil size={14} /></button>
                  <button className="icon-button compact" onClick={() => {
                    if (onRemoveTag(tag.id) === false) setTagError('标签未能删除，请稍后重试。')
                  }} aria-label={`删除标签 ${tag.name}`}><Trash2 size={14} /></button>
                </>
              )}
            </div>
          ))}
        </div>
        <form className="inline-create-card" onSubmit={createTag}>
          <TagIcon size={17} />
          <input value={tagName} onChange={(event) => { setTagName(event.target.value); setTagError('') }} placeholder="新标签名称" maxLength={30} aria-label="新标签名称" />
          <div className="color-row compact">
            {COLORS.map((color) => <button key={color} type="button" className={tagColor === color ? 'selected' : ''} style={{ background: color }} onClick={() => setTagColor(color)} aria-label={`选择标签颜色 ${color}`} />)}
          </div>
          <button className="button button-outline compact-button" type="submit"><Plus size={15} />创建</button>
        </form>
        {tagError && <p className="form-error" role="alert">{tagError}</p>}
      </section>
    </div>
  )
}
