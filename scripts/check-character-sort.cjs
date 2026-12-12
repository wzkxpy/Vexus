const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { parse, compileScript } = require('@vue/compiler-sfc')
const loadFixture = require('./load-fixture.cjs')

const filename = path.resolve(__dirname, '../src/renderer/pages/Game/CharacterSortModal.vue')
const { descriptor } = parse(fs.readFileSync(filename, 'utf8'), { filename })
const script = compileScript(descriptor, { id: 'character-sort' })
const modal = loadFixture(script.content, {
  vue: { ...require('vue'), onBeforeUnmount() {} },
  '@/renderer/stores/game.store': { useGameStore: () => ({ getGameById() {} }) },
  '@/renderer/assets/images/akarin.webp': ''
}, path.dirname(filename)).default

const characters = ['A', 'B', 'C', 'D'].map(name => ({ name, voiceActor: '' }))
const editor = modal.setup({ gameId: 'test', characters }, { expose() {}, emit() {} })
const names = () => editor.draftCharacters.value.map(item => item.name).join('')
const listeners = new Map()
global.window = {
  addEventListener: (key, fn) => listeners.set(key, fn),
  removeEventListener: key => listeners.delete(key)
}
let frame
global.requestAnimationFrame = fn => { frame = fn; return 1 }
global.cancelAnimationFrame = () => { frame = null }

// 每行高 62px，行间留 8px。用固定几何尺寸验证空隙、滚动和松手时的最终位置。
editor.list.value = {
  scrollTop: 0, clientHeight: 210,
  children: [0, 70].map(top => ({ getBoundingClientRect: () => ({ top }) })),
  getBoundingClientRect: () => ({ top: 0, bottom: 210, height: 210 })
}
const row = {
  offsetHeight: 62, style: { removeProperty() {} },
  setPointerCapture() {}, hasPointerCapture: () => false
}
const pointer = clientY => ({ currentTarget: row, button: 0, isPrimary: true, pointerId: 1, clientY })

editor.startDrag(0, pointer(30))
editor.trackDrag(pointer(32))
assert.equal(editor.draggedIndex.value, null)
editor.trackDrag(pointer(136))
frame(performance.now())
assert.equal(editor.targetIndex.value, 2)
assert.equal(names(), 'ABCD')
assert.equal(listeners.has('keydown'), false)
listeners.get('blur')()
assert.equal(names(), 'ABCD')
assert.equal(frame, null)
assert.equal(listeners.size, 0)

editor.startDrag(0, pointer(30))
editor.trackDrag(pointer(80))
editor.finishDrag(pointer(136))
assert.equal(names(), 'BCAD')
editor.startDrag(2, pointer(170))
editor.trackDrag(pointer(30))
editor.finishDrag(pointer(30))
assert.equal(names(), 'ABCD')
assert.equal(editor.changed.value, false)

editor.startDrag(0, pointer(30))
editor.trackDrag(pointer(220))
frame(performance.now() + 20)
assert.ok(editor.list.value.scrollTop > 0)
editor.list.value.scrollTop = 70
editor.finishDrag(pointer(220))
assert.equal(names(), 'BCDA')
assert.equal(characters[0].name, 'A')
