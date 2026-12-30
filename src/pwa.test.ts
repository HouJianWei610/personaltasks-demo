import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const root = process.cwd()
const publicDir = resolve(root, 'public')
const indexHtml = readFileSync(resolve(root, 'index.html'), 'utf8')
const manifestRaw = readFileSync(resolve(publicDir, 'manifest.webmanifest'), 'utf8')

interface ManifestIcon {
  src: string
  sizes: string
  type: string
  purpose?: string
}

interface WebAppManifest {
  name: string
  short_name: string
  start_url: string
  scope: string
  display: string
  background_color: string
  theme_color: string
  icons: ManifestIcon[]
}

const manifest = JSON.parse(manifestRaw) as WebAppManifest
const base = '/personaltasks-demo/'

function metaContent(name: string): string | null {
  const meta = new RegExp(`<meta\\s+[^>]*name=["']${name}["'][^>]*>`, 'i').exec(indexHtml)?.[0]
  if (!meta) return null
  return new RegExp(`content=["']([^"']*)["']`, 'i').exec(meta)?.[1] ?? null
}

function linkTag(rel: string, matcher?: RegExp): string | null {
  const tags = indexHtml.match(/<link\s+[^>]*>/gi) ?? []
  return (
    tags.find((tag) => {
      const relMatch = new RegExp(`rel=["']${rel}["']`, 'i').exec(tag)
      if (!relMatch) return false
      return matcher ? matcher.test(tag) : true
    }) ?? null
  )
}

function hrefFrom(tag: string | null): string | null {
  if (!tag) return null
  return new RegExp(`href=["']([^"']*)["']`, 'i').exec(tag)?.[1] ?? null
}

function resolvePublicHref(href: string, prefix: string): string {
  expect(href.startsWith(prefix)).toBe(true)
  return resolve(publicDir, href.slice(prefix.length))
}

function pngSize(filePath: string): { width: number; height: number } {
  const buffer = readFileSync(filePath)
  expect(buffer.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a')
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) }
}

describe('iOS home screen and web app manifest metadata', () => {
  it('declares iOS standalone metadata in index.html', () => {
    expect(metaContent('apple-mobile-web-app-capable')).toBe('yes')
    expect(metaContent('mobile-web-app-capable')).toBe('yes')
    expect(metaContent('apple-mobile-web-app-title')?.trim()).toBe('待序')
    expect(metaContent('apple-mobile-web-app-status-bar-style')).toBe('default')
    expect(metaContent('theme-color')).toMatch(/^#[0-9a-f]{6}$/i)
  })

  it('links the manifest and apple touch icon through Vite base URLs', () => {
    const manifestHref = hrefFrom(linkTag('manifest'))
    expect(manifestHref).toBe('%BASE_URL%manifest.webmanifest')
    expect(existsSync(resolvePublicHref(manifestHref as string, '%BASE_URL%'))).toBe(true)

    const appleTag = linkTag('apple-touch-icon')
    const appleHref = hrefFrom(appleTag)
    expect(appleTag).toMatch(/sizes=["']180x180["']/i)
    expect(appleHref).toBe('%BASE_URL%apple-touch-icon.png')
    const applePath = resolvePublicHref(appleHref as string, '%BASE_URL%')
    expect(existsSync(applePath)).toBe(true)
    const appleSize = pngSize(applePath)
    expect(appleSize.width).toBeGreaterThanOrEqual(180)
    expect(appleSize.height).toBeGreaterThanOrEqual(180)

    const faviconHref = hrefFrom(linkTag('icon'))
    expect(faviconHref).toBe('%BASE_URL%favicon.svg')
    expect(existsSync(resolvePublicHref(faviconHref as string, '%BASE_URL%'))).toBe(true)
  })

  it('provides a valid standalone manifest scoped to the sub-path', () => {
    expect(manifest.display).toBe('standalone')
    expect(manifest.name.trim().length).toBeGreaterThan(0)
    expect(manifest.short_name.trim().length).toBeGreaterThan(0)
    expect(manifest.background_color).toMatch(/^#[0-9a-f]{6}$/i)
    expect(manifest.theme_color).toMatch(/^#[0-9a-f]{6}$/i)

    const manifestUrl = new URL(`${base}manifest.webmanifest`, 'https://houjianwei610.github.io')
    expect(new URL(manifest.start_url, manifestUrl).pathname).toBe(base)
    expect(new URL(manifest.scope, manifestUrl).pathname).toBe(base)
  })

  it('ships real 192 and 512 icons including any and maskable purposes', () => {
    const expectedSizes = new Set<string>()
    const purposes = new Set<string>()

    for (const icon of manifest.icons) {
      expect(icon.type).toBe('image/png')
      const iconPath = resolvePublicHref(icon.src, '')
      expect(existsSync(iconPath)).toBe(true)
      const parsed = pngSize(iconPath)
      expect(`${parsed.width}x${parsed.height}`).toBe(icon.sizes)
      expectedSizes.add(icon.sizes)
      for (const purpose of (icon.purpose ?? 'any').split(/\s+/)) {
        purposes.add(purpose)
      }
      const resolved = new URL(icon.src, new URL(`${base}manifest.webmanifest`, 'https://houjianwei610.github.io'))
      expect(resolved.pathname.startsWith(`${base}icons/`)).toBe(true)
    }

    expect(expectedSizes.has('192x192')).toBe(true)
    expect(expectedSizes.has('512x512')).toBe(true)
    expect(purposes.has('any')).toBe(true)
    expect(purposes.has('maskable')).toBe(true)
  })
})
