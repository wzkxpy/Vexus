const EROGAME_OFFICIAL_URL = 'https://erogamescape.org/~ap2/ero/toukei_kaiseki'
// 暂停使用镜像 https://koko.kyara.top ，其 301 跳转会丢失评分查询的 POST 请求体。

export function gamePageUrl(id: string) {
  if (!/^\d+$/.test(id)) throw new Error('批评空间 ID 应为纯数字')
  return EROGAME_OFFICIAL_URL + '/game.php?game=' + id
}

export function parseGameMedian(rows: string[][]): number | undefined {
  for (const [index, cells] of rows.entries()) {
    const column = cells.findIndex(cell => /^(?:得点)?中央値[:：]?$/.test(cell.replace(/\s/g, '')))
    if (column < 0) continue
    // 详情页可能按行展示，或将统计项放在同一行表头中。避免误取平均值。
    const adjacent = cells[column + 1]
    const horizontal = cells.some(cell => /^(平均値|データ数|標準偏差)$/.test(cell))
    const value = horizontal ? rows[index + 1]?.[column] : adjacent
    const match = value?.trim().match(/^(\d{1,3}(?:\.\d+)?)\s*点?$/)
    if (match && Number(match[1]) <= 100) return Number(match[1])
    return undefined
  }
}
