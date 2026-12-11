const path = require('node:path')
const { buildSync } = require('esbuild')

const root = path.resolve(__dirname, '..')

// 只编译项目源码。原生模块由运行时加载，测试替身仅对当前 fixture 生效。
module.exports = function loadFixture(contents, mocks = {}, resolveDir = root) {
  const compiled = buildSync({
    stdin: { contents, loader: 'ts', resolveDir },
    bundle: true,
    platform: 'node',
    packages: 'external',
    external: Object.keys(mocks),
    format: 'cjs',
    write: false,
    tsconfig: path.join(root, 'tsconfig.json')
  }).outputFiles[0].text

  const fixture = { exports: {} }
  const localRequire = id => Object.hasOwn(mocks, id) ? mocks[id] : require(id)
  new Function('module', 'exports', 'require', compiled)(fixture, fixture.exports, localRequire)
  return fixture.exports
}
