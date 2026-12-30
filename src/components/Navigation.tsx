import {
  CalendarRange,
  CheckCircle2,
  FolderKanban,
  Inbox,
  LayoutDashboard,
  MoreHorizontal,
  Search,
  Settings,
  SunMedium,
  X,
} from 'lucide-react'
import type { Project, ViewName } from '../types'

const NAV_ITEMS: Array<{ id: ViewName; label: string; icon: typeof SunMedium }> = [
  { id: 'today', label: '今日', icon: SunMedium },
  { id: 'upcoming', label: '即将到来', icon: CalendarRange },
  { id: 'inbox', label: '收件箱', icon: Inbox },
  { id: 'completed', label: '已完成', icon: CheckCircle2 },
]

interface NavigationProps {
  view: ViewName
  projects: Project[]
  selectedProjectId: string | null
  openTasks: number
  inboxTasks: number
  mobileMoreOpen: boolean
  onNavigate: (view: ViewName) => void
  onProject: (id: string) => void
  onSearch: () => void
  onMobileMore: (open: boolean) => void
}

export function DesktopSidebar({
  view,
  projects,
  selectedProjectId,
  openTasks,
  inboxTasks,
  onNavigate,
  onProject,
  onSearch,
}: NavigationProps) {
  return (
    <aside className="sidebar">
      <div className="brand">
        <div className="brand-mark"><span /><span /><span /></div>
        <div><strong>待序</strong><small>PERSONAL TASKS</small></div>
      </div>

      <button className="sidebar-search" onClick={onSearch}>
        <Search size={16} /><span>搜索任务</span><kbd>/</kbd>
      </button>

      <nav className="side-nav" aria-label="主要导航">
        <span className="nav-label">工作区</span>
        {NAV_ITEMS.map(({ id, label, icon: Icon }) => (
          <button key={id} className={view === id ? 'active' : ''} onClick={() => onNavigate(id)}>
            <Icon size={18} /><span>{label}</span>
            {id === 'inbox' && inboxTasks > 0 && <span className="nav-count">{inboxTasks}</span>}
          </button>
        ))}
        <span className="nav-label projects-label">项目</span>
        <button className={view === 'projects' && !selectedProjectId ? 'active' : ''} onClick={() => onNavigate('projects')}>
          <FolderKanban size={18} /><span>全部项目</span><span className="nav-count subtle">{openTasks}</span>
        </button>
        {projects.map((project) => (
          <button key={project.id} className={view === 'projects' && selectedProjectId === project.id ? 'active' : ''} onClick={() => onProject(project.id)}>
            <span className="nav-project-dot" style={{ background: project.color }} /><span>{project.name}</span>
          </button>
        ))}
      </nav>

      <div className="sidebar-bottom">
        <button className={view === 'stats' ? 'active' : ''} onClick={() => onNavigate('stats')}><LayoutDashboard size={18} /><span>统计</span></button>
        <button className={view === 'settings' ? 'active' : ''} onClick={() => onNavigate('settings')}><Settings size={18} /><span>设置</span></button>
        <div className="storage-note"><span className="storage-indicator" /><span><strong>保存在此浏览器</strong><small>本地数据已自动保存</small></span></div>
      </div>
    </aside>
  )
}

export function MobileNavigation(props: NavigationProps) {
  const { view, mobileMoreOpen, onNavigate, onSearch, onMobileMore } = props
  return (
    <>
      {mobileMoreOpen && (
        <div className="mobile-more-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && onMobileMore(false)}>
          <section className="mobile-more-sheet" role="dialog" aria-modal="true" aria-label="更多导航">
            <div className="sheet-heading"><div><span className="eyebrow">浏览</span><h2>更多</h2></div><button className="icon-button" onClick={() => onMobileMore(false)} aria-label="关闭导航"><X size={20} /></button></div>
            <div className="mobile-more-grid">
              <button onClick={() => { onNavigate('projects'); onMobileMore(false) }}><FolderKanban size={20} /><span>项目</span></button>
              <button onClick={() => { onNavigate('stats'); onMobileMore(false) }}><LayoutDashboard size={20} /><span>统计</span></button>
              <button onClick={() => { onNavigate('completed'); onMobileMore(false) }}><CheckCircle2 size={20} /><span>已完成</span></button>
              <button onClick={() => { onNavigate('settings'); onMobileMore(false) }}><Settings size={20} /><span>设置</span></button>
            </div>
            <div className="mobile-projects">
              <span className="nav-label">项目</span>
              {props.projects.map((project) => (
                <button key={project.id} onClick={() => { props.onProject(project.id); onMobileMore(false) }}>
                  <span className="project-dot" style={{ background: project.color }} />{project.name}
                </button>
              ))}
            </div>
            <button className="mobile-search-action" onClick={() => { onSearch(); onMobileMore(false) }}><Search size={18} />搜索全部任务</button>
          </section>
        </div>
      )}
      <nav className="mobile-nav" aria-label="移动端主导航">
        {NAV_ITEMS.slice(0, 3).map(({ id, label, icon: Icon }) => (
          <button key={id} className={view === id ? 'active' : ''} onClick={() => onNavigate(id)}><Icon size={20} /><span>{label}</span></button>
        ))}
        <button className={view === 'projects' ? 'active' : ''} onClick={() => onMobileMore(true)}><MoreHorizontal size={21} /><span>浏览</span></button>
      </nav>
    </>
  )
}
