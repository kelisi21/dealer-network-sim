import { projectAt } from './camera.mjs?v=4'

const PLOT = '#d4dec2'
const ROAD = '#a2afab'
const MARK = '#f5efda'
const PALETTES = {
  hub: { top: '#a7c7b6', front: '#779c8d', side: '#5b8279', glow: '#92c5ab' },
  retail: { top: '#e2c091', front: '#af8e6b', side: '#977b62', glow: '#d8aa70' },
  service: { top: '#b3cad5', front: '#85a4ad', side: '#6c8c97', glow: '#99bec9' },
  closed: { top: '#c8cbb9', front: '#a1ae9f', side: '#8c9b8e', glow: '' },
  block: { top: '#c6d1bd', front: '#adbaa9', side: '#8b9d91', glow: '' },
}

const point = (x, y, z = 0) => projectAt(450, 54, 26, x, y, z)

function polygon(context, points, fill, stroke) {
  context.beginPath()
  points.forEach(([x, y], i) => i ? context.lineTo(x, y) : context.moveTo(x, y))
  context.closePath()
  if (fill) {
    context.fillStyle = fill
    context.fill()
  }
  if (stroke) {
    context.strokeStyle = stroke
    context.stroke()
  }
}

function line(context, start, end, stroke, width = 1) {
  context.lineWidth = width
  context.beginPath()
  context.moveTo(...start)
  context.lineTo(...end)
  context.strokeStyle = stroke
  context.stroke()
  context.lineWidth = 1
}

function ground(context, x, y, width, depth, fill, stroke) {
  polygon(context, [point(x, y), point(x + width, y), point(x + width, y + depth), point(x, y + depth)], fill, stroke)
}

function building(context, x, y, w, d, height, colors, windows = true) {
  ground(context, x + 0.22, y + 0.26, w + 0.2, d + 0.2, '#62736538')
  const a = point(x, y, height)
  const b = point(x + w, y, height)
  const c = point(x + w, y + d, height)
  const e = point(x, y + d, height)
  polygon(context, [b, c, point(x + w, y + d), point(x + w, y)], colors.side)
  polygon(context, [e, c, point(x + w, y + d), point(x, y + d)], colors.front)
  polygon(context, [a, b, c, e], colors.top, '#b9cdd130')
  if (windows && height > 15) {
    for (let offset = 0.12; offset < w - 0.3; offset += 0.46) {
      const left = x + offset
      const right = left + 0.33
      polygon(context, [point(left, y + d, height * 0.65), point(right, y + d, height * 0.65),
        point(right, y + d, height * 0.22), point(left, y + d, height * 0.22)], '#668981')
      if (colors.glow) line(context, point(left, y + d + 0.01, height * 0.61), point(right, y + d + 0.01, height * 0.61), colors.glow)
    }
    line(context, e, c, '#d2e0dd68', 1.5)
  }
}

function car(context, x, y, color, across = false) {
  const palette = { top: color, side: '#354654', front: '#637582' }
  const width = across ? 0.27 : 0.54
  const depth = across ? 0.54 : 0.27
  building(context, x, y, width, depth, 4, palette, false)
  const start = point(x + width * 0.25, y + depth * 0.25, 6)
  const end = point(x + width * 0.72, y + depth * 0.72, 6)
  line(context, start, end, '#1b3041', 2.5)
}

function tree(context, x, y) {
  const [cx, cy] = point(x, y)
  context.fillStyle = '#68856740'
  context.beginPath()
  context.ellipse(cx + 4, cy + 1, 10, 4, -0.18, 0, Math.PI * 2)
  context.fill()
  line(context, [cx, cy], [cx, cy - 11], '#8f825e', 2)
  polygon(context, [[cx, cy - 25], [cx + 8, cy - 13], [cx + 5, cy - 7], [cx - 6, cy - 10], [cx - 8, cy - 16]], '#82a16e')
  polygon(context, [[cx, cy - 25], [cx, cy - 12], [cx - 6, cy - 10], [cx - 8, cy - 16]], '#a9c08b')
}

function lot(context, { x, y, w, d, palette, height, open }) {
  ground(context, x - 0.55, y - 0.52, w + 1.1, d + 1.7, '#e5e5d0', '#8ea39870')
  ground(context, x - 0.45, y + d + 0.01, w + 0.9, 0.96, '#babfb3')
  for (let offset = 0; offset <= w; offset += 0.51) {
    line(context, point(x + offset, y + d + 0.2), point(x + offset, y + d + 0.82), '#91a0a477')
  }
  building(context, x, y, w, d, height, palette)
  if (open) {
    car(context, x + 0.15, y + d + 0.24, '#d5e5ed', true)
    car(context, x + 0.67, y + d + 0.22, palette.glow, true)
    car(context, x + 1.70, y + d + 0.23, '#d8b187', true)
  }
}

const ACCESS = {
  hub: [[4.0,11.68],[4.0,12.65],[7.94,12.65]],
  retail: [[11.5,4.53],[11.5,7.23],[7.94,7.23]],
  service: [[11.55,12.10],[11.55,12.65],[7.94,12.65]],
}

