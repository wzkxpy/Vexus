// node scripts/smoke-community.cjs，两个项目均需先构建。使用内存服务和独立的 Electron 用户目录。
const assert = require('node:assert/strict')
const path = require('node:path')
const fs = require('node:fs')
const { once } = require('node:events')
const { randomBytes } = require('node:crypto')

async function serverCheck() {
  const { createApp } = require(path.resolve(process.env.VEXUS_SERVER_ROOT || '../Vexus-Server', 'dist/app.js'))
  const secret = randomBytes(32).toString('hex')
  let code
  const app = createApp(':memory:', secret, undefined, {
    secret: randomBytes(32).toString('hex'),
    async send(mail) { code = mail.text.match(/\b\d{6}\b/)[0] },
  })
  const root = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'vexus-community-'))
  try {
    const origin = await app.listen({ host:'127.0.0.1', port:0 })
    const vrt = JSON.parse(fs.readFileSync('docs/formats/example.vrt'))
    vrt.game.externalIds = { vndbId:'v123' }
    const admin = { authorization:'Bearer ' + secret }
    assert.equal((await app.inject({ method:'POST', url:'/api/v1/admin/routes', headers:admin, payload:vrt })).statusCode,201)
    const password = randomBytes(16).toString('hex')
    const email = 'tester@example.test'
    assert.equal((await app.inject({ method:'POST', url:'/api/v1/email/send-code', payload:{email, purpose:'register'} })).statusCode,200)
    assert.equal((await app.inject({method:'POST',url:'/api/v1/register',payload:{email, nickname:'Tester', password, code}})).statusCode,200)
    async function runClient(restart) {
      const child = require('node:child_process').spawn(require('electron'), [__filename], {
        stdio:'inherit', env:{...process.env,VEXUS_SERVER_URL:origin,TEST_DATA:root,
          TEST_PASSWORD:restart?'':password,TEST_RESTART:restart?'yes':'no'}
      })
      const [code] = await once(child,'exit')
      assert.equal(code,0)
    }
    await runClient(false)
    if (fs.existsSync(path.join(root,'vexusdb-session.bin'))) await runClient(true)
    const list = (await app.inject({url:'/api/v1/admin/submissions',headers:admin})).json()
    assert.equal(list[0].status,'pending')
    assert.equal(list[0].note,'界面联调')
    const detail = (await app.inject({url:'/api/v1/admin/submissions/'+list[0].id,headers:admin})).json()
    assert.ok(JSON.stringify(detail).includes('未保存投稿'))
    console.log('PASS: preview, cancel, undo, save, login gate, draft submission, history and logout')
  } finally {
    await app.close()
    fs.rmSync(root,{recursive:true,force:true,maxRetries:3})
  }
}

