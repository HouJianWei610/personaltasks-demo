import { useRef, useState } from 'react'
import {
  Bell,
  BellOff,
  Download,
  Keyboard,
  Moon,
  RotateCcw,
  Sun,
  Trash2,
  Upload,
} from 'lucide-react'
import type { AppData, ImportResult, Theme, Task } from '../types'
import { formatDate, toDateKey } from '../lib/date'

interface SettingsViewProps {
  data: AppData
  tasks: Task[]
  today: string
  onTheme: (theme: Theme) => boolean | void
  onNotifications: (enabled: boolean) => boolean | void
  onImport: (raw: string) => ImportResult
  onRestore: (id: string) => boolean | void
  onClearRecycle: () => boolean | void
}

export function SettingsView({ data, tasks, today, onTheme, onNotifications, onImport, onRestore, onClearRecycle }: SettingsViewProps) {
  const fileRef = useRef<HTMLInputElement>(null)
  const [appearanceStatus, setAppearanceStatus] = useState('')
  const [notificationStatus, setNotificationStatus] = useState('')
  const [importStatus, setImportStatus] = useState('')
  const [recycleStatus, setRecycleStatus] = useState('')
  const notificationsSupported = typeof window !== 'undefined' && 'Notification' in window && window.isSecureContext
  const permission = notificationsSupported ? Notification.permission : 'unsupported'
  const effectiveEnabled = data.notificationsEnabled && permission === 'granted'
  const recycledTasks = tasks.filter((task) => task.deletedAt)

  async function toggleNotifications() {
    if (!notificationsSupported) {
      setNotificationStatus('当前浏览器不支持通知，或页面未运行在 localhost/HTTPS 安全环境。任务仍会在应用内显示。')
      return
    }
    if (data.notificationsEnabled && permission === 'denied') {
      setNotificationStatus('浏览器权限已被撤销。本应用保留开关注录，站内到期提醒仍会显示；重新允许站点通知后才会发送系统通知。')
      return
    }
    if (data.notificationsEnabled) {
      if (onNotifications(false) === false) {
        setNotificationStatus('关闭通知失败：未能写入浏览器存储，当前设置保持不变。')
        return
      }
      setNotificationStatus('浏览器通知已关闭。')
      return
    }
    if (Notification.permission === 'denied') {
      setNotificationStatus('通知权限已被浏览器阻止，请在站点设置中重新允许；站内到期提醒仍会正常显示。')
      return
    }
    try {
      const result = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission()
      if (result === 'granted') {
        if (onNotifications(true) === false) {
          setNotificationStatus('开启通知失败：未能写入浏览器存储，当前设置保持不变。')
          return
        }
        setNotificationStatus('通知已开启。系统会在浏览器允许时显示到期事项。')
      } else {
        setNotificationStatus(result === 'denied' ? '你拒绝了通知权限，可稍后在浏览器站点设置中更改。' : '通知权限尚未授予，请再次开启并允许浏览器提示。')
      }
    } catch {
      setNotificationStatus('无法请求通知权限，请检查浏览器站点设置。')
    }
  }

  function changeTheme(theme: Theme) {
    if (onTheme(theme) === false) {
      setAppearanceStatus('主题设置未能写入浏览器存储，当前主题保持不变。')
      return
    }
    setAppearanceStatus(theme === 'dark' ? '已切换为深色主题。' : '已切换为浅色主题。')
  }

  function exportData() {
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = `personal-tasks-${today}.json`
    anchor.click()
    URL.revokeObjectURL(url)
    setImportStatus('数据已导出为 JSON 文件。')
  }

  async function importFile(file: File | undefined) {
    if (!file) return
    try {
      const raw = await file.text()
      const result = onImport(raw)
      if (result.status === 'success') {
        setImportStatus(`已导入 ${result.taskCount} 个任务。`)
      } else if (result.status === 'invalid') {
        setImportStatus(`导入失败：${result.message}。当前数据保持不变。`)
      } else {
        setImportStatus('导入失败：写入浏览器存储失败，当前数据保持不变。')
      }
    } catch {
      setImportStatus('导入失败：无法读取文件。当前数据保持不变。')
    } finally {
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  return (
    <div className="settings-layout">
      <section className="settings-card">
        <div className="settings-card-heading"><div><span className="eyebrow">外观</span><h2>界面主题</h2></div><Sun size={20} /></div>
        <p className="settings-copy">选择更适合当前环境的阅读主题，设置会保存在浏览器中。</p>
        <div className="segmented-control theme-control">
          <button className={data.theme === 'light' ? 'active' : ''} onClick={() => changeTheme('light')}><Sun size={16} />浅色</button>
          <button className={data.theme === 'dark' ? 'active' : ''} onClick={() => changeTheme('dark')}><Moon size={16} />深色</button>
        </div>
        {appearanceStatus && <p className="inline-feedback" role="status">{appearanceStatus}</p>}
      </section>

      <section className="settings-card">
        <div className="settings-card-heading"><div><span className="eyebrow">提醒</span><h2>浏览器通知</h2></div>{effectiveEnabled ? <Bell size={20} /> : <BellOff size={20} />}</div>
        <p className="settings-copy">开启后，浏览器允许时可显示到期事项。权限状态不会影响应用内使用。</p>
        <div className="settings-status-row">
          <div className="notification-status">
            <span className={`status-indicator ${effectiveEnabled ? 'ok' : 'neutral'}`} />
            <span>
              <strong>{permission === 'denied' ? '浏览器权限已撤销' : permission === 'unsupported' ? '当前环境不支持通知' : effectiveEnabled ? '通知已开启' : '通知未开启'}</strong>
              <small>{!notificationsSupported ? '浏览器不支持通知' : permission === 'granted' ? '浏览器权限已允许' : permission === 'denied' ? '浏览器权限已阻止' : permission === 'default' ? '尚未请求权限' : '权限状态未知'}</small>
            </span>
          </div>
          <button className={`button ${effectiveEnabled ? 'button-outline' : 'button-ink'}`} onClick={toggleNotifications}>
            {permission === 'denied' && data.notificationsEnabled ? '检查权限' : effectiveEnabled ? '关闭通知' : '开启通知'}
          </button>
        </div>
        {notificationStatus && <p className="inline-feedback" role="status">{notificationStatus}</p>}
      </section>

      <section className="settings-card">
        <div className="settings-card-heading"><div><span className="eyebrow">数据</span><h2>导入与导出</h2></div><Download size={20} /></div>
        <p className="settings-copy">数据保存在当前浏览器。导出 JSON 可作为完整备份，导入会替换当前数据。</p>
        <div className="button-row">
          <button className="button button-outline" onClick={exportData}><Download size={16} />导出 JSON</button>
          <button className="button button-outline" onClick={() => fileRef.current?.click()}><Upload size={16} />导入 JSON</button>
          <input ref={fileRef} className="sr-only" type="file" accept="application/json,.json" onChange={(event) => void importFile(event.target.files?.[0])} aria-label="选择导入文件" />
        </div>
        {importStatus && <p className="inline-feedback" role="status">{importStatus}</p>}
      </section>

      <section className="settings-card">
        <div className="settings-card-heading"><div><span className="eyebrow">回收站</span><h2>近期删除</h2></div><Trash2 size={20} /></div>
        <p className="settings-copy">删除的任务会保留在此处，可恢复或永久清空。</p>
        {recycledTasks.length ? (
          <>
            <div className="recycle-list">
              {recycledTasks.map((task) => (
                <div className="recycle-row" key={task.id}>
                  <span><strong>{task.title}</strong><small>删除于 {formatDate(task.deletedAt ? toDateKey(new Date(task.deletedAt)) : null)}</small></span>
                  <button className="text-button" onClick={() => {
                    if (onRestore(task.id) === false) {
                      setRecycleStatus('恢复失败：未能写入浏览器存储，任务仍在回收站。')
                      return
                    }
                    setRecycleStatus('任务已从回收站恢复。')
                  }}><RotateCcw size={15} />恢复</button>
                </div>
              ))}
            </div>
            <button className="text-button danger clear-recycle" onClick={() => {
              if (!window.confirm(`永久清空回收站中的 ${recycledTasks.length} 项？此操作无法撤销。`)) return
              if (onClearRecycle() === false) {
                setRecycleStatus('清空失败：未能写入浏览器存储，回收站内容已保留。')
                return
              }
              setRecycleStatus('回收站已清空。')
            }}><Trash2 size={15} />清空回收站</button>
          </>
        ) : <p className="empty-inline">回收站为空。</p>}
        {recycleStatus && <p className="inline-feedback" role="status">{recycleStatus}</p>}
      </section>

      <section className="settings-card shortcuts-card">
        <div className="settings-card-heading"><div><span className="eyebrow">键盘操作</span><h2>快捷工作流</h2></div><Keyboard size={20} /></div>
        <div className="shortcut-grid">
          <span>新建任务<kbd>N</kbd></span>
          <span>打开搜索<kbd>/</kbd></span>
          <span>向下选择<kbd>J</kbd></span>
          <span>向上选择<kbd>K</kbd></span>
          <span>完成或取消完成<kbd>Space</kbd></span>
          <span>关闭详情<kbd>Esc</kbd></span>
        </div>
      </section>
    </div>
  )
}
