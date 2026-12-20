// node shot.mjs <htmlDir> <outDir> name...
import puppeteer from 'puppeteer-core'
import chromium from '@sparticuz/chromium'
import path from 'node:path'
const [dir, out, ...names] = process.argv.slice(2)
const browser = await puppeteer.launch({ args: chromium.args, executablePath: await chromium.executablePath(), headless: true,
  defaultViewport: { width: Number(process.env.W||1080), height: Number(process.env.H||1350), deviceScaleFactor: 1 } })
try {
  for (const n of names) {
    const page = await browser.newPage()
    await page.goto('file://' + path.join(dir, n + '.html'), { waitUntil: 'networkidle0' })
    await page.evaluate(() => document.fonts.ready)
    const ok = await page.evaluate(() => [...document.fonts].filter(f => f.status === 'loaded').length)
    await page.screenshot({ path: path.join(out, n + '.png'), clip: { x: 0, y: 0, width: Number(process.env.W||1080), height: Number(process.env.H||1350) } })
    console.log('wrote', n, 'fonts loaded', ok)
    await page.close()
  }
} finally { await browser.close() }