function drawRoute(ctx, from, to, progress, order) {
  if (!ACCESS[from] || !ACCESS[to]) return
  const path = [...ACCESS[from], ...[...ACCESS[to]].reverse()].map((pos)=>point(...pos,4))
  const lengths = path.slice(1).map(([x,y],i)=>Math.hypot(x-path[i][0],y-path[i][1]))
  const color = order ? '#49908b' : '#bd7b36'
  ctx.setLineDash([5,4])
  for (let i=1;i<path.length;i+=1) line(ctx,path[i-1],path[i],color,2.5)
  ctx.setLineDash([])
  let left = Math.min(1,Math.max(0,progress))*lengths.reduce((sum,n)=>sum+n,0)
  let i=0
  while(i+1<lengths.length && left>lengths[i]) { left-=lengths[i]; i+=1 }
  const fraction = lengths[i] ? left/lengths[i] : 0
  const [x,y] = path[i].map((v,j)=>v+(path[i+1][j]-v)*fraction)
  ctx.fillStyle = '#f7f8e9'
  ctx.strokeStyle = color
  ctx.lineWidth=2
  ctx.beginPath()
  ctx.roundRect(x-10,y-9,20,15,4)
  ctx.fill()
  ctx.stroke()
  ctx.fillStyle=color
  ctx.fillRect(x-5,y-4,order?8:7,5)
  if (!order) ctx.fillRect(x+3,y-2,4,3)
  ctx.lineWidth=1
}

export function drawMap(canvas, state, selected, frame = null, tick = state.tick) {
  const context = canvas.getContext('2d')
  context.setTransform(canvas.width / 900, 0, 0, canvas.height / 414, 0, 0)
  context.fillStyle='#e9eddd'
  context.fillRect(0,0,900,414)

  for (let x = 12; x < 900; x += 20) {
    for (let y = 12; y < 414; y += 20) {
      context.fillStyle = '#809b751f'
      context.fillRect(x, y, 1, 1)
    }
  }

  polygon(context, [point(0, 16), point(16, 16), point(16, 0),
    point(16, 0, -10), point(16, 16, -10), point(0, 16, -10)], '#b8c4a8', '#a7b39e')
  ground(context, 0, 0, 16, 16, PLOT, '#afbc9f')
  for (let tile = 1; tile < 16; tile += 1) {
    line(context, point(tile, 0), point(tile, 16), '#819d7717')
    line(context, point(0, tile), point(16, tile), '#819d7717')
  }
  ground(context, 7.15, 0, 1.55, 16, ROAD, '#72899352')
  ground(context, 0, 6.45, 16, 1.55, ROAD, '#72899352')
  context.setLineDash([8, 9])
  line(context, point(7.93, 0.12), point(7.93, 15.85), MARK)
  line(context, point(0.12, 7.23), point(15.85, 7.23), MARK)
  context.setLineDash([])
  for (let stripe = 0; stripe < 6; stripe += 1) {
    line(context, point(7.33 + stripe * 0.22, 5.77), point(7.33 + stripe * 0.22, 6.2), '#8a9ea2', 2.5)
  }

  for (const [x, y, w, d, h] of [
    [1.2, 1.7, 2.1, 2.3, 31], [3.8, 1.2, 1, 1.3, 47], [4.8, 3.2, 1.35, 1.3, 19],
    [12.7, 0.55, 1.64, 1.25, 46], [14.2, 3.15, 1.1, 1.9, 25], [10, 1, 1.2, 0.8, 18],
    [0.7, 8.8, 0.9, 1.4, 31], [0.9, 12.6, 1.4, 1.55, 30], [3.1, 14.3, 1.1, 0.95, 21],
    [10.2, 13.85, 1.34, 1.3, 27], [13.7, 14.1, 1.45, 1.1, 23], [14.5, 9.55, 0.9, 1.55, 31],
  ]) building(context, x, y, w, d, h, PALETTES.block)
  for (const [x, y] of [
    [0.8, 5.6], [1.6, 5.5], [2.6, 5.7], [3.7, 5.6], [6.55, 0.9], [6.55, 2.3],
    [9.19, 6.1], [10.9, 5.9], [13.0, 6.0], [15.2, 6.1], [6.57, 12.7], [6.6, 14.4],
    [9.2, 9.0], [9.2, 11.0], [9.2, 13], [12.4, 13.65], [15.3, 14.5],
  ]) tree(context, x, y)

  const lots = [
    { id: 'retail', x: 10.32, y: 2.65, w: 2.85, d: 1.9, height: 29 },
    { id: 'hub', x: 2.55, y: 9.12, w: 3.5, d: 2.6, height: 42 },
    { id: 'service', x: 10.2, y: 9.55, w: 3.6, d: 2.55, height: 30 },
  ]
  for (const { id, ...plot } of lots) {
    const open = Boolean(state.stores[id])
    if (selected === id) {
      const { x, y, w, d } = plot
      context.shadowColor = PALETTES[id].glow
      context.shadowBlur = 12
      ground(context, x - 0.7, y - 0.69, w + 1.4, d + 2.05, '#f7ecd0', '#967b51')
      context.shadowBlur = 0
    }
    lot(context, { ...plot, open, height: open ? plot.height : plot.height*.68,
      palette: open ? PALETTES[id] : PALETTES.closed })
  }
  car(context, 7.50, 1.20, '#98afb8', true)
  car(context, 8.06, 4.68, '#7fc4c9', true)
  car(context, 2.0, 6.7, '#d6b991')
  car(context, 13.3, 7.4, '#aac9de')
  if (state.opened) {
    car(context, 8.13, 13.07, '#d4dedf', true)
    car(context, 5.7, 7.43, '#83d5d4')
  }
  const visual=frame?.event.visual
  for (const shipment of state.shipments.filter(({source})=>source).slice(0,4)) {
    if (visual?.job===shipment.jobId) continue
    const departed=shipment.departed ?? shipment.eta-5
    drawRoute(context,shipment.source,shipment.shop,(tick-departed)/Math.max(1,shipment.eta-departed),false)
  }
  if (visual?.from && visual.to) {
    const progress = visual.kind==='partsArrive' && !frame.replay ? 1 : frame.progress
    drawRoute(context,visual.from,visual.to,progress,visual.kind==='handoff')
  }
}
