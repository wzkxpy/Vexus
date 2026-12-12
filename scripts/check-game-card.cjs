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

  const game = { id: 'g', originalTitle: '测试游戏', media: {}, record: { playStatus: 'NotStarted' } }
  const missing = await renderToString(createSSRApp(card, { game }))
  assert.match(missing, /class="cover-placeholder"/)
  assert.doesNotMatch(missing, /<img\b/)
  assert.doesNotMatch(missing, /quick-launch|class="status/)

  game.media.coverPath = 'vexus-media://g/cover.webp'
  const present = await renderToString(createSSRApp(card, { game }))
  assert.match(present, /src="vexus-media:\/\/g\/cover\.webp"/)
  assert.doesNotMatch(present, /class="cover-placeholder"/)

  const target = { id: 'g2', originalTitle: '续作', exePath: 'game.exe', record: { playStatus: 'Playing' } }
  game.series = target.series = '同一系列'
  const renderTarget = props => renderToString(createSSRApp(card, { game: target, ...props }))
  const ready = await renderTarget({})
  assert.doesNotMatch(ready, /\stitle=/)
  assert.doesNotMatch(ready, /cover\.webp/)
  assert.doesNotMatch(ready, /class="status|游玩中/)
  assert.match(ready, /aria-label="启动「续作」"/)
  for (const id of [target.id, game.id]) {
    assert.doesNotMatch(await renderTarget({ launchingId: id }), /启动中|quick-launch/)
    assert.doesNotMatch(await renderTarget({ runningId: id }), /运行中|quick-launch/)
  }
  for (const status of ['Completed', 'OnHold']) {
    target.record.playStatus = status
    assert.equal(await renderTarget({}), ready)
  }

  // 同系列作品在游戏库中独立展示，顺序沿用 store 的排序结果。
  const pageFile = path.resolve(__dirname, '../src/renderer/pages/Library/LibraryPage.vue')
  const page = parse(fs.readFileSync(pageFile, 'utf8'), { filename: pageFile })
  const library = loadFixture(compileScript(page.descriptor, {
    id: 'library-check', inlineTemplate: true
  }).content, {
    '@/renderer/components/GameCard.vue': card,
    '@/renderer/components/OptionsMenu.vue': { render: () => null },
    './AddGameModal.vue': { render: () => null },
    '@/renderer/stores/game.store': { useGameStore: () => ({ games: [target, game] }) },
    '@/renderer/stores/runtime.store': { useRuntimeStore: () => ({ runningGameId: game.id }) },
    '../../stores/ui.store': { useUIStore: () => ({}) },
    '@/renderer/composables/useGameActions': { useGameActions: () => ({}) }
  }, path.dirname(pageFile)).default
  const html = await renderToString(createSSRApp(library))
  assert.equal(html.match(/class="game-card"/g)?.length, 2)
  assert.match(html, /续作.*测试游戏/s)
}

main().catch(error => { console.error(error); process.exitCode = 1 })
