import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowDownUp,
  CalendarDays,
  Check,
  ChevronDown,
  Filter,
  FolderKanban,
  Search,
  SlidersHorizontal,
  Sparkles,
  X,
} from 'lucide-react'
import type { NewTaskInput, Priority, TaskDraft, TaskSaveResult, ViewName } from './types'
import { useTaskStore, type UndoAction } from './useTaskStore'
import { formatDate, formatRelativeDate, toDateKey } from './lib/date'
import {
  belongsToToday,
  filterTasks,
  groupTasksByDate,
  isInbox,
  isTaskOverdue,
  isUpcoming,
  sortTasks,
} from './lib/tasks'
import { DesktopSidebar, MobileNavigation } from './components/Navigation'
import { QuickAdd } from './components/QuickAdd'
import { TaskList, type GroupMode } from './components/TaskList'
import { TaskDetail } from './components/TaskDetail'
import { SearchDialog } from './components/SearchDialog'
import { ManageView } from './components/ManageView'
import { StatsView } from './components/StatsView'
import { SettingsView } from './components/SettingsView'

const VIEW_TITLES: Record<ViewName, string> = {
  today: '今日',
  upcoming: '即将到来',
  inbox: '收件箱',
  completed: '已完成',
  projects: '项目和标签',
  stats: '统计',
  settings: '设置',
}

