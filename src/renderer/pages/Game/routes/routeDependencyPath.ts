import type { RouteLayoutNode, RouteTreeLayout } from './routeTree'

interface Point { x: number; y: number }
interface Rect { left: number; top: number; right: number; bottom: number }
interface DependencyEdge {
  from: RouteLayoutNode
  to: RouteLayoutNode
  completed: boolean
}
interface Port extends Point { tip: Point; horizontal: boolean }
interface Step extends Point { cost: number; horizontal: boolean; next: Step | null }
interface Branch { edge: DependencyEdge; steps: Step[] }

const distance = (a: Point, b: Point) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y)
const bendCost = 26

function ports(node: RouteLayoutNode, gap: number): Port[] {
  const x = node.x + node.width / 2
  const y = node.y + node.height / 2
  // 箭头尖端留在选中描边外侧。
  const inset = Math.min(4, gap / 3)
  return [
    { x: node.x - gap, y, tip: { x: node.x - inset, y }, horizontal: true },
    { x: node.x + node.width + gap, y, tip: { x: node.x + node.width + inset, y }, horizontal: true },
    { x, y: node.y - gap, tip: { x, y: node.y - inset }, horizontal: false },
    { x, y: node.y + node.height + gap, tip: { x, y: node.y + node.height + inset }, horizontal: false }
  ]
}

// 以节点安全边界和端口为网格，按距离和转弯次数从目标向外搜索。
// 每个交点只保留一条回到目标的路径，分支相遇后自然共用下游线段。
function search(edges: DependencyEdge[], layout: RouteTreeLayout, gap: number): Branch[] {
  const boxes = layout.nodes.map(n => ({
    left: n.x - gap, right: n.x + n.width + gap,
    top: n.y - gap, bottom: n.y + n.height + gap
  }))
  const inside = (p: Point) => p.x >= 2 && p.y >= 2 && p.x <= layout.width - 2 && p.y <= layout.height - 2
  const available = (node: RouteLayoutNode) => ports(node, gap).filter(p =>
    inside(p) && !boxes.some(b => p.x > b.left && p.x < b.right && p.y > b.top && p.y < b.bottom))
  const starts = available(edges[0].to)
  const ends = edges.map(edge => ({ edge, ports: available(edge.from) }))
  const all = starts.concat(ends.flatMap(end => end.ports))
  const axis = (values: number[]) => {
    const coords = [...new Set(values)].sort((a, b) => a - b)
    return new Map(coords.map((v, i) => [v, [coords[i - 1], coords[i + 1]]]))
  }
  const xs = axis([...boxes.flatMap(b => [b.left, b.right]), ...all.map(p => p.x)])
  const ys = axis([...boxes.flatMap(b => [b.top, b.bottom]), ...all.map(p => p.y)])
  // 邻接点之间没有其它矩形边界，用中点即可判断整段是否可通行。
  const rows = new Map<number, Rect[]>()
  const cols = new Map<number, Rect[]>()
  function clear(a: Point, b: Point, horizontal: boolean) {
    const cache = horizontal ? rows : cols
    const line = horizontal ? a.y : a.x
    if (!cache.has(line)) cache.set(line, boxes.filter(r => horizontal
      ? line > r.top && line < r.bottom : line > r.left && line < r.right))
    const mid = horizontal ? (a.x + b.x) / 2 : (a.y + b.y) / 2
    return !cache.get(line)!.some(r => horizontal ? mid > r.left && mid < r.right : mid > r.top && mid < r.bottom)
  }

  const key = (p: Point) => `${p.x},${p.y}`
  const pending = new Set(ends.flatMap(end => end.ports.map(key)))
  const seen = new Map<string, Step>()
  const queue: Step[] = []
  // 最小堆避免每次扩展网格都要重新排序。
  function push(step: Step) {
    let i = queue.length
    while (i > 0) {
      const parent = (i - 1) >> 1
      if (queue[parent].cost <= step.cost) break
      queue[i] = queue[parent]
      i = parent
    }
    queue[i] = step
  }
  function pop() {
    const first = queue[0]
    const last = queue.pop()!
    if (queue.length) {
      let i = 0
      while (2 * i + 1 < queue.length) {
        let child = 2 * i + 1
        if (queue[child + 1]?.cost < queue[child].cost) child++
        if (last.cost <= queue[child].cost) break
        queue[i] = queue[child]
        i = child
      }
      queue[i] = last
    }
    return first
  }
  for (const p of starts) {
    push({ x: p.x, y: p.y, horizontal: p.horizontal, cost: 0,
      next: { ...p.tip, horizontal: p.horizontal, cost: 0, next: null } })
  }
  // 极大的手工布局不应在一次点击中遍历整个笛卡尔积。
  while (pending.size && queue.length && seen.size < 60000) {
    const step = pop()
    const id = key(step)
    if (seen.has(id)) continue
    seen.set(id, step)
    pending.delete(id)
    const visit = (p: Point, horizontal: boolean) => {
      if (!inside(p) || seen.has(key(p)) || !clear(step, p, horizontal)) return
      const cost = step.cost + distance(step, p) + (horizontal === step.horizontal ? 0 : bendCost)
      push({ ...p, cost, horizontal, next: step })
    }
    for (const x of xs.get(step.x)!) if (x !== undefined) visit({ x, y: step.y }, true)
    for (const y of ys.get(step.y)!) if (y !== undefined) visit({ x: step.x, y }, false)
  }

  const branches: Branch[] = []
  for (const end of ends) {
    let best: Step | undefined
    for (const port of end.ports) {
      const next = seen.get(key(port))
      if (!next) continue
      const cost = next.cost + (next.horizontal === port.horizontal ? 0 : bendCost)
      if (!best || cost < best.cost) best = { ...port.tip, horizontal: port.horizontal, cost, next }
    }
    if (!best) continue
    const steps: Step[] = []
    for (let s: Step | null = best; s; s = s.next) steps.push(s)
    branches.push({ edge: end.edge, steps })
  }
  return branches
}