function clientCheck(){
  const { app } = require('electron')
  const { initDatabase } = require('./load-fixture.cjs')("export {initDatabase} from './src/main/database'")
  const root = process.env.TEST_DATA
  app.setPath('userData',root)
  app.setLoginItemSettings=()=>{}
  app.getLoginItemSettings=()=>({openAtLogin:false})
  const file = path.join(root,'vexus.db')
  const Database = require('better-sqlite3')
  const db = new Database(file)
  initDatabase(db)
  if (process.env.TEST_RESTART !== 'yes') db.exec(`INSERT INTO games(id,original_title,vndb_id) VALUES('demo','测试','v123');
    INSERT INTO games(id,original_title,vndb_id) VALUES('missing','未收录测试','v999');
    INSERT INTO routes(id,game_id,name,type,color) VALUES('old','demo','旧线路','common','#abcdef');
    INSERT INTO sessions(id,game_id,route_id,local_date,duration) VALUES('s','demo','old','2026-12-01',120)`)
  db.close()
  async function check(win){
    const js = code=>win.webContents.executeJavaScript(code)
    async function until(code){
      for(let i=0;i<100;i++){
        if(await js(code)) return
        await new Promise(resolve=>setTimeout(resolve,60))
      }
      throw new Error(code+' '+await js('document.body.innerText.slice(0,300)'))
    }
    await until("document.querySelector('#app')?.innerText.length>0")
    const click = selector => js(`document.querySelector('${selector}').click()`)
    const input = (selector, value) => js(`{
      const el=document.querySelector('${selector}')
      el.value=${JSON.stringify(value)}
      el.dispatchEvent(new Event('input'))
      true
    }`)
    const openEditor = async (gameId = 'demo') => {
      await js(`location.hash='#/game/${gameId}'`)
      await until("!!document.querySelector('[aria-label=编辑线路]:enabled')")
      assert.ok(await js("!document.querySelector('.routes-section .fetch-online, .route-heading, .route-form')"))
      await click('[aria-label=编辑线路]')
      await until("!!document.querySelector('.fetch-online')")
    }
    const settings = async () => {
      await js("location.hash='#/settings'")
      await until("!!document.querySelector('.settings-tabs')")
      await js("[...document.querySelectorAll('.settings-tabs button')].find(b=>b.textContent==='VexusDB').click()")
      await until("!!document.querySelector('.community-settings')")
    }
    const resize = async width => {
      win.setMinimumSize(560,460)
      win.setSize(width,720)
      await until(`Math.abs(innerWidth-${width})<5`)
      await new Promise(resolve=>setTimeout(resolve,100))
    }
    const logout = async () => {
      await click('.identity button')
      await until("!!document.querySelector('.login')")
      assert.equal(await js("window.databaseAPI.communityAccount()"),null)
      assert.ok(!fs.existsSync(path.join(root,'vexusdb-session.bin')))
    }
    if (process.env.TEST_RESTART === 'yes') {
      await settings()
      await until("document.querySelector('.community-settings article')?.innerText.includes('界面联调')")
      assert.equal((await js("window.databaseAPI.communityAccount()")).name, 'Tester')
      await logout()
      console.log('PASS: restored encrypted session after restart and removed it on logout')
      return
    }
    await openEditor()
    assert.ok(await js("document.querySelector('.contribute').disabled"))
    assert.ok(await js("window.databaseAPI.submitCommunityRoutes('demo',{}).then(()=>false,e=>e.message.includes('登录'))"))
    const read = new Database(file,{readonly:true})
    const names = () => read.prepare('SELECT name FROM routes').all().map(row=>row.name)
    await click('.fetch-online')
    await until("!!document.querySelector('.comparison')")
    assert.deepEqual(names(),['旧线路'])
    assert.ok(await js("document.querySelector('.panes section:first-child').innerText.includes('旧线路') && document.querySelectorAll('.panes section:last-child .route-node').length===4"))
    for(const width of [680,1280]){
      await resize(width)
      await until("document.querySelector('.comparison .zoom button:nth-child(2)').textContent.trim()==='" + (width===680?'75%':'100%') + "'")
      assert.ok(await js(`(() => {
        const [left, arrow, right]=[...document.querySelector('.panes').children].map(el=>el.getBoundingClientRect())
        return left.right<=arrow.left && arrow.right<=right.left && left.width>200 &&
          ['.comparison','.panes','.comparison footer'].every(s=>{const el=document.querySelector(s);return el.scrollWidth<=el.clientWidth+1})
      })()`))
    }
    await click('.comparison .zoom button:first-child')
    assert.ok(await js("[...document.querySelectorAll('.panes .tree-canvas')].every(el=>el.style.zoom==='0.875')"))
    await click('.panes section:last-child .route-node')
    await until("!!document.querySelector('.panes .lock-details:popover-open')")
    assert.ok(await js("!document.querySelector('.panes .status-select')"))
    await click('.comparison footer button')
    assert.ok(await js("document.querySelector('.editor-node').innerText.includes('旧线路')"))
    await click('.fetch-online')
    await until("!!document.querySelector('.comparison .apply')")
    await click('.comparison .apply')
    assert.equal(await js("document.querySelectorAll('.editor-node').length"),4)
    await click('[title=撤销]')
    assert.ok(await js("document.querySelector('.editor-node').innerText.includes('旧线路')"))
    await click('[title=重做]')
    assert.deepEqual(names(),['旧线路'])
    await click('.save-btn')
    await until("!document.querySelector('#route-editor-title')")
    assert.equal(names().length,4)
    assert.equal(read.prepare("SELECT session_playtime FROM games WHERE id='demo'").get().session_playtime,120)
    assert.deepEqual(read.prepare('SELECT route_id,route_tag FROM sessions').get(),{route_id:null,route_tag:'旧线路'})

    await settings()
    await input('.login input','tester@example.test')
    await input('.login input[type=password]','wrong-password')
    await click('.login button')
    await until("!!document.querySelector('.community-settings [role=alert]')")
    await input('.login input[type=password]', process.env.TEST_PASSWORD)
    await click('.login button')
    await until("!!document.querySelector('.identity button:enabled')")
    const account=await js("window.databaseAPI.communityAccount()")
    assert.equal(account.name,'Tester')
    assert.ok(!('token' in account) && !('password' in account))
    if(account.persistent) assert.ok(!fs.readFileSync(path.join(root,'vexusdb-session.bin')).includes('Tester'))
    await openEditor()
    await until("!!document.querySelector('.contribute:enabled')")
    await js(`{
      document.querySelector('.editor-node').dispatchEvent(new PointerEvent('pointerdown',{bubbles:true}))
      window.dispatchEvent(new PointerEvent('pointerup'))
      true
    }`)
    await input('.name-input','未保存投稿')
    await click('.contribute')
    await until("!!document.querySelector('dialog[open] textarea')")
    await input('dialog[open] textarea','界面联调')
    await click('dialog[open] .primary')
    await until("document.querySelector('.canvas-column .canvas-notice.receipt')?.innerText.includes('已提交')")
    assert.ok(await js("document.querySelectorAll('.receipt button').length===1 && getComputedStyle(document.querySelector('.receipt')).position==='absolute'"))
    await until("!document.querySelector('.receipt')")
    assert.ok(!names().includes('未保存投稿'))
    read.close()
    await click('.modal footer button')
    await settings()
    await until("document.querySelector('.community-settings article')?.innerText.includes('界面联调')")
    await resize(680)
    assert.ok(await js("document.querySelector('.community-settings').scrollWidth <= document.querySelector('.community-settings').clientWidth+1"))
    if (!account.persistent) await logout()
    await openEditor('missing')
    await js("document.querySelector('.modal .tree-scroll').dispatchEvent(new MouseEvent('dblclick',{bubbles:true}))")
    await input('.name-input','未保存线路')
    await click('.fetch-online')
    await until("document.querySelector('.canvas-notice.fetch-error [role=alert]')?.innerText.includes('尚未收录')")
    assert.ok(await js("!document.querySelector('.error-message, .comparison') && document.querySelector('.name-input').value==='未保存线路'"))
    await click('.fetch-error button')
    assert.ok(await js("!document.querySelector('.fetch-error') && !!document.querySelector('.fetch-online:enabled')"))
  }
  app.once('browser-window-created',(_,win)=>win.webContents.once('did-finish-load',()=>check(win).then(()=>app.exit(0),e=>{console.error(e);app.exit(1)})))
  setTimeout(()=>app.exit(2),30000)
  require('../dist/main/main.js')
}
if(process.versions.electron) clientCheck()
else serverCheck().catch(e=>{console.error(e);process.exitCode=1})
