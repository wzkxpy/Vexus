const assert = require('node:assert/strict')
const loadFixture = require('./load-fixture.cjs')

let response
const log = { logger: { debug() {} } }
const { searchGames, fetchGame } = loadFixture(
  "export { searchGames, fetchGame } from './src/main/providers/manager'",
  {
    undici: { fetch: async () => response.clone() },
    electron: {},
    '../settings': { getSetting: () => '', getProxyAgent: () => undefined },
    '../logger': log,
    '../../logger': log
  }
)

async function checkSearch() {
  response = Response.json({ data: [] })
  assert.deepEqual(await searchGames('bangumi', 'missing'), [])
  response = Response.json({ results: [] })
  assert.deepEqual(await searchGames('vndb', 'missing'), [])
  assert.equal(await fetchGame('vndb', '123222'), null)

  response = new Response("Invalid 'id' filter: Invalid value.", { status: 400 })
  assert.equal(await fetchGame('vndb', '1222222222'), null)
  response = new Response('Invalid fields', { status: 400 })
  await assert.rejects(fetchGame('vndb', '1222222222'), /VNDB 请求参数有误/)

  response = Response.json({ title: 'Not Found' }, { status: 404 })
  assert.equal(await fetchGame('bangumi', '123222'), null)
  response = Response.json({}, { status: 503 })
  await assert.rejects(fetchGame('bangumi', '123222'), /503/)
}

checkSearch().catch(error => {
  console.error(error)
  process.exitCode = 1
})
