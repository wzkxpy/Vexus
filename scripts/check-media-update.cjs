// 使用真实 SQLite 和 sharp，只替换网络、Electron 路径及无关的元数据服务。
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const Database = require('better-sqlite3')
const sharp = require('sharp')
const loadFixture = require('./load-fixture.cjs')

async function check(root, db) {
  const png = path.join(root, '测试 图片.png')
  const bad = path.join(root, 'bad.png')
  await sharp({ create: { width: 8, height: 6, channels: 3, background: 'red' } }).png().toFile(png)
  fs.writeFileSync(bad, 'invalid image')
  const { initDatabase, GameRepository, GameService, MediaService } = loadFixture(`
    export { initDatabase } from './src/main/database'
    export { GameRepository } from './src/main/database/game.repo'
    export { GameService } from './src/main/database/game.service'
    export { MediaService } from './src/main/services/media'
  `, {
    electron: { app: { getPath: () => root, isPackaged: true } },
    '../providers/manager': {},
    '../utils/file': {
      async downloadFile(url, dest) {
        await fs.promises.copyFile(url.endsWith('/bad') ? bad : png, dest)
        return dest
      }
    }
  })
  initDatabase(db)
  const repo = new GameRepository(db)
  const media = new MediaService(() => undefined)
  const service = new GameService(repo, media, { normalizeCharacters: items => items }, { remove() {} })
  const draft = {
    id: 'game', originalTitle: 'Test', basicInfo: {}, externalScore: {}, staff: {},
    externalIds: { bgmId: '1' }, titleSplit: [null, null, null, null],
    media: { coverUrl: 'https://bgm.tv/cover', bannerUrl: 'https://bgm.tv/banner' },
    characters: [{ uuid: '../escape', name: 'A', voiceActor: 'B', avatarUrl: 'https://bgm.tv/avatar' }]
  }
  const dir = path.join(root, 'media', 'game')
  const files = () => fs.readdirSync(dir).sort()
  const file = url => path.join(dir, path.basename(url))
  const cover = () => repo.get('game').media.coverPath
  const set = source => service.updateMedia('game', 'cover', source)
  await service.addGame(draft)
  const original = repo.get('game')
  const avatar = original.characters[0].avatarPath
  assert.match(avatar, /^vexus-media:\/\/game\/[a-f0-9-]{36}_avatar\.webp$/)
  assert.match(cover(), /^vexus-media:\/\/game\/cover_[a-f0-9-]{36}\.webp$/)
  assert.equal(files().length, 3)
  const next = await set(png)
  assert.equal(cover(), next)
  assert.equal((await sharp(fs.readFileSync(file(next))).metadata()).format, 'webp')
  assert.equal(fs.existsSync(file(original.media.coverPath)), false)
  assert.throws(() => service.updateGame(original.id, { media: original.media }))
  service.updateGame(original.id, { originalTitle: 'Edited' })
  assert.equal(cover(), next, '旧编辑快照不能恢复旧路径')

  // 失败时必须同时保留原引用和磁盘上的旧图。
  const before = files()
  await assert.rejects(set(bad))
  await assert.rejects(set(path.join(root, 'missing.png')))
  await assert.rejects(service.updateMedia('game', '../escape', png))
  db.exec("CREATE TRIGGER reject_media BEFORE UPDATE OF cover_path ON games BEGIN SELECT RAISE(ABORT, 'blocked'); END")
  await assert.rejects(set(png), /blocked/)
  await assert.rejects(set(null), /blocked/)
  db.exec('DROP TRIGGER reject_media')
  assert.deepEqual(files(), before)
  assert.equal(cover(), next)

  const first = set(png)
  assert.throws(() => service.deleteGame('game'), /媒体正在保存/)
  const [a, b, icon] = await Promise.all([first, set(png), service.updateMedia('game', 'icon', png)])
  assert.notEqual(a, b)
  assert.equal(cover(), b)
  assert.equal(repo.get('game').media.iconPath, icon)
  assert.deepEqual(files(), [avatar, b, icon, original.media.bannerPath].map(url => path.basename(url)).sort())
  await service.updateCharacters('game', [])
  assert.equal(fs.existsSync(file(avatar)), false)
  assert.equal(await set(null), null)
  assert.equal(cover(), undefined)
  assert.equal(fs.existsSync(file(b)), false)
  assert.equal(await set(null), null)

  // 历史命名也要清理，损坏的引用不得越界删除。
  for (const name of ['cover.webp', 'cover_2.webp']) {
    fs.copyFileSync(png, path.join(dir, name))
    repo.updateMediaPath('game', 'cover', 'vexus-media://game/' + name)
    await set(null)
    assert.equal(fs.existsSync(path.join(dir, name)), false)
  }
  const outside = path.join(root, 'media', 'cover.webp')
  fs.copyFileSync(png, outside)
  repo.updateMediaPath('game', 'cover', 'vexus-media://game/../cover.webp')
  await set(null)
  assert.ok(fs.existsSync(outside))
  await assert.rejects(service.addGame({ ...draft, id: '../escape' }), /Invalid game id/)
  await assert.rejects(service.addGame(draft))
  const other = path.join(root, 'media', 'other')
  fs.mkdirSync(other)
  fs.writeFileSync(path.join(other, 'keep.webp'), 'keep')
  await assert.rejects(service.addGame({ ...draft, id: 'other' }), /UNIQUE/)
  assert.deepEqual(fs.readdirSync(other), ['keep.webp'])
  await assert.rejects(service.addGame({ ...draft, id: 'broken', media: {
    ...draft.media, bannerUrl: 'https://bgm.tv/bad'
  } }))
  assert.equal(fs.existsSync(path.join(root, 'media', 'broken')), false)
  assert.ok(fs.existsSync(png))
  console.log('Media update checks passed')
}

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'vexus-media-'))
const db = new Database(':memory:')
check(root, db).catch(error => {
  console.error(error)
  process.exitCode = 1
}).finally(() => {
  db.close()
  fs.rmSync(root, { recursive: true, force: true })
})