function roundedPath(points: Point[], gap: number) {
  const line = (p: Point) => `${p.x} ${p.y}`
  const offset = (a: Point, b: Point, r: number) => ({
    x: a.x + Math.sign(b.x - a.x) * r, y: a.y + Math.sign(b.y - a.y) * r
  })
  let d = 'M ' + line(points[0])
  for (let i = 1; i < points.length - 1; i++) {
    const a = points[i - 1], b = points[i], c = points[i + 1]
    const r = Math.min(7, gap / 2, distance(a, b) / 2, distance(b, c) / 2)
    d += ` L ${line(offset(b, a, r))} Q ${line(b)} ${line(offset(b, c, r))}`
  }
  return d + ' L ' + line(points[points.length - 1])
}

export function buildDependencyBus(edges: DependencyEdge[], layout: RouteTreeLayout, unlocked: boolean) {
  const paths: { id: string; path: string; points: Point[]; completed: boolean; arrow: boolean }[] = []
  const obstacles: Rect[] = []
  if (!edges.length) return { paths, obstacles }
  // 优先在卡片外侧留出完整的折返空间。窄缝里的短直线只剩箭头，难以辨认前置方向。
  let gap = 32
  let branches = search(edges, layout, gap)
  // 窄缝逐级缩小留白；完全重叠时宁可保留面板里的条件，也不穿过卡片。
  for (const smaller of [24, 20, 12, 6, 2]) {
    if (branches.length === edges.length) break
    if (smaller >= gap) continue
    const retry = search(edges, layout, smaller)
    if (retry.length > branches.length) {
      gap = smaller
      branches = retry
    }
  }

  // 在汇合点分段，共用线段只绘制一次，避免虚线叠成实线。
  const counts = new Map<Step, number>()
  for (const { steps } of branches) {
    for (const step of steps) counts.set(step, (counts.get(step) ?? 0) + 1)
  }
  const drawn = new Set<Step>()
  for (const { edge, steps } of branches) {
    let points: Point[] = []
    for (const step of steps) {
      if (!step.next || drawn.has(step)) break
      drawn.add(step)
      const previous = points[points.length - 1]
      if (!previous || step.horizontal !== (previous.y === step.y)) points.push({ x: step.x, y: step.y })
      if (step.next.next && counts.get(step) === counts.get(step.next)) continue
      points.push({ x: step.next.x, y: step.next.y })
      const arrow = !step.next.next
      const completed = counts.get(step)! > 1 ? unlocked : edge.completed
      paths.push({ id: String(paths.length), path: roundedPath(points, gap), points, completed, arrow })
      for (let i = 1; i < points.length; i++) {
        const a = points[i - 1], b = points[i]
        obstacles.push({ left: Math.min(a.x, b.x) - 8, top: Math.min(a.y, b.y) - 8,
          right: Math.max(a.x, b.x) + 8, bottom: Math.max(a.y, b.y) + 8 })
      }
      points = []
    }
  }
  return { paths, obstacles }
}
