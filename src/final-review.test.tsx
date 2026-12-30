import { act, render, screen, waitFor } from '@testing-library/react'
import { renderHook } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import { STORAGE_KEY } from './lib/storage'
import { useTaskStore } from './useTaskStore'
import type { AppData, Task } from './types'

const originalNotification = Object.getOwnPropertyDescriptor(window, 'Notification')
const originalSecureContext = Object.getOwnPropertyDescriptor(window, 'isSecureContext')
const originalCreateObjectURL = Object.getOwnPropertyDescriptor(URL, 'createObjectURL')
const originalRevokeObjectURL = Object.getOwnPropertyDescriptor(URL, 'revokeObjectURL')

function navButton(name: string) {
  return screen.getAllByRole('button', { name })[0]
}

function buildSeed(
  tasks: Task[],
  theme: AppData['theme'] = 'light',
  notificationsEnabled = false,
): AppData {
  return {
    schemaVersion: 1,
    tasks,
    projects: [],
    tags: [],
    theme,
    notificationsEnabled,
    onboardingDismissed: true,
    selectedProjectId: null,
    taskTombstones: [],
    projectTombstones: [],
    tagTombstones: [],
    taskConflicts: [],
  }
}

function restoreProperty(target: object, key: string, descriptor: PropertyDescriptor | undefined) {
  if (descriptor) {
    Object.defineProperty(target, key, descriptor)
  } else {
    delete (target as Record<string, unknown>)[key]
  }
}

afterEach(() => {
  vi.restoreAllMocks()
  restoreProperty(window, 'Notification', originalNotification)
  restoreProperty(window, 'isSecureContext', originalSecureContext)
  restoreProperty(URL, 'createObjectURL', originalCreateObjectURL)
  restoreProperty(URL, 'revokeObjectURL', originalRevokeObjectURL)
})

describe('settings write results and UI feedback', () => {
  it('returns booleans from settings mutations and keeps old settings when writes fail', () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(buildSeed([])))
    const { result } = renderHook(() => useTaskStore())
    const setItemSpy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota exceeded')
    })
    try {
      expect(result.current.setTheme('dark')).toBe(false)
      expect(result.current.setNotifications(true)).toBe(false)
      expect(result.current.setSelectedProject('missing')).toBe(false)
      expect(result.current.data.theme).toBe('light')
      expect(result.current.data.notificationsEnabled).toBe(false)
      expect(result.current.data.selectedProjectId).toBeNull()
    } finally {
      setItemSpy.mockRestore()
    }
    act(() => {
      expect(result.current.setTheme('dark')).toBe(true)
      expect(result.current.setNotifications(true)).toBe(true)
    })
    expect(result.current.data.theme).toBe('dark')
    expect(result.current.data.notificationsEnabled).toBe(true)
  })

  it('only shows notification and theme success after successful writes and keeps old settings on failure', async () => {
    const user = userEvent.setup()
    class MockNotification {
      static permission: NotificationPermission = 'default'
      static requestPermission = vi.fn(async () => {
        MockNotification.permission = 'granted'
        return 'granted' as NotificationPermission
      })
      constructor() {}
      close() {}
    }
    Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true, writable: true })
    Object.defineProperty(window, 'Notification', { value: MockNotification, configurable: true, writable: true })
    localStorage.setItem(STORAGE_KEY, JSON.stringify(buildSeed([], 'light', false)))
    render(<App />)
    await user.click(navButton('设置'))

    const failTheme = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota exceeded')
    })
    try {
      await user.click(screen.getByRole('button', { name: '深色' }))
      expect(await screen.findByText(/主题设置未能写入浏览器存储/)).toBeInTheDocument()
      expect((JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as AppData).theme).toBe('light')
    } finally {
      failTheme.mockRestore()
    }
    await user.click(screen.getByRole('button', { name: '深色' }))
    expect(await screen.findByText('已切换为深色主题。')).toBeInTheDocument()
    expect((JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as AppData).theme).toBe('dark')

    const failEnable = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota exceeded')
    })
    try {
      await user.click(screen.getByRole('button', { name: '开启通知' }))
      expect(await screen.findByText(/开启通知失败/)).toBeInTheDocument()
      expect((JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as AppData).notificationsEnabled).toBe(false)
    } finally {
      failEnable.mockRestore()
    }
    await user.click(screen.getByRole('button', { name: '开启通知' }))
    expect(await screen.findByText('通知已开启。系统会在浏览器允许时显示到期事项。')).toBeInTheDocument()
    expect((JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as AppData).notificationsEnabled).toBe(true)
    await waitFor(() => expect(screen.getByRole('button', { name: '关闭通知' })).toBeInTheDocument())

    const failDisable = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota exceeded')
    })
    try {
      await user.click(screen.getByRole('button', { name: '关闭通知' }))
      expect(await screen.findByText(/关闭通知失败/)).toBeInTheDocument()
      expect((JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as AppData).notificationsEnabled).toBe(true)
    } finally {
      failDisable.mockRestore()
    }
  })
})

describe('recovery export with storage quota failure', () => {
  it('keeps corrupted raw data exportable in memory when RECOVERY_KEY cannot be written', async () => {
    const user = userEvent.setup()
    const raw = '{"schemaVersion":1,"tasks":[{"id":"broken"}]}'
    localStorage.setItem(STORAGE_KEY, raw)
    const createObjectURLSpy = vi.fn<(blob: Blob) => string>(() => 'blob:memory-recovery')
    const revokeObjectURLSpy = vi.fn<(url: string) => void>()
    Object.defineProperty(URL, 'createObjectURL', { value: createObjectURLSpy, configurable: true, writable: true })
    Object.defineProperty(URL, 'revokeObjectURL', { value: revokeObjectURLSpy, configurable: true, writable: true })
    const anchorClickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined)
    const setItemSpy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota exceeded')
    })
    try {
      render(<App />)
      expect(screen.getByText(/本地数据无法读取/)).toBeInTheDocument()
      await user.click(screen.getByRole('button', { name: '导出原始数据' }))
      expect(createObjectURLSpy).toHaveBeenCalledTimes(1)
      const blob = createObjectURLSpy.mock.calls[0][0] as Blob
      expect(blob.size).toBeGreaterThan(0)
      expect(anchorClickSpy).toHaveBeenCalledTimes(1)
      expect(revokeObjectURLSpy).toHaveBeenCalledWith('blob:memory-recovery')
    } finally {
      setItemSpy.mockRestore()
      anchorClickSpy.mockRestore()
    }
  })
})