function App() {
  const store = useTaskStore()
  const { data } = store
  const [today, setToday] = useState(() => toDateKey(new Date()))
  const [view, setView] = useState<ViewName>('today')
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null)
  const [detailTaskId, setDetailTaskId] = useState<string | null>(null)
  const [searchOpen, setSearchOpen] = useState(false)
  const [quickFocusToken, setQuickFocusToken] = useState(0)
  const [mobileMoreOpen, setMobileMoreOpen] = useState(false)
  const [showTodayDone, setShowTodayDone] = useState(false)
  const [groupBy, setGroupBy] = useState<GroupMode>('none')
  const [filterProject, setFilterProject] = useState('')
  const [filterTag, setFilterTag] = useState('')
  const [filterPriority, setFilterPriority] = useState<'' | Priority>('')
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [toast, setToast] = useState<UndoAction | null>(null)
  const toastTimer = useRef<number | null>(null)

  useEffect(() => {
    const interval = window.setInterval(() => setToday(toDateKey(new Date())), 60_000)
    return () => window.clearInterval(interval)
  }, [])

  useEffect(() => () => {
    if (toastTimer.current) window.clearTimeout(toastTimer.current)
  }, [])

  const liveTasks = data.tasks.filter((task) => !task.deletedAt)
  const openTasks = liveTasks.filter((task) => task.status !== 'done')
  const inboxCount = liveTasks.filter((task) => isInbox(task, today)).length
  const activeProject = data.projects.find((project) => project.id === data.selectedProjectId)

  const filteredTasks = useMemo(() => filterTasks(
    liveTasks,
    {
      projectId: filterProject || null,
      tagId: filterTag || null,
      priority: filterPriority || null,
    },
  ), [liveTasks, filterProject, filterTag, filterPriority])

  const todayTasks = sortTasks(filteredTasks.filter((task) => belongsToToday(task, today)), today)
  const upcomingTasks = sortTasks(filteredTasks.filter((task) => isUpcoming(task, today)), today)
  const inboxTasks = sortTasks(filteredTasks.filter((task) => isInbox(task, today)), today)
  const completedTasks = [...filteredTasks]
    .filter((task) => task.status === 'done')
    .sort((left, right) => (right.completedAt ?? '').localeCompare(left.completedAt ?? ''))

  const currentTasks = useMemo(() => {
    if (view === 'today') return todayTasks
    if (view === 'upcoming') return upcomingTasks
    if (view === 'inbox') return inboxTasks
    if (view === 'completed') return completedTasks
    if (view === 'projects') {
      return sortTasks(liveTasks.filter((task) => task.status !== 'done' && task.projectId === (activeProject?.id ?? data.projects[0]?.id)), today)
    }
    return []
  }, [view, todayTasks, upcomingTasks, inboxTasks, completedTasks, liveTasks, activeProject, data.projects, today])

  useEffect(() => {
    if (selectedTaskId && !currentTasks.some((task) => task.id === selectedTaskId)) {
      setSelectedTaskId(null)
    }
  }, [currentTasks, selectedTaskId])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement
      const isTyping = ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) || target.isContentEditable
      const isButtonLike = Boolean(target.closest('button, a, [role="button"]'))
      if (event.key === 'Escape') {
        if (searchOpen) {
          setSearchOpen(false)
          return
        }
        if (detailTaskId) {
          setDetailTaskId(null)
          return
        }
        if (mobileMoreOpen) {
          setMobileMoreOpen(false)
          return
        }
        if (filtersOpen) setFiltersOpen(false)
        return
      }
      if (isTyping || event.metaKey || event.ctrlKey || event.altKey) return
      if ((event.key === 'Enter' || event.code === 'Space') && isButtonLike) return
      if (event.key.toLowerCase() === 'n') {
        event.preventDefault()
        setQuickFocusToken((token) => token + 1)
        setView((current) => current === 'completed' || current === 'settings' || current === 'stats' || current === 'projects' ? 'today' : current)
      }
      if (event.key === '/') {
        event.preventDefault()
        setSearchOpen(true)
      }
      if (detailTaskId || searchOpen || currentTasks.length === 0) return
      if (event.key.toLowerCase() === 'j' || event.key.toLowerCase() === 'k') {
        event.preventDefault()
        const currentIndex = currentTasks.findIndex((task) => task.id === selectedTaskId)
        const direction = event.key.toLowerCase() === 'j' ? 1 : -1
        const nextIndex = currentIndex < 0 ? 0 : Math.min(Math.max(currentIndex + direction, 0), currentTasks.length - 1)
        setSelectedTaskId(currentTasks[nextIndex].id)
      }
      if (event.key === 'Enter' && selectedTaskId) {
        event.preventDefault()
        setDetailTaskId(selectedTaskId)
      }
      if (event.code === 'Space' && selectedTaskId) {
        event.preventDefault()
        handleToggle(selectedTaskId)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  })

  function showToast(action: UndoAction) {
    if (toastTimer.current) window.clearTimeout(toastTimer.current)
    setToast(action)
    toastTimer.current = window.setTimeout(() => setToast(null), 6500)
  }

  function navigate(nextView: ViewName) {
    setView(nextView)
    setDetailTaskId(null)
    setMobileMoreOpen(false)
  }

  function openProject(id: string) {
    store.setSelectedProject(id)
    setView('projects')
    setDetailTaskId(null)
  }

  function handleAdd(input: NewTaskInput): boolean {
    const created = store.addTask(input)
    if (!created) return false
    const destination = input.date
      ? input.date === today ? '今日' : '即将到来'
      : '收件箱'
    showToast({ message: `任务已添加到${destination}`, run: () => true })
    return true
  }

  function handleToggle(id: string): boolean {
    const undo = store.toggleTask(id)
    if (!undo) return false
    showToast(undo)
    return true
  }

  function handleDelete(id: string): boolean {
    const undo = store.deleteTask(id)
    if (!undo) return false
    setDetailTaskId(null)
    showToast(undo)
    return true
  }

  function handleDraftSave(id: string, draft: TaskDraft, baseVersion: number): TaskSaveResult {
    const result = store.updateTaskFromDraft(id, draft, baseVersion)
    if (result.status === 'success') {
      showToast({ message: `“${draft.title.trim() || result.task.title}”已保存`, run: () => true })
    }
    return result
  }

  function undoToast() {
    if (!toast) return
    if (!toast.run()) return
    setToast(null)
  }

  function handleCreateProject(name: string, color: string): boolean {
    const project = store.addProject(name, color)
    if (!project) return false
    store.setSelectedProject(project.id)
    return true
  }

  function handleCreateTag(name: string, color: string): boolean {
    return store.addTag(name, color) !== null
  }

  const hasActiveFilters = Boolean(filterProject || filterTag || filterPriority)
  const filtersVisible = ['today', 'upcoming', 'inbox', 'completed'].includes(view)
  const detailTask = data.tasks.find((task) => task.id === detailTaskId && !task.deletedAt)
  const completedToday = liveTasks.filter((task) => task.status === 'done' && task.completedAt && toDateKey(new Date(task.completedAt)) === today)
  const overdueCount = todayTasks.filter((task) => isTaskOverdue(task, today)).length
  const dueTodayCount = todayTasks.filter((task) => !isTaskOverdue(task, today)).length

  let content: React.ReactNode
  if (view === 'projects') {
    content = (
      <ManageView
        projects={data.projects}
        tags={data.tags}
        tasks={data.tasks}
        today={today}
        selectedProjectId={data.selectedProjectId}
        selectedTaskId={selectedTaskId}
        groupBy={groupBy}
        onSelectProject={store.setSelectedProject}
        onCreateProject={handleCreateProject}
        onUpdateProject={store.updateProject}
        onRemoveProject={store.removeProject}
        onCreateTag={handleCreateTag}
        onUpdateTag={store.updateTag}
        onRemoveTag={store.removeTag}
        onSelectTask={setSelectedTaskId}
        onOpenTask={setDetailTaskId}
        onToggleTask={handleToggle}
      />
    )
  } else if (view === 'stats') {
    content = <StatsView tasks={data.tasks} projects={data.projects} today={today} />
  } else if (view === 'settings') {
    content = (
      <SettingsView
        data={data}
        tasks={data.tasks}
        today={today}
        onTheme={store.setTheme}
        onNotifications={store.setNotifications}
        onImport={store.importData}
        onRestore={store.restoreTask}
        onClearRecycle={store.clearRecycleBin}
      />
    )
  } else {
    content = (
      <>
        {view === 'today' && (
          <div className="today-summary-row">
            <div className="mini-stat"><strong>{dueTodayCount}</strong><span>今天到期</span></div>
            <div className="mini-stat alert"><strong>{overdueCount}</strong><span>已经逾期</span></div>
            <div className="summary-quote"><Sparkles size={17} /><span>先完成最重要的一件事，再决定下一步。</span></div>
          </div>
        )}

        <QuickAdd
          projects={data.projects}
          tags={data.tags}
          defaultProjectId={null}
          focusToken={quickFocusToken}
          onAdd={handleAdd}
        />

        {!data.onboardingDismissed && liveTasks.some((task) => task.isSample) && (
          <div className="onboarding-note">
            <div><span className="onboarding-mark">✦</span><span><strong>这是一份可以立即开始的示例清单</strong><small>直接编辑或完成它们，也可以清空后从自己的第一件事开始。</small></span></div>
            <div><button className="text-button" onClick={store.removeSamples}>清空示例</button><button className="icon-button compact" onClick={store.dismissOnboarding} aria-label="保留示例并关闭提示"><X size={16} /></button></div>
          </div>
        )}

        {filtersVisible && (
          <div className={`filter-bar${filtersOpen ? ' open' : ''}`}>
            <button className="filter-toggle" onClick={() => setFiltersOpen((open) => !open)} aria-expanded={filtersOpen}>
              <SlidersHorizontal size={16} />筛选与分组
              {hasActiveFilters && <span className="active-filter-dot" />}
              <ChevronDown size={14} />
            </button>
            <span className="list-total">{view === 'completed' ? completedTasks.length : currentTasks.length} 项</span>
            <div className="filter-actions">
              <label>
                <span className="sr-only">分组方式</span>
                <ArrowDownUp size={14} />
                <select value={groupBy} onChange={(event) => setGroupBy(event.target.value as GroupMode)}>
                  <option value="none">智能排序</option>
                  <option value="priority">按优先级</option>
                  <option value="project">按项目</option>
                </select>
              </label>
              <label>
                <Filter size={14} />
                <select value={filterProject} onChange={(event) => setFilterProject(event.target.value)} aria-label="按项目筛选">
                  <option value="">全部项目</option>
                  <option value="__inbox__">未归类</option>
                  {data.projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}
                </select>
              </label>
              <label>
                <select value={filterTag} onChange={(event) => setFilterTag(event.target.value)} aria-label="按标签筛选">
                  <option value="">全部标签</option>
                  {data.tags.map((tag) => <option key={tag.id} value={tag.id}>{tag.name}</option>)}
                </select>
              </label>
              <label>
                <select value={filterPriority} onChange={(event) => setFilterPriority(event.target.value as '' | Priority)} aria-label="按优先级筛选">
                  <option value="">全部优先级</option>
                  <option value="high">高优先级</option>
                  <option value="medium">中优先级</option>
                  <option value="low">低优先级</option>
                  <option value="none">无优先级</option>
                </select>
              </label>
              {hasActiveFilters && (
                <button className="clear-filters" onClick={() => { setFilterProject(''); setFilterTag(''); setFilterPriority('') }}>清除筛选</button>
              )}
            </div>
          </div>
        )}

        {view === 'today' && (
          <>
            <TaskList
              tasks={todayTasks}
              projects={data.projects}
              tags={data.tags}
              today={today}
              selectedId={selectedTaskId}
              groupBy={groupBy}
              emptyTitle="今天已经可以收工了"
              emptyBody="没有逾期或今日安排。也可以从收件箱挑一件事加入今天。"
              onSelect={setSelectedTaskId}
              onOpen={setDetailTaskId}
              onToggle={handleToggle}
              onCreate={() => setQuickFocusToken((token) => token + 1)}
            />
            {completedToday.length > 0 && (
              <section className="completed-fold">
                <button onClick={() => setShowTodayDone((shown) => !shown)} aria-expanded={showTodayDone}>
                  <Check size={16} /><span>今天已完成 {completedToday.length} 项</span><ChevronDown size={15} />
                </button>
                {showTodayDone && (
                  <TaskList tasks={completedToday} projects={data.projects} tags={data.tags} today={today} selectedId={selectedTaskId} onSelect={setSelectedTaskId} onOpen={setDetailTaskId} onToggle={handleToggle} />
                )}
              </section>
            )}
          </>
        )}

        {view === 'upcoming' && (
          upcomingTasks.length ? (
            <div className="date-groups">
              {groupTasksByDate(upcomingTasks, today).map(([date, tasks]) => (
                <section className="upcoming-group" key={date}>
                  <div className="date-heading">
                    <div><strong>{formatRelativeDate(date, today)}</strong><span>{formatDate(date, 'long')}</span></div>
                    <span>{tasks.length} 项</span>
                  </div>
                  <TaskList tasks={tasks} projects={data.projects} tags={data.tags} today={today} selectedId={selectedTaskId} groupBy={groupBy} onSelect={setSelectedTaskId} onOpen={setDetailTaskId} onToggle={handleToggle} />
                </section>
              ))}
            </div>
          ) : (
            <TaskList tasks={[]} projects={data.projects} tags={data.tags} today={today} selectedId={selectedTaskId} emptyTitle="未来几天没有安排" emptyBody="给任务设置日期后，它会按天出现在这里。" onSelect={setSelectedTaskId} onOpen={setDetailTaskId} onToggle={handleToggle} onCreate={() => setQuickFocusToken((token) => token + 1)} />
          )
        )}

        {view === 'inbox' && (
          <TaskList
            tasks={inboxTasks}
            projects={data.projects}
            tags={data.tags}
            today={today}
            selectedId={selectedTaskId}
            groupBy={groupBy}
            emptyTitle="收件箱已经清空"
            emptyBody="新的想法可以随时记在上方，之后再决定日期与项目。"
            onSelect={setSelectedTaskId}
            onOpen={setDetailTaskId}
            onToggle={handleToggle}
            onCreate={() => setQuickFocusToken((token) => token + 1)}
          />
        )}

        {view === 'completed' && (
          <TaskList
            tasks={completedTasks}
            projects={data.projects}
            tags={data.tags}
            today={today}
            selectedId={selectedTaskId}
            groupBy={groupBy}
            emptyTitle={hasActiveFilters ? '没有匹配的已完成任务' : '还没有完成记录'}
            emptyBody={hasActiveFilters ? '清除筛选条件后再试一次。' : '完成一项任务后，它会保存在这里供回顾或恢复。'}
            onSelect={setSelectedTaskId}
            onOpen={setDetailTaskId}
            onToggle={handleToggle}
          />
        )}
      </>
    )
  }

  const navProps = {
    view,
    projects: data.projects,
    selectedProjectId: data.selectedProjectId,
    openTasks: openTasks.length,
    inboxTasks: inboxCount,
    mobileMoreOpen,
    onNavigate: navigate,
    onProject: openProject,
    onSearch: () => setSearchOpen(true),
    onMobileMore: setMobileMoreOpen,
  }

  return (
    <div className="app-shell">
      <DesktopSidebar {...navProps} />
      <div className="main-shell">
        <header className="topbar">
          <div className="mobile-brand">
            <div className="brand-mark small"><span /><span /><span /></div>
            <strong>待序</strong>
          </div>
          <div className="page-heading">
            <div>
              <span className="eyebrow">{view === 'projects' && activeProject ? '项目 / ' + activeProject.name : '个人工作区'}</span>
              <h1>{view === 'projects' && activeProject ? activeProject.name : VIEW_TITLES[view]}</h1>
            </div>
            {view === 'today' && <p>{formatDate(today, 'long')}</p>}
          </div>
          <div className="topbar-actions">
            <button className="top-search" onClick={() => setSearchOpen(true)}><Search size={17} /><span>搜索</span><kbd>/</kbd></button>
            <button className="new-task-button" onClick={() => { setView('today'); setQuickFocusToken((token) => token + 1) }}><span>+</span>新建任务</button>
            <button className="mobile-search-button icon-button" onClick={() => setSearchOpen(true)} aria-label="搜索任务"><Search size={20} /></button>
          </div>
        </header>

        <main className="main-content">
          {store.recoveryNotice && (
            <div className="recovery-banner" role="alert">
              <span><strong>本地数据无法读取，已安全载入示例状态</strong><small>原始内容已隔离保存，示例状态不会覆盖损坏备份。</small></span>
              <div className="recovery-actions">
                <button className="text-button" onClick={() => {
                  const raw = store.recoveryRaw ?? localStorage.getItem('personal-tasks:recovery:raw')
                  if (!raw) return
                  const url = URL.createObjectURL(new Blob([raw], { type: 'application/json' }))
                  const anchor = document.createElement('a')
                  anchor.href = url
                  anchor.download = `personal-tasks-recovery-${today}.json`
                  anchor.click()
                  URL.revokeObjectURL(url)
                }}>导出原始数据</button>
                <button className="text-button danger" onClick={store.dismissRecovery}>清除损坏备份</button>
              </div>
            </div>
          )}
          {store.storageError && <div className="recovery-banner storage-error" role="alert"><span><strong>本地保存失败</strong><small>{store.storageError}</small></span></div>}
          {store.remoteNotice && <div className="remote-notice" role="status">{store.remoteNotice}</div>}
          {store.reminderNotices.length > 0 && (
            <section className="reminder-center" aria-label="站内提醒">
              {store.reminderNotices.map((notice) => (
                <div key={notice.id} className={`reminder-banner${notice.late ? ' late' : ''}`} role="alert">
                  <span>
                    <strong>{notice.late ? '过期提醒汇总' : '站内提醒'}</strong>
                    <small>{notice.message}</small>
                  </span>
                  <div className="reminder-actions">
                    <button className="text-button" onClick={() => setDetailTaskId(notice.taskId)}>查看任务</button>
                    <button className="text-button" onClick={() => store.dismissReminderNotice(notice.id)}>知道了</button>
                  </div>
                </div>
              ))}
            </section>
          )}
          {(data.taskConflicts ?? []).length > 0 && (
            <section className="conflict-center" aria-label="任务冲突">
              {(data.taskConflicts ?? []).map((conflict) => (
                <div className="conflict-banner" role="alert" key={conflict.taskId}>
                  <span>
                    <strong>任务冲突：{conflict.local.title || conflict.remote.title}</strong>
                    <small>另一个标签页同时修改了此任务。请选择要保留的版本，未选择前不会静默覆盖你的修改。</small>
                  </span>
                  <div className="conflict-actions">
                    <button className="text-button" onClick={() => store.resolveTaskConflict(conflict.taskId, 'local')}>保留本地版本</button>
                    <button className="text-button" onClick={() => store.resolveTaskConflict(conflict.taskId, 'remote')}>采用远端版本</button>
                  </div>
                </div>
              ))}
            </section>
          )}
          {content}
          <footer className="app-footer">
            <span>待序 · 本地优先</span>
            <span><FolderKanban size={13} /> {data.projects.length} 个项目</span>
            <span><CalendarDays size={13} /> 自动保存至浏览器</span>
          </footer>
        </main>
      </div>

      <MobileNavigation {...navProps} />

      {detailTask && (
        <TaskDetail
          key={detailTask.id}
          task={detailTask}
          projects={data.projects}
          tags={data.tags}
          onClose={() => setDetailTaskId(null)}
          onSave={(draft, baseVersion) => handleDraftSave(detailTask.id, draft, baseVersion)}
          onToggle={() => handleToggle(detailTask.id)}
          onDelete={() => handleDelete(detailTask.id)}
          onAddSubtask={(title) => store.addSubtask(detailTask.id, title)}
          onToggleSubtask={(id) => store.toggleSubtask(detailTask.id, id)}
          onRemoveSubtask={(id) => store.removeSubtask(detailTask.id, id)}
        />
      )}

      <SearchDialog
        open={searchOpen}
        tasks={data.tasks}
        projects={data.projects}
        tags={data.tags}
        today={today}
        onClose={() => setSearchOpen(false)}
        onOpenTask={(id) => {
          setSearchOpen(false)
          setDetailTaskId(id)
        }}
      />

      {toast && (
        <div className="toast" role="status">
          <span><Check size={16} />{toast.message}</span>
          <button onClick={undoToast}>撤销</button>
          <button className="toast-close" onClick={() => setToast(null)} aria-label="关闭提示"><X size={16} /></button>
        </div>
      )}
    </div>
  )
}

export default App
