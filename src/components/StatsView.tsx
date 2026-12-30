import { AlertTriangle, CheckCircle2, CircleDot, FolderKanban } from 'lucide-react'
import type { Project, Task } from '../types'
import { isTaskOverdue, trendForLastDays } from '../lib/tasks'
import { formatDate, toDateKey } from '../lib/date'

interface StatsViewProps {
  tasks: Task[]
  projects: Project[]
  today: string
}

export function StatsView({ tasks, projects, today }: StatsViewProps) {
  const activeTasks = tasks.filter((task) => !task.deletedAt)
  const open = activeTasks.filter((task) => task.status !== 'done')
  const completedToday = activeTasks.filter((task) => task.status === 'done' && Boolean(task.completedAt) && toDateKey(new Date(task.completedAt as string)) === today).length
  const dueToday = open.filter((task) => task.dueDate === today || task.startDate === today).length
  const progress = completedToday + dueToday ? Math.round((completedToday / (completedToday + dueToday)) * 100) : 0
  const overdue = open.filter((task) => isTaskOverdue(task, today)).length
  const trend = trendForLastDays(activeTasks, today)
  const trendMax = Math.max(...trend.map((item) => item.count), 1)
  const projectStats = projects.map((project) => ({
    project,
    count: open.filter((task) => task.projectId === project.id).length,
  })).sort((left, right) => right.count - left.count)
  const inboxCount = open.filter((task) => !task.projectId).length
  const maxProjectCount = Math.max(...projectStats.map((item) => item.count), inboxCount, 1)

  return (
    <div className="stats-layout">
      <div className="metric-grid">
        <article className="metric-card feature-metric">
          <span className="metric-icon"><CheckCircle2 size={20} /></span>
          <p>今日进度</p>
          <strong>{progress}<small>%</small></strong>
          <div className="metric-progress"><span style={{ width: `${progress}%` }} /></div>
          <small>今天完成 {completedToday} 项</small>
        </article>
        <article className="metric-card">
          <span className="metric-icon"><CircleDot size={20} /></span>
          <p>未完成</p>
          <strong>{open.length}</strong>
          <small>所有项目与收件箱</small>
        </article>
        <article className={`metric-card${overdue ? ' metric-alert' : ''}`}>
          <span className="metric-icon"><AlertTriangle size={20} /></span>
          <p>已逾期</p>
          <strong>{overdue}</strong>
          <small>{overdue ? '需要重新安排' : '目前没有逾期事项'}</small>
        </article>
        <article className="metric-card">
          <span className="metric-icon"><FolderKanban size={20} /></span>
          <p>活跃项目</p>
          <strong>{projects.length}</strong>
          <small>{inboxCount} 项尚未归类</small>
        </article>
      </div>

      <div className="charts-grid">
        <section className="chart-card trend-card">
          <div className="chart-heading"><div><span className="eyebrow">最近 7 天</span><h2>完成趋势</h2></div><span>{trend.reduce((sum, item) => sum + item.count, 0)} 项完成</span></div>
          <div className="bar-chart" aria-label="最近 7 天任务完成趋势">
            {trend.map((item) => (
              <div className="bar-column" key={item.date}>
                <span className="bar-value">{item.count || ''}</span>
                <div className="bar-track"><span style={{ height: `${Math.max((item.count / trendMax) * 100, item.count ? 12 : 3)}%` }} /></div>
                <span className="bar-label">{formatDate(item.date)}</span>
              </div>
            ))}
          </div>
        </section>

        <section className="chart-card">
          <div className="chart-heading"><div><span className="eyebrow">当前积压</span><h2>项目分布</h2></div></div>
          <div className="project-bars">
            {projectStats.map(({ project, count }) => (
              <div className="project-bar-row" key={project.id}>
                <div><span className="project-dot" style={{ background: project.color }} /><span>{project.name}</span><strong>{count}</strong></div>
                <div className="thin-bar"><span style={{ width: `${(count / maxProjectCount) * 100}%`, background: project.color }} /></div>
              </div>
            ))}
            <div className="project-bar-row">
              <div><span className="project-dot inbox-dot" /><span>收件箱</span><strong>{inboxCount}</strong></div>
              <div className="thin-bar"><span style={{ width: `${(inboxCount / maxProjectCount) * 100}%` }} /></div>
            </div>
          </div>
        </section>
      </div>
      <p className="stats-note">统计用于识别积压，不记录分数，也不计算连续打卡。</p>
    </div>
  )
}
