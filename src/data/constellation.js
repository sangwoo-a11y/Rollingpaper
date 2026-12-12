// '혜린' 글씨를 그래프(꼭짓점 + 획)로 정의하고, 그 위에 메시지 별을 배치한다. (좌표 정규화 0~1, x: 가로, y: 세로)
// - constellation: 클릭 가능한 메시지 별. 개수는 메시지 수에 맞춰 정해진다(getLayouts(count)).
// - strokeSegments: 별·빈 점 사이의 선 구간 (need 조건, segmentOn / activeSegments 규칙으로 표시)
// - decorStars: 획을 따라 촘촘히 배치한 장식 별 (near = 가장 가까운 메시지 별 index)
// 배치는 두 가지: 세로 화면용(글자 2개를 세로로 쌓음)과, 가로로 누운 짧은 화면용(글자 2개를 가로로 나란히).
// 두 배치는 같은 획·같은 별 순서를 쓰고 글자 칸의 위치만 다르므로, 별 index 가 같아 열린 별 상태가 그대로 유지된다.
//
// 별 개수 = 메시지 수(최대 MAX_STARS)
// - 메시지가 MIN_STARS 개 이상이면 획 끝(꼭짓점)마다 별을 두고, 남는 별은 '별 사이 간격이 가장 긴 획'에 하나씩 더 넣는다.
// - 메시지가 그보다 적으면 꼭짓점 가운데 서로 멀리 떨어진 자리부터 골라 별을 둔다(획마다 최소 하나).
//   별이 없는 꼭짓점·교차점은 '빈 점'이 되고, 빈 점으로 이어진 획은 그 둘레의 별이 이어지면 같이 그려진다.
//   그래서 별이 몇 개든 모든 별을 열면 '혜린' 글자가 끝까지 완성된다.
export const CONSTELLATION_TEXT = '혜린'
export const MAX_STARS = 36

const ellipse = (cx, cy, rx, ry, n = 48) =>
  Array.from({ length: n }, (_, i) => {
    const a = -Math.PI / 2 + (i / n) * Math.PI * 2
    return [cx + rx * Math.cos(a), cy + ry * Math.sin(a)]
  })

// nodes: 이름 → [x, y] 또는 [x, y, 'j'](교차점: 별이 아니라 여러 획이 만나는 점)
// edges: [시작, 끝, 중간 꺾임점들?]. 시작과 끝이 같으면 닫힌 획(원).
// 원은 칸의 가로/세로 픽셀이 거의 같으므로 rx : ry = 1 : 1.05 정도로 맞춘다.
const HYE_O = ellipse(0.22, 0.665, 0.16, 0.17)
const GLYPHS = [
  // 혜: ㅎ(꼭지+가로획, 원) + ㅖ(ㅕ + ㅣ)
  {
    nodes: {
      L: [0.0, 0.27], J1: [0.22, 0.27, 'j'], T: [0.22, 0.02], R: [0.42, 0.27],
      O: HYE_O[0],
      Vt: [0.72, 0.04], J2: [0.72, 0.38, 'j'], K1: [0.56, 0.38], J3: [0.72, 0.64, 'j'], K2: [0.56, 0.64], Vb: [0.72, 0.96],
      It: [0.95, 0.0], Ib: [0.95, 1.0],
    },
    edges: [
      ['L', 'J1'], ['T', 'J1'], ['J1', 'R'],
      ['O', 'O', HYE_O.slice(1)],
      ['Vt', 'J2'], ['K1', 'J2'], ['J2', 'J3'], ['K2', 'J3'], ['J3', 'Vb'],
      ['It', 'Ib'],
    ],
  },
  // 린: ㄹ + ㅣ + ㄴ(받침)
  {
    nodes: {
      Ra: [0.04, 0.03], Rb: [0.62, 0.52],
      It: [0.88, 0.0], Ib: [0.88, 0.58],
      Na: [0.2, 0.72], Nb: [0.9, 1.0],
    },
    edges: [
      ['Ra', 'Rb', [[0.6, 0.03], [0.6, 0.275], [0.04, 0.275], [0.04, 0.52]]],
      ['It', 'Ib'],
      ['Na', 'Nb', [[0.2, 1.0]]],
    ],
  },
]

