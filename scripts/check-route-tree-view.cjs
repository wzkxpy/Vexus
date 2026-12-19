// Run with system Node; verifies the overview renders route points and visible fork points.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const loadFixture = require('./load-fixture.cjs')
const { parse, compileScript } = require('@vue/compiler-sfc')
const { createSSRApp } = require('vue')
const { renderToString } = require('vue/server-renderer')

global.window = { innerHeight: 800, innerWidth: 1200, addEventListener() {}, removeEventListener() {} }
global.document = { createElement: () => ({ getContext: () => null }), addEventListener() {}, removeEventListener() {} }
global.getComputedStyle = () => ({ fontFamily: 'sans-serif' })

async function main() {
  const root = path.resolve(__dirname, '..')
  const filename = path.join(root, 'src/renderer/pages/Game/routes/RouteTree.vue')
  const { descriptor } = parse(fs.readFileSync(filename, 'utf8'), { filename })
  const script = compileScript(descriptor, { id: 'route-tree-view-check', inlineTemplate: true })
  const component = loadFixture(script.content, {}, path.dirname(filename)).default

  const route = (id, status = 'NotStarted') => ({ id, gameId: 'g', name: id, description: null, color: '#5d82d8',
    type: 'character', lockCondition: null, status, playtime: 0 })
  const routes = [route('a'), route('b'), route('c'), route('d')]
  const tree = {
    version: 4,
    roots: [
      {
        id: 'n-a', type: 'route', routeId: 'a', x: 24, y: 24,
        children: [{
          id: 'n-f', type: 'fork', routeId: null, x: 200, y: 40,
          children: [
            { id: 'n-b', type: 'route', routeId: 'b', x: 420, y: 40, children: [] },
            { id: 'n-c', type: 'route', routeId: 'c', x: 200, y: 180, children: [] }
          ]
        }]
      },
      { id: 'n-d', type: 'route', routeId: 'd', x: 24, y: 300, children: [] }
    ]
  }
  const app = createSSRApp(component, { routes, tree })
  const html = await renderToString(app)
  assert.match(html, /class="route-fork"/)
  assert.doesNotMatch(html, /node-status-NotStarted|lucide-circle/)
  assert.equal((html.match(/class="route-node type-character"/g) || []).length, routes.length)
  const wire = html.match(/<path [^>]*d="(M [^"]+)"/)[1]
  assert.equal((wire.match(/M /g) || []).length, 3)
  // 概览上下各收紧 4px，不改变节点中线。
  const positioned = await renderToString(createSSRApp(component, {
    routes, tree: { version: 4, roots: [{ ...tree.roots[0], x: 9, y: 3, children: [] }] }
  }))
  assert.match(positioned, /left:9px;top:7px;/)
  assert.match(positioned, /class="tree-canvas overview"[^>]*height:46px/)
  routes[1].status = 'Playing'
  routes[2].status = 'Completed'
  routes[3].status = 'OnHold'
  const progress = await renderToString(createSSRApp(component, { routes, tree }))
  assert.doesNotMatch(progress, /lucide-circle|svg class="node-status"/)
  assert.doesNotMatch(progress, />\s*(未开始|游玩中|搁置中|已完成)\s*</)
  // 线路状态只影响节点，普通连线保持一致。
  const edgeLayer = markup => markup.match(/<svg class="edge-layer"[^>]*>([\s\S]*?)<\/svg>/)[1]
  assert.deepEqual(edgeLayer(progress).match(/<path [^>]+>/g), edgeLayer(html).match(/<path [^>]+>/g))
  assert.match(progress, /data-status="Playing"/)
  const preview = await renderToString(createSSRApp(component, { routes, tree, preview:true }))
  assert.match(preview, /个人线/)
  assert.doesNotMatch(preview, /data-status=|class="playing"/)
  assert.doesNotMatch(preview, /status-select|route-playtime/)
  const editor = await renderToString(createSSRApp(component, { routes, tree, preview:true, selectedPoint:'n-a' }))
  assert.match(editor, /aria-pressed="true"/)
  assert.match(editor, /aria-label="分叉"/)
  console.log('Passed: overview renders multiple roots, fork points, child edges, and all routes')
}
main().catch(error => { console.error(error); process.exitCode = 1 })
