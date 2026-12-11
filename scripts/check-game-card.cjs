const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { parse, compileScript } = require('@vue/compiler-sfc')
const { createSSRApp } = require('vue')
const { renderToString } = require('vue/server-renderer')
const loadFixture = require('./load-fixture.cjs')

async function main() {
  const filename = path.resolve(__dirname, '../src/renderer/components/GameCard.vue')
  const { descriptor } = parse(fs.readFileSync(filename, 'utf8'), { filename })
  const script = compileScript(descriptor, { id: 'game-card-check', inlineTemplate: true })
  const card = loadFixture(script.content, {
    '../router': { push() {} },
    '@/renderer/stores/settings.store': { useSettingsStore: () => ({}) }
  }, path.dirname(filename)).default

  const game = { id: 'g', originalTitle: '测试游戏', media: {} }
  const missing = await renderToString(createSSRApp(card, { game }))
  assert.match(missing, /class="cover-placeholder"/)
  assert.doesNotMatch(missing, /<img\b/)

  game.media.coverPath = 'vexus-media://g/cover.webp'
  const present = await renderToString(createSSRApp(card, { game }))
  assert.match(present, /src="vexus-media:\/\/g\/cover\.webp"/)
  assert.doesNotMatch(present, /class="cover-placeholder"/)
}

main().catch(error => { console.error(error); process.exitCode = 1 })