// 세로 화면: 글자 2개를 세로 중앙에 배치한다(폰 390x844 기준 한 칸 약 265 x 262px, 두 글자 사이 간격 약 84px).
// 칸은 화면의 (x0, 너비 w) x (y0[i], 높이 h) 영역.
const PORTRAIT = {
  yk: 2.1, // 별 영역 높이/너비(거리 계산용)
  decorStep: 0.026, // 장식 별 간격(너비 대비 ≈ 10px)
  decorSkip: 0.018,
  cell: (idx) => ({ x0: 0.171, w: 0.658, y0: [0.1, 0.49][idx], h: 0.3 }),
}

// 가로 화면(짧은 높이: 844x390, 932x430, 667x375 …): 별 영역이 높이의 약 2.1배 폭으로 고정(Sky.css)되어 있다고 보고,
// 글자 칸이 약 0.60 x 0.60 화면 높이의 정사각형이 되게 2개를 가로 중앙에 나란히 둔다(칸 폭 0.286 x 영역 폭 ≈ 0.60 높이).
const LANDSCAPE = {
  yk: 1 / 2.1,
  decorStep: 0.0125, // ≈ 10px
  decorSkip: 0.0086, // ≈ 7px
  cell: (idx) => ({ x0: [0.1865, 0.5465][idx], w: 0.267, y0: 0.13, h: 0.56 }),
}

const isJunction = (node) => node[2] === 'j'
const edgePath = (g, [from, to, mids = []]) => [g.nodes[from], ...mids, g.nodes[to]].map(([x, y]) => [x, y])
const polyLength = (pts, dist) => {
  let s = 0
  for (let i = 1; i < pts.length; i++) s += dist(pts[i - 1], pts[i])
  return s
}

// 획마다 안쪽 별 개수. 두 배치에서 같아야 하므로 글자 칸 좌표(가로세로 같은 비율)로 길이를 잰다.
const EDGES = GLYPHS.flatMap((g) =>
  g.edges.map((e) => ({
    len: polyLength(edgePath(g, e), (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1])),
    // 교차점끼리 잇는 획은 가운데에 별 자리를 하나 둔다
    min: isJunction(g.nodes[e[0]]) && isJunction(g.nodes[e[1]]) ? 1 : 0,
  })),
)

// 별 자리 후보(꼭짓점 + 교차점 사이 가운데 자리)를 읽는 순서대로. comp = 서로 이어진 획 묶음 번호.
// pos 는 자리 고르기용 좌표(세로 배치처럼 글자를 위아래로 쌓은 칸 좌표).
const CANDIDATES = (() => {
  const out = []
  let comp = 0
  let ei = 0
  GLYPHS.forEach((g, gi) => {
    const parent = Object.fromEntries(Object.keys(g.nodes).map((k) => [k, k]))
    const find = (k) => (parent[k] === k ? k : (parent[k] = find(parent[k])))
    for (const [u, v] of g.edges) parent[find(u)] = find(v)
    const compOf = {}
    const compId = (k) => (compOf[find(k)] ??= comp++)
    const seen = new Set()
    const at = ([x, y]) => [x, y + gi * 1.3]
    for (const e of g.edges) {
      const [u, v] = e
      if (!isJunction(g.nodes[u]) && !seen.has(u)) {
        seen.add(u)
        out.push({ key: `${gi}:${u}`, pos: at(g.nodes[u]), comp: compId(u) })
      }
      if (EDGES[ei].min) {
        const pts = edgePath(g, e)
        out.push({ key: `e${ei}`, pos: at([(pts[0][0] + pts.at(-1)[0]) / 2, (pts[0][1] + pts.at(-1)[1]) / 2]), comp: compId(u) })
      }
      if (!isJunction(g.nodes[v]) && !seen.has(v)) {
        seen.add(v)
        out.push({ key: `${gi}:${v}`, pos: at(g.nodes[v]), comp: compId(v) })
      }
      ei++
    }
  })
  return out
})()
export const MIN_STARS = CANDIDATES.length

