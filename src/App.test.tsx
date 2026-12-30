import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import App from './App'

function navButton(name: string) {
  return screen.getAllByRole('button', { name })[0]
}

describe('core task flow', () => {
  it('creates a task in the inbox and persists it after remount', async () => {
    const user = userEvent.setup()
    const first = render(<App />)
    const input = screen.getByPlaceholderText('记下一件事，按 Enter 添加…')
    await user.type(input, '  预约年度体检  {Enter}')
    expect(await screen.findByText(/任务已添加到收件箱/)).toBeInTheDocument()
    await user.click(navButton('收件箱'))
    expect(await screen.findByRole('button', { name: '预约年度体检' })).toBeInTheDocument()

    first.unmount()
    render(<App />)
    await user.click(navButton('收件箱'))
    expect(await screen.findByRole('button', { name: '预约年度体检' })).toBeInTheDocument()
  })

  it('completes and restores a task through actual navigation', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.type(screen.getByPlaceholderText('记下一件事，按 Enter 添加…'), '整理书架{Enter}')
    await user.click(navButton('收件箱'))
    await user.click(await screen.findByRole('button', { name: '完成任务：整理书架' }))
    expect(await screen.findByText(/任务已完成/)).toBeInTheDocument()
    await user.click(navButton('已完成'))
    expect(await screen.findByRole('button', { name: '取消完成：整理书架' })).toBeInTheDocument()
    await new Promise((resolve) => window.setTimeout(resolve, 480))
    await user.click(screen.getByRole('button', { name: '取消完成：整理书架' }))
    expect(await screen.findByText(/已恢复为待办/)).toBeInTheDocument()
  })
})
