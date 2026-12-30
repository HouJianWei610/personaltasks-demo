import { mkdir, writeFile } from 'node:fs/promises'
import { chromium } from 'playwright'

const baseUrl = process.env.QA_BASE_URL ?? 'http://127.0.0.1:4173/'
const outputDir = '/tmp/personal-tasks-qa'
const chromeExecutable = '/usr/bin/google-chrome'
const viewports = [
  { name: 'desktop-1280x800', width: 1280, height: 800, mobile: false },
  { name: 'mobile-320x568', width: 320, height: 568, mobile: true },
  { name: 'mobile-390x844', width: 390, height: 844, mobile: true },
]

await mkdir(outputDir, { recursive: true })

const browser = await chromium.launch({
  executablePath: chromeExecutable,
  headless: true,
  args: ['--no-sandbox'],
})

const report = {
  tool: 'Playwright with system Google Chrome at /usr/bin/google-chrome',
  baseUrl,
  startedAt: new Date().toISOString(),
  viewports: [],
}

function assert(condition, message) {
  if (!condition) throw new Error(message)
}

async function runViewport(spec) {
  const context = await browser.newContext({
    viewport: { width: spec.width, height: spec.height },
    deviceScaleFactor: 1,
    locale: 'zh-CN',
  })
  const page = await context.newPage()
  const consoleErrors = []
  const pageErrors = []
  const failedRequests = []
  const steps = []

  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(message.text())
  })
  page.on('pageerror', (error) => pageErrors.push(error.message))
  page.on('requestfailed', (request) => {
    failedRequests.push(`${request.method()} ${request.url()}: ${request.failure()?.errorText ?? 'unknown'}`)
  })

  async function checkLayout(label) {
    const dimensions = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    }))
    assert(
      dimensions.scrollWidth <= dimensions.clientWidth,
      `${label}: horizontal overflow ${dimensions.scrollWidth} > ${dimensions.clientWidth}`,
    )
    steps.push({ name: `${label} 无横向溢出`, ...dimensions })
  }

  async function expectHeading(label) {
    const heading = page.locator('.page-heading h1')
    await heading.waitFor({ state: 'visible' })
    const text = (await heading.textContent())?.trim()
    assert(text, `页面标题为空：${label}`)
    steps.push({ name: `${label} 页面已加载`, heading: text })
  }

  async function navigate(view) {
    if (spec.mobile) {
      const mobileNav = page.getByRole('navigation', { name: '移动端主导航' })
      if (['today', 'upcoming', 'inbox'].includes(view)) {
        const labels = { today: '今日', upcoming: '即将到来', inbox: '收件箱' }
        await mobileNav.getByRole('button', { name: labels[view], exact: true }).click()
      } else {
        await mobileNav.getByRole('button', { name: '浏览', exact: true }).click()
        const moreDialog = page.getByRole('dialog', { name: '更多导航' })
        const labels = { projects: '项目', stats: '统计', settings: '设置' }
        await moreDialog.getByRole('button', { name: labels[view], exact: true }).click()
      }
    } else {
      const sidebar = page.getByRole('navigation', { name: '主要导航' })
      const labels = { today: '今日', upcoming: '即将到来', inbox: '收件箱', projects: '全部项目' }
      if (view === 'stats' || view === 'settings') {
        await page.locator('.sidebar-bottom').getByRole('button', { name: view === 'stats' ? '统计' : '设置', exact: true }).click()
      } else {
        await sidebar.getByRole('button', { name: labels[view] }).click()
      }
    }
    await expectHeading(view)
    await checkLayout(view)
  }

  async function openSearch() {
    if (await page.locator('.top-search').isVisible()) {
      await page.locator('.top-search').click()
    } else {
      await page.locator('.mobile-search-button').click()
    }
    await page.getByRole('dialog', { name: '搜索任务' }).waitFor({ state: 'visible' })
  }

  async function searchAndOpen(title) {
    await openSearch()
    const dialog = page.getByRole('dialog', { name: '搜索任务' })
    await dialog.getByRole('textbox', { name: '搜索关键词' }).fill(title)
    const result = dialog.locator('.search-result').filter({ hasText: title })
    await result.waitFor({ state: 'visible' })
    await result.click()
    await page.locator('.task-detail').waitFor({ state: 'visible' })
  }

  try {
    const title = `浏览器验收 ${spec.name}`
    await page.goto(baseUrl, { waitUntil: 'networkidle' })
    await expectHeading('加载应用')
    await checkLayout('加载应用')
    steps.push({ name: '系统 Chrome 启动', executablePath: chromeExecutable })

    const quickSubmit = page.locator('.quick-submit')
    assert(await quickSubmit.isVisible(), `${spec.name}: 快速录入提交按钮不可见`)
    const quickSubmitBox = await quickSubmit.boundingBox()
    assert(
      quickSubmitBox && quickSubmitBox.width >= 40 && quickSubmitBox.height >= 40,
      `${spec.name}: 快速录入提交按钮尺寸不足 ${JSON.stringify(quickSubmitBox)}`,
    )
    steps.push({
      name: '快速录入提交按钮可见且不小于 40px',
      width: Math.round(quickSubmitBox.width),
      height: Math.round(quickSubmitBox.height),
    })

    const quickInput = page.getByPlaceholder('记下一件事，按 Enter 添加…')
    await quickInput.fill(title)
    await quickInput.press('Enter')
    await page.getByRole('status').filter({ hasText: '任务已添加到收件箱' }).waitFor({ state: 'visible' })
    steps.push({ name: '创建收件箱任务', title })

    await navigate('today')
    await navigate('upcoming')
    await navigate('inbox')
    await page.getByRole('button', { name: title, exact: true }).waitFor({ state: 'visible' })

    await navigate('projects')
    await navigate('stats')
    await navigate('settings')
    await navigate('inbox')

    await page.getByRole('button', { name: title, exact: true }).click()
    const detail = page.locator('.task-detail')
    await detail.waitFor({ state: 'visible' })
    const completeButton = detail.getByRole('button', { name: '完成任务', exact: true })
    const closeButton = detail.getByRole('button', { name: '关闭任务详情' })
    assert(await closeButton.isVisible(), '任务详情关闭按钮不可见')
    const closeBox = await closeButton.boundingBox()
    assert(closeBox && closeBox.x >= 0 && closeBox.y >= 0, '任务详情关闭按钮被裁切')
    await completeButton.click()
    await page.getByRole('status').filter({ hasText: '任务已完成' }).waitFor({ state: 'visible' })
    assert(await detail.getByRole('button', { name: '恢复任务', exact: true }).first().isVisible(), '详情未反映完成状态')
    await closeButton.click()
    await detail.waitFor({ state: 'hidden' })
    steps.push({ name: '打开详情并完成任务', title })

    await searchAndOpen(title)
    const restoredButton = page.locator('.task-detail').getByRole('button', { name: '恢复任务', exact: true }).first()
    assert(await restoredButton.isVisible(), '搜索结果打开的已完成任务详情状态错误')
    await page.locator('.task-detail').getByRole('button', { name: '关闭任务详情' }).click()
    steps.push({ name: '搜索并打开已创建任务', title })

    await page.reload({ waitUntil: 'networkidle' })
    await expectHeading('刷新后')
    await checkLayout('刷新后')
    const storedTask = await page.evaluate((taskTitle) => {
      const raw = localStorage.getItem('personal-tasks:data:latest')
      if (!raw) return null
      const data = JSON.parse(raw)
      return data.tasks.find((task) => task.title === taskTitle) ?? null
    }, title)
    assert(storedTask, '刷新后本地存储中找不到任务')
    assert(storedTask.status === 'done', '刷新后任务完成状态未保持')

    await searchAndOpen(title)
    assert(
      await page.locator('.task-detail').getByRole('button', { name: '恢复任务', exact: true }).first().isVisible(),
      '刷新后搜索未显示已完成任务',
    )
    await page.locator('.task-detail').getByRole('button', { name: '关闭任务详情' }).click()
    steps.push({ name: '刷新后任务与完成状态仍在', status: storedTask.status })

    await navigate('projects')
    await navigate('stats')
    await navigate('settings')
    await navigate('inbox')

    const screenshotPath = `${outputDir}/${spec.name}.png`
    const fullPageScreenshotPath = `${outputDir}/${spec.name}-full.png`
    await page.screenshot({ path: screenshotPath })
    await page.screenshot({ path: fullPageScreenshotPath, fullPage: true })
    await checkLayout('最终页面')

    assert(pageErrors.length === 0, `未捕获页面异常：${pageErrors.join(' | ')}`)
    assert(consoleErrors.length === 0, `控制台错误：${consoleErrors.join(' | ')}`)

    const result = {
      ...spec,
      status: 'passed',
      steps,
      consoleErrors,
      pageErrors,
      failedRequests,
      screenshotPath,
      fullPageScreenshotPath,
    }
    report.viewports.push(result)
    return result
  } catch (error) {
    const failurePath = `${outputDir}/${spec.name}-failure.png`
    await page.screenshot({ path: failurePath, fullPage: true }).catch(() => undefined)
    const result = {
      ...spec,
      status: 'failed',
      error: error instanceof Error ? error.message : String(error),
      steps,
      consoleErrors,
      pageErrors,
      failedRequests,
      screenshotPath: failurePath,
    }
    report.viewports.push(result)
    return result
  } finally {
    await context.close()
  }
}

for (const viewport of viewports) {
  const result = await runViewport(viewport)
  console.log(`${viewport.name}: ${result.status}`)
  if (result.status === 'failed') console.error(`  ${result.error}`)
}

await browser.close()
report.finishedAt = new Date().toISOString()
await writeFile(`${outputDir}/results.json`, JSON.stringify(report, null, 2))

for (const result of report.viewports) {
  if (result.status !== 'passed') {
    process.exitCode = 1
  }
}