// 별이 MIN_STARS 보다 적을 때 쓸 자리: 획 묶음마다 하나씩(묶음 가운데에 가까운 자리), 나머지는 이미 고른 자리에서 가장 먼 자리부터.
function pickSpots(n) {
  const d = (a, b) => Math.hypot(a.pos[0] - b.pos[0], a.pos[1] - b.pos[1])
  const chosen = []
  const comps = [...new Set(CANDIDATES.map((c) => c.comp))]
  for (const comp of comps) {
    if (chosen.length >= n) break
    const group = CANDIDATES.filter((c) => c.comp === comp)
    const cx = group.reduce((s, c) => s + c.pos[0], 0) / group.length
    const cy = group.reduce((s, c) => s + c.pos[1], 0) / group.length
    const mid = { pos: [cx, cy] }
    chosen.push(group.reduce((best, c) => (d(c, mid) < d(best, mid) ? c : best)))
  }
  while (chosen.length < n) {
    let best = null
    let bestD = -1
    for (const c of CANDIDATES) {
      if (chosen.includes(c)) continue
      const m = Math.min(...chosen.map((q) => d(c, q)))
      if (m > bestD) {
        bestD = m
        best = c
      }
    }
    chosen.push(best)
  }
  return new Set(chosen.map((c) => c.key))
}

function allocate(total) {
  const k = EDGES.map((e) => e.min)
  for (let extra = total - MIN_STARS; extra > 0; extra--) {
    let best = 0
    for (let i = 1; i < EDGES.length; i++) if (EDGES[i].len / (k[i] + 1) > EDGES[best].len / (k[best] + 1)) best = i
    k[best]++
  }
  return k
}

