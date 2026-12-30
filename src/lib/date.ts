export const DAY_MS = 86_400_000

export function toDateKey(date: Date): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

export function parseDateKey(value: string): Date {
  const [year, month, day] = value.split('-').map(Number)
  return new Date(year, month - 1, day, 12)
}

export function addDays(value: Date | string, amount: number): string {
  const date = typeof value === 'string' ? parseDateKey(value) : new Date(value)
  date.setDate(date.getDate() + amount)
  return toDateKey(date)
}

export function addMonthsClamped(value: Date | string, amount: number): string {
  const source = typeof value === 'string' ? parseDateKey(value) : new Date(value)
  const targetDay = source.getDate()
  const target = new Date(source.getFullYear(), source.getMonth() + amount, 1, 12)
  const daysInTarget = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate()
  target.setDate(Math.min(targetDay, daysInTarget))
  return toDateKey(target)
}

export function nextWeekday(value: Date | string): string {
  let next = addDays(value, 1)
  while ([0, 6].includes(parseDateKey(next).getDay())) {
    next = addDays(next, 1)
  }
  return next
}

export function startOfWeek(value: string): string {
  const date = parseDateKey(value)
  const difference = (date.getDay() + 6) % 7
  return addDays(value, -difference)
}

export function formatDate(value: string | null, style: 'short' | 'long' = 'short'): string {
  if (!value) return '未安排'
  const date = parseDateKey(value)
  if (style === 'long') {
    return new Intl.DateTimeFormat('zh-CN', {
      month: 'long',
      day: 'numeric',
      weekday: 'long',
    }).format(date)
  }
  return new Intl.DateTimeFormat('zh-CN', { month: 'numeric', day: 'numeric' }).format(date)
}

export function formatRelativeDate(value: string | null, today: string): string {
  if (!value) return '收件箱'
  if (value === today) return '今天'
  if (value === addDays(today, 1)) return '明天'
  if (value === addDays(today, -1)) return '昨天'
  return formatDate(value)
}

export function isDateBefore(value: string | null, today: string): boolean {
  return Boolean(value && value < today)
}

export function recentDateKeys(today: string, days = 7): string[] {
  return Array.from({ length: days }, (_, index) => addDays(today, index - (days - 1)))
}
