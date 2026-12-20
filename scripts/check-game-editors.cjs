const assert = require('node:assert/strict')
const { test } = require('node:test')
const loadFixture = require('./load-fixture.cjs')
const { createGameEditForm, buildGamePatch, getGameEditType, sessionForm, buildEditedSession } = loadFixture(`
  export * from './src/renderer/pages/Game/gameEditForm'
  export * from './src/renderer/pages/Game/sessionEditorUtils'
`)

test('游戏编辑只提交当前面板，保留未改标题的自定义切分', () => {
  const game = { originalTitle: '原名', tags: ['A'], record: {}, basicInfo: { developer: 'D' } }
  const form = createGameEditForm(game)
  form.tags.push('B')
  form.basicInfo.developer = 'C'
  assert.deepEqual(game.tags, ['A'])
  assert.equal(game.basicInfo.developer, 'D')
  assert.deepEqual(buildGamePatch('tags', form, game), { tags: ['A', 'B'] })
  assert.equal('titleSplit' in buildGamePatch('basicInfo', form, game), false)
  form.localizedTitle = ' 译名 '
  assert.ok(buildGamePatch('basicInfo', form, game).titleSplit)
  form.originalTitle = ' '
  assert.throws(() => buildGamePatch('basicInfo', form, game), /原名不能为空/)
  assert.equal(getGameEditType('edit-media'), undefined)
  assert.equal(getGameEditType('edit-personalScore'), 'personalScore')
})

test('外部评分允许零分，个人评分支持小数和显式清空', () => {
  const form = createGameEditForm()
  form.externalScore = { erogame: '100', bgm: '0', vndb: ' ' }
  assert.deepEqual(buildGamePatch('externalScore', form), {
    externalScore: { erogame: 100, bgm: 0, vndb: undefined }
  })
  form.externalScore.bgm = '10.1'
  assert.throws(() => buildGamePatch('externalScore', form), /Bangumi/)
  for (const value of [0, 11, 'NaN']) {
    form.personalScore = value
    assert.throws(() => buildGamePatch('personalScore', form), /1–10/)
  }
  for (const value of [8.5, '']) {
    form.personalScore = value
    assert.deepEqual(buildGamePatch('personalScore', form), { record: { personalScore: value || undefined } })
  }
})

const session = {
  id: 's', gameId: 'g', source: 'import', routeTag: 'A', routeId: null,
  playDate: '2025-01-31', startedAt: null, endedAt: null, duration: 120
}

test('仅时长记录直接保存、修改日期或绑定线路都保留原始秒数', () => {
  for (const duration of [29, 89, 90, 91, 3755]) {
    const original = { ...session, duration }
    const edit = sessionForm(original)
    assert.deepEqual(buildEditedSession(original, edit, 'duration'), original)
    const playDate = '2025-02-01'
    assert.deepEqual(buildEditedSession(original, { ...edit, playDate }, 'duration'), { ...original, playDate })
    assert.deepEqual(buildEditedSession(original, { ...edit, routeId: 'r' }, 'duration'), {
      ...original, routeId: 'r', routeTag: null
    })
  }
})

test('修改分钟数或从起止时间切换为仅时长时按整分钟保存', () => {
  const original = { ...session, duration: 3755 }
  const edit = sessionForm(original)
  assert.equal(edit.durationMinutes, 63)
  assert.deepEqual(buildEditedSession(original, { ...edit, durationMinutes: 70 }, 'duration'), {
    ...session, duration: 4200
  })
  const timed = { ...original, startedAt: '2025-01-31T10:00:00Z', endedAt: '2025-01-31T11:02:35Z' }
  assert.deepEqual(buildEditedSession(timed, sessionForm(timed), 'duration'), { ...session, duration: 3780 })
})

test('按本地日历跨月过午夜，保存 UTC ISO 时间与秒数', () => {
  const edit = sessionForm(session)
  edit.startTime = '23:59:30'
  assert.equal(buildEditedSession(session, edit, 'time'), null)
  edit.endTime = '00:01:00'
  assert.deepEqual(buildEditedSession(session, edit, 'time'), {
    ...session, duration: 90,
    startedAt: new Date(2025, 0, 31, 23, 59, 30).toISOString(),
    endedAt: new Date(2025, 1, 1, 0, 1).toISOString()
  })
})

test('只绑定线路保留毫秒和原时长，切换为仅时长清除时间戳', () => {
  const original = {
    ...session,
    startedAt: new Date(2025, 0, 31, 10, 0, 0, 900).toISOString(),
    endedAt: new Date(2025, 0, 31, 10, 2, 1, 50).toISOString()
  }
  const edit = sessionForm(original)
  edit.routeId = 'r'
  assert.deepEqual(buildEditedSession(original, edit, 'time'), { ...original, routeId: 'r', routeTag: null })
  edit.routeId = null
  edit.durationMinutes = 7
  assert.deepEqual(buildEditedSession(original, edit, 'duration'), { ...session, duration: 420 })
})

test('草稿可取消，保存期间防重入，失败保留输入供重试', async () => {
  const errors = []
  const writes = []
  const store = {
    async addSession(row) { writes.push(row); return { success: true } },
    async updateSession(row) {
      writes.push(row)
      return writes.length === 2 ? { success: false, message: '重叠' } : { success: true }
    }
  }
  const { useSessionEditor } = loadFixture("export { useSessionEditor } from './src/renderer/pages/Game/useSessionEditor'", {
    '@/renderer/stores/session.store': { useSessionStore: () => store },
    '@/renderer/stores/ui.store': { useUIStore: () => ({ showError: (_, message) => errors.push(message) }) }
  })
  const editor = useSessionEditor(() => 'g', () => 'playing')
  editor.createSession()
  assert.equal(editor.mode.value, 'time')
  assert.equal(editor.edit.routeId, 'playing')
  editor.cancel()
  assert.equal(editor.draftSession.value, null)
  editor.createSession()
  editor.mode.value = 'duration'
  editor.edit.durationMinutes = 10
  await Promise.all([editor.save(), editor.save()])
  assert.equal(writes.length, 1)
  assert.equal(writes[0].duration, 600)
  editor.startEdit(session)
  assert.equal(editor.mode.value, 'duration')
  editor.edit.durationMinutes = 3
  await editor.save()
  assert.deepEqual(errors, ['重叠'])
  assert.equal(editor.editingId.value, 's')
  assert.equal(editor.savingSession.value, false)
  await editor.save()
  assert.deepEqual(writes[2], { ...session, duration: 180 })
  assert.equal(editor.editingId.value, null)
})