function build(layout, interior, spots) {
  const { yk, decorStep, decorSkip, cell } = layout
  const dist = (a, b) => Math.hypot(a[0] - b[0], (a[1] - b[1]) * yk)

  const lengths = (pts) => {
    const cum = [0]
    for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + dist(pts[i - 1], pts[i]))
    return cum
  }

  const pointAt = (pts, cum, d) => {
    for (let i = 1; i < pts.length; i++) {
      if (d <= cum[i] || i === pts.length - 1) {
        const t = (d - cum[i - 1]) / (cum[i] - cum[i - 1] || 1)
        return [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * t, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * t]
      }
    }
    return pts[0]
  }

  // 거리 d0~d1 구간의 하위 polyline
  const slice = (pts, cum, d0, d1) => {
    const out = [pointAt(pts, cum, d0)]
    for (let i = 1; i < pts.length - 1; i++) if (cum[i] > d0 && cum[i] < d1) out.push(pts[i])
    out.push(pointAt(pts, cum, d1))
    return out
  }

  const stars = []
  const pieces = [] // { u, v, pts } (u/v = { star } 또는 { p }: 별 또는 빈 점)
  const decor = []
  let pointCount = 0
  let edgeIndex = 0
  const isStarSpot = (key) => !spots || spots.has(key)

  for (let gi = 0; gi < GLYPHS.length; gi++) {
    const g = GLYPHS[gi]
    const c = cell(gi)
    const map = ([x, y]) => [c.x0 + x * c.w, c.y0 + y * c.h]
    const ref = {} // 꼭짓점 이름 → { star } | { j }
    const nodeRef = (name) => {
      if (ref[name]) return ref[name]
      const n = g.nodes[name]
      if (isJunction(n) || !isStarSpot(`${gi}:${name}`)) ref[name] = { p: pointCount++ }
      else {
        const [x, y] = map(n)
        ref[name] = { star: stars.length }
        stars.push({ x: +x.toFixed(4), y: +y.toFixed(4) })
      }
      return ref[name]
    }

    for (const e of g.edges) {
      const ei = edgeIndex++
      const k = spots && EDGES[ei].min && !isStarSpot(`e${ei}`) ? 0 : interior[ei]
      const pts = edgePath(g, e).map(map)
      const cum = lengths(pts)
      const total = cum[cum.length - 1]

      // 별 순서: 획의 시작 꼭짓점 → 획 안쪽 별 → 끝 꼭짓점 (읽는 순서에 가깝게)
      const stops = [{ d: 0, ref: nodeRef(e[0]) }]
      for (let i = 1; i <= k; i++) {
        const d = (i / (k + 1)) * total
        const [x, y] = pointAt(pts, cum, d)
        stops.push({ d, ref: { star: stars.length } })
        stars.push({ x: +x.toFixed(4), y: +y.toFixed(4) })
      }
      stops.push({ d: total, ref: nodeRef(e[1]) })
      for (let i = 1; i < stops.length; i++) {
        pieces.push({ u: stops[i - 1].ref, v: stops[i].ref, pts: slice(pts, cum, stops[i - 1].d, stops[i].d) })
      }

      const closed = e[0] === e[1]
      const steps = Math.max(1, Math.round(total / decorStep))
      const upto = closed ? steps - 1 : steps
      for (let i = 0; i <= upto; i++) {
        const p = pointAt(pts, cum, (i / steps) * total)
        if (!decor.some((q) => dist(p, [q.x, q.y]) < decorStep * 0.45)) decor.push({ x: p[0], y: p[1] })
      }
    }
  }

  // 빈 점끼리 이어진 덩어리(region)와, 그 덩어리에 바로 닿는 별들(peers)
  const region = Array.from({ length: pointCount }, (_, i) => i)
  const findR = (i) => (region[i] === i ? i : (region[i] = findR(region[i])))
  for (const { u, v } of pieces) if (u.p != null && v.p != null) region[findR(u.p)] = findR(v.p)
  const peers = new Map()
  for (const { u, v } of pieces) {
    for (const [a, b] of [[u, v], [v, u]]) {
      if (a.p == null || b.star == null) continue
      const r = findR(a.p)
      if (!peers.has(r)) peers.set(r, new Set())
      peers.get(r).add(b.star)
    }
  }
  // 끝의 조건: 별이면 그 별이 이어졌을 때. 빈 점이면 그 덩어리에 닿은 별이 2개(1개뿐이면 1개) 이상 이어졌을 때.
  // 별이 하나도 닿지 않은 덩어리는 모든 별이 이어졌을 때(피날레).
  const need = (end) => {
    if (end.star != null) return { stars: [end.star], min: 1 }
    const ps = [...(peers.get(findR(end.p)) ?? [])].sort((x, y) => x - y)
    if (ps.length === 0) return { stars: stars.map((_, i) => i), min: stars.length }
    return { stars: ps, min: Math.min(2, ps.length) }
  }

  const segments = pieces.map((piece, i) => {
    let { u, v, pts } = piece
    // 별-빈 점 간선은 별 쪽에서 빈 점 쪽으로 향하도록 정렬(3D 선 그리기 방향)
    if (u.star == null && v.star != null) {
      ;[u, v] = [v, u]
      pts = [...pts].reverse()
    }
    return { id: `s${i}`, need: [need(u), need(v)], pts }
  })

  return {
    constellation: stars,
    strokeSegments: segments.map(({ pts, ...rest }) => ({
      ...rest,
      d: 'M' + pts.map(([x, y]) => `${(x * 100).toFixed(2)} ${(y * 100).toFixed(2)}`).join('L'),
    })),
    decorStars: decor
      .map((p, id) => {
        let near = 0
        let min = Infinity
        for (let k = 0; k < stars.length; k++) {
          const d = dist([p.x, p.y], [stars[k].x, stars[k].y])
          if (d < min) {
            min = d
            near = k
          }
        }
        return { id, x: +p.x.toFixed(4), y: +p.y.toFixed(4), near, skip: min < decorSkip }
      })
      .filter((p) => !p.skip),
  }
}

// 선 구간은 양 끝의 조건(need)이 모두 맞을 때 그려진다.
export function segmentOn(seg, isLinked) {
  return seg.need.every(({ stars, min }) => {
    let n = 0
    for (const i of stars) if (isLinked(i) && ++n >= min) return true
    return false
  })
}

export function activeSegments(layout, linked, count = layout.constellation.length) {
  const has = typeof linked === 'function' ? linked : (i) => linked.has(i)
  const isLinked = (i) => i < count && has(i)
  return layout.strokeSegments.filter((s) => segmentOn(s, isLinked))
}

// 메시지 count 개에 맞춘 세로/가로 배치. 별은 count 개(1~MAX_STARS).
const cache = new Map()
export function getLayouts(count) {
  const total = Math.min(MAX_STARS, Math.max(1, count))
  if (!cache.has(total)) {
    const spots = total < MIN_STARS ? pickSpots(total) : null
    const interior = spots ? EDGES.map((e) => e.min) : allocate(total)
    cache.set(total, { portrait: build(PORTRAIT, interior, spots), landscape: build(LANDSCAPE, interior, spots) })
  }
  return cache.get(total)
}
