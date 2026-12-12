import { dayOf, jobsInSlots, jobStatus, needsPart, shopUpgrade, incomingPart, moment } from './game.mjs?v=15'
import { ROLES, experienced } from './career.mjs?v=1'
import { GROUND_SLOPE, projectAt } from './camera.mjs?v=10'
import { NEW_ENERGY_MODELS, VEHICLES, vehicleImage } from './vehicles.mjs?v=4'
import { SCENE_WIDTH, SCENE_HEIGHT, SHOPS, followPath, parkedHeading, shopMotion } from './shop-layout.mjs?v=13'
import { vehicleRenderer } from './vehicle-renderer.mjs?v=11'
import { boxOutline, groundOutline, hitGeometry, vehicleHit } from './scene-hit.mjs?v=13'
export { SCENE_WIDTH, SCENE_HEIGHT } from './shop-layout.mjs?v=13'

const SCENE_COLORS = {
  ground: '#c5d0b5', wall: '#eeeae0',
}
const HEIGHT_SCALE = Math.sqrt(2 * (1 - GROUND_SLOPE ** 2))
const APRON_DEPTH = .72
const FLOOR_MARKS = {
  showroom: ['展厅', '#dce7db', '#30584b'],
  delivery: ['提车区', '#e5e5cf', '#4e573b'],
  repair: ['维修区', '#d6e0d7', '#304d47'],
  parts: ['零件库', '#dce6d9', '#304f44'],
  trial: ['试驾位', '#dce5d0', '#395342'],
  intake: ['维修登记', '#dce5d0', '#395342'],
  waiting: ['等候区', '#dce5d0', '#395342'],
  garage: ['待售车库', '#506968', '#f7f8e9'],
}

const LABELS = {
  open: '开门营业', testOut: '顾客出发试开', testReturn: '顾客试开后回店', intake: '车辆到店登记维修',
  customerIn: '客户进入展厅',
  deliveryStart: '新车开到提车区', deliveryDone: '车主检查后开走新车', repairStart: '车开上维修台，技师开始工作',
  repairDone: '修好并检查完毕，车主来取车', partsSent: '零件已发出', partsArrive: '零件送到店里',
  stockArrive: '订购的新车到店', upgrade: '新设备就位', handoff: '首店接到订单，准备新车',
}

export const replayable = (event) => ['deliveryDone', 'repairDone', 'testReturn', 'partsArrive', 'handoff'].includes(event.visual?.kind)
export const hasRoute = (event) => Boolean(event.visual?.from && event.visual?.to)
export const motionTitle = (event) => event.visual.kind === 'repairWait'
  ? event.visual.waitingSlot === undefined ? '车辆去场外等候' : '车辆驶入等候车位'
  : LABELS[event.visual.kind] ?? event.title
export const motionDuration = (event) => event.visual.kind === 'open' ? 2400 : 3200

export function clipFrame(clip, now) {
  if (!clip) return null
  let elapsed = (clip.pausedAt ?? now) - clip.start
  for (const step of clip.steps) {
    const { duration } = step
    if (elapsed < duration) return { ...step, progress: Math.max(0, elapsed / duration), replay: clip.replay }
    elapsed -= duration
  }
  return null
}

const project = (layout, x, y, z = 0) => projectAt(layout.ox, layout.oy, layout.scale, x, y, z)
const shade = (fill, factor) => '#' + [1, 3, 5].map((i) =>
  Math.min(255, Math.round(parseInt(fill.slice(i, i + 2), 16) * factor)).toString(16).padStart(2, '0')).join('')
const carArt = new Map()
const artworkRequests = new Map()

function loadArtwork(model) {
  if (!artworkRequests.has(model)) {
    const img = new Image()
    img.src = vehicleImage(model)
    artworkRequests.set(model, img.decode().then(() => carArt.set(model,img), () => {}))
  }
  return artworkRequests.get(model)
}

function shape(ctx, points, fill, stroke) {
  ctx.beginPath()
  for (const [i, point] of points.entries()) i ? ctx.lineTo(...point) : ctx.moveTo(...point)
  ctx.closePath()
  ctx.fillStyle = fill
  ctx.fill()
  if (stroke) { ctx.strokeStyle = stroke; ctx.stroke() }
}

function line(ctx, from, to, color, width = 1) {
  ctx.beginPath()
  ctx.moveTo(...from)
  ctx.lineTo(...to)
  ctx.strokeStyle = color
  ctx.lineWidth = width
  ctx.stroke()
  ctx.lineWidth = 1
}

function oval(ctx, x, y, rx, ry, color) {
  ctx.beginPath()
  ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2)
  ctx.fillStyle = color
  ctx.fill()
}

function tile(ctx, l, x, y, w, d, color, z = 0) {
  shape(ctx, [project(l, x, y, z), project(l, x+w, y, z), project(l, x+w, y+d, z), project(l, x, y+d, z)], color)
}

function box(ctx, l, x, y, w, d, height, color, z = 0) {
  const above = (dx, dy) => project(l, x+dx, y+dy, z+height)
  const below = (dx, dy) => project(l, x+dx, y+dy, z)
  const a=above(0,0), b=above(w,0), c=above(w,d), e=above(0,d)
  shape(ctx, [b,c,below(w,d),below(w,0)], shade(color,.73))
  shape(ctx, [e,c,below(w,d),below(0,d)], shade(color,.88))
  shape(ctx, [a,b,c,e], color)
  line(ctx, e, c, '#ffffff60')
}

let grain
function pavedSurface(ctx, l, x, y, w, d, color, z = 0, endZ = z) {
  if (!grain) {
    grain = document.createElement('canvas')
    grain.width = grain.height = 96
    const grit = grain.getContext('2d')
    const pixels = grit.createImageData(96,96)
    let seed = 321421
    for (let i = 0; i < pixels.data.length; i += 4) {
      seed = (Math.imul(seed,1664525) + 1013904223) >>> 0
      const value = seed & 256 ? 238 : 42
      pixels.data.set([value,value,value,seed >>> 27],i)
    }
    grit.putImageData(pixels,0,0)
  }
  const pattern = ctx.createPattern(grain,'repeat')
  pattern.setTransform(new DOMMatrix().scale(.022))
  const grade = (endZ-z)/d
  ctx.save()
  ctx.transform(l.scale,l.scale*GROUND_SLOPE,-l.scale,l.scale*GROUND_SLOPE-grade,l.ox,l.oy-z+y*grade)
  ctx.fillStyle = color
  ctx.fillRect(x,y,w,d)
  ctx.fillStyle = pattern
  ctx.fillRect(x,y,w,d)
  ctx.restore()
}

function windowPane(ctx,l,from,to) {
  const a = project(l,...from,48), b = project(l,...to,48)
  const c = project(l,...to,23), d = project(l,...from,23)
  const glass = ctx.createLinearGradient(...a,...d)
  glass.addColorStop(0,'#c0d6d8')
  glass.addColorStop(.54,'#99b9c1')
  glass.addColorStop(1,'#77959b')
  shape(ctx,[a,b,c,d],glass,'#697c79')
  line(ctx,d,c,'#f9f7ea',1.7)
  const mid = [(from[0]+to[0])/2,(from[1]+to[1])/2]
  line(ctx,project(l,...mid,47),project(l,...mid,24),'#dce1d8',1.4)
}

function tree(ctx, l, x, y, scale = 1) {
  const [cx, cy] = project(l,x,y)
  ctx.save()
  ctx.filter = 'blur(2px)'
  oval(ctx,cx+8,cy+9,22*scale,9*scale,'#394d3e38')
  ctx.restore()
  line(ctx,[cx,cy],[cx,cy-29*scale],'#7c6a53',3.4*scale)
  for (const [dx,dy,rx,ry,color] of [[0,-29,15,15,'#596f51'],[9,-31,12,13,'#708b5a'],[-9,-34,10,12,'#7a935f'],
    [2,-42,13,11,'#89a16c'],[-6,-41,10,10,'#9aaf76'],[3,-26,9,9,'#607850'],[9,-38,8,8,'#7d975f']]) {
    oval(ctx,cx+dx*scale,cy+dy*scale,rx*scale,ry*scale,color)
  }
}

function fallbackCar(ctx, l, p, id, floor, yaw) {
  const { width, length, roof: roofHeight, shape: body, color } = VEHICLES[id]
  const roof = roofHeight*l.scale/42
  const cos = Math.cos(yaw), sin = Math.sin(yaw)
  const point = (x, y, z = 0) => project(l, p[0]+x*cos-y*sin, p[1]+x*sin+y*cos, z+floor)
  const side = cos + sin >= 0 ? 1 : -1
  const front = cos - sin >= 0
  const bumper = front ? length : -length
  const deck = (body === 'SUV' ? 21 : 17)*l.scale/42
  const skin = carArt.get(id)
  if (!skin) {
    for (const x of [-width, width]) for (const y of [-length*.60, length*.60]) {
      const [u,v] = point(x,y,7)
      oval(ctx,u,v,6,6,'#384641')
      oval(ctx,u,v,2.6,2.8,'#b9c4b4')
    }
  }

  const hull = [[-.72,-1],[.72,-1],[1,-.78],[1,.78],[.72,1],[-.72,1],[-1,.78],[-1,-.78]]
  const deckPoints = hull.map(([x,y])=>point(x*width,y*length,deck))
  shape(ctx, deckPoints, color, '#344a443d')
  shape(ctx, [point(-width*.72,bumper,deck),point(width*.72,bumper,deck),
    point(width*.67,bumper,7),point(-width*.67,bumper,7)], shade(color,.65))
  line(ctx, point(-width*.52,bumper,8),point(width*.52,bumper,8),'#384643',2)

  const rear = body === 'SUV' ? -.79 : -.49
  const a=point(-width*.90,length*rear,deck), b=point(width*.90,length*rear,deck)
  const c=point(width*.88,length*.64,deck), d=point(-width*.88,length*.64,deck)
  const ra=point(-width*.69,length*(rear+.14),roof), rb=point(width*.69,length*(rear+.14),roof)
  const rc=point(width*.69,length*.24,roof), rd=point(-width*.69,length*.24,roof)
  shape(ctx,[a,ra,rb,b],'#50646a')
  shape(ctx,[ra,rd,d,a],'#657a80')
  shape(ctx,[b,rb,rc,c],'#415762')
  shape(ctx,[rd,rc,c,d],'#405866')
  shape(ctx,[ra,rb,rc,rd],shade(color,1.20),'#fff9e84d')
  line(ctx,rd,rc,'#e6ecd9',1)

  if (skin) {
    // Use the official left-facing side view on the visible side of the car.
    const [fromX,fromY] = point(side*width,length,roof+2)
    const [toX,toY] = point(side*width,-length,roof+2)
    ctx.save()
    ctx.transform((toX-fromX)/skin.width,(toY-fromY)/skin.width,0,(roof+2)/skin.height,fromX,fromY)
    ctx.drawImage(skin,0,0)
    ctx.restore()
  }
  const lamp = front ? '#fff5d3' : '#e77a68'
  const bar = id === 'n7' || id === 'nx8'
  const segments = bar ? [[-.54,.54]] : [[-.61,-.24],[.24,.61]]
  for (const [start,end] of segments) line(ctx, point(width*start,bumper,deck-2),point(width*end,bumper,deck-2),lamp,2.2)
}

function floorHeight(l, [x,y]) {
  const ramp = (from,to) => Math.max(0,Math.min(1,(y-from)/(to-from)))
  if (x >= 1 && x <= l.w && y > 1) return 6 * ramp(l.d+APRON_DEPTH/2,l.d-APRON_DEPTH/2)
  const g = l.garage
  if (g && x >= g.left && x <= g.right) {
    const [upperStart,upperEnd] = g.upperRamp
    if (y < upperEnd) return 5 * ramp(upperEnd,upperStart)
    if (x <= g.lowerRight && y <= g.end) return 5 * ramp(...g.lowerRamp)
  }
  return 0
}

function carSurface(l, pose, axles) {
  const { p, yaw } = pose
  if (!pose.animated || !axles) return { ...pose, floor:floorHeight(l,p) }
  const c = Math.cos(yaw), s = Math.sin(yaw)
  const heights = axles.flatMap(([width,along]) => [width,-width].map(across =>
    floorHeight(l,[p[0]+across*c-along*s,p[1]+across*s+along*c])))
  const front = (heights[0]+heights[1])/2, rear = (heights[2]+heights[3])/2
  const rise = (front-rear)/(axles[0][1]-axles[1][1])
  const floor = front-rise*axles[0][1]
  const scale = l.scale*HEIGHT_SCALE
  return { ...pose, floor, grade:Math.atan(rise/scale), wheelLift:heights.map(z => (z-floor)/scale) }
}

let softOval
function softShadow(ctx,x,y,rx,ry) {
  if (!softOval) {
    softOval = document.createElement('canvas')
    softOval.width = softOval.height = 32
    const stamp = softOval.getContext('2d')
    const gradient = stamp.createRadialGradient(16,16,6,16,16,16)
    gradient.addColorStop(0,'#28342c')
    gradient.addColorStop(.65,'#28342c90')
    gradient.addColorStop(1,'#28342c00')
    stamp.fillStyle = gradient
    stamp.fillRect(0,0,32,32)
  }
  ctx.drawImage(softOval,x-rx,y-ry,rx*2,ry*2)
}

function carShadow(ctx, l, pose, renderer) {
  const { p, yaw, lift, floor, vehicle } = pose
  const height = Math.max(0,lift-7)
  const vz = height / (l.scale * HEIGHT_SCALE)
  const [x,y] = project(l,p[0]+.55*vz,p[1]+.29*vz,floor)
  ctx.save()
  ctx.globalAlpha *= .25 - Math.min(.09,height*.0045)
  if (!renderer?.draw(ctx,vehicle,x,y,l.scale,pose,true)) {
    const { length,width } = VEHICLES[vehicle]
    const c = Math.cos(yaw), s = Math.sin(yaw)
    ctx.translate(x,y)
    ctx.transform(l.scale*(c-s),l.scale*GROUND_SLOPE*(c+s),-l.scale*(s+c),l.scale*GROUND_SLOPE*(c-s),0,0)
    softShadow(ctx,0,0,width*1.12,length*1.12)
  }
  ctx.restore()
  const axles = renderer?.axles(vehicle) ?? [[-.43,.73],[-.43,-.73]]
  const c = Math.cos(yaw), s = Math.sin(yaw)
  if (height >= 9) return
  ctx.save()
  ctx.globalAlpha *= .30 * (1-height/9)
  for (const [width,along] of axles) {
    for (const across of [width,-width]) {
      const contact = [p[0]+across*c-along*s,p[1]+across*s+along*c]
      const [tx,ty] = project(l,...contact,floorHeight(l,contact)+.15)
      softShadow(ctx,tx,ty,l.scale*.139,l.scale*.073)
    }
  }
  ctx.restore()
}

function car(ctx, l, pose, renderer) {
  const { p, vehicle, yaw, lift, floor } = pose
  const height = floor+Math.max(0,lift-7)
  const [x,y] = project(l,...p,height)
  if (!renderer?.draw(ctx,vehicle,x,y,l.scale,pose)) fallbackCar(ctx,l,p,vehicle,height,yaw)
}

function person(ctx, l, p, role, motion = 0, carries = false, trained = false, greeting = false) {
  const color = { advisor:'#5c8c7e', tech:'#437582', visitor:'#bd8d61', courier:'#778e50' }[role]
  const [x,y] = project(l,...p,7)
  const walk = Math.sin(motion) * 3
  oval(ctx,x+2,y+2,7,3,'#62796f46')
  line(ctx,[x-2,y-9],[x-3+walk,y+1],'#354c46',3)
  line(ctx,[x+2,y-9],[x+3-walk,y+1],'#354c46',3)
  shape(ctx,[[x-5,y-24],[x+5,y-24],[x+4,y-8],[x-4,y-8]],color)
  line(ctx,[x-5,y-21],[x-7,y-14+walk],color,3)
  line(ctx,[x+4,y-21],[x+7,y-(greeting?23:14)-walk],color,3)
  if (trained) line(ctx,[x-4,y-21],[x,y-21],'#fed273',2)
  if (role==='advisor' && greeting) line(ctx,[x-7,y-16],[x-2,y-14],'#eef1e4',4)
  oval(ctx,x,y-28,4.5,5,'#d5a278')
  oval(ctx,x,y-32,4.8,2.5,role==='tech'?'#5e8c9b':'#405b4f')
  if (carries) box(ctx,l,p[0]+.16,p[1]+.11,.31,.25,8,'#dcb57a',13)
}

function paintBay(ctx,l,p) {
  const [x,y] = p
  tile(ctx,l,x-.69,y-1.43,1.38,2.88,'#a9b8b0',7)
  for (const offset of [-.71,.71]) line(ctx,project(l,x+offset,y-1.44,8),project(l,x+offset,y+1.46,8),'#edcd86',2.4)
  box(ctx,l,x-.25,y-1.60,.35,.18,18,'#7a979f',7)
}

function paintLift(ctx,l,[x,y],lift) {
  const top = lift-1
  for (const [left,front,w,d] of liftRails([x,y])) {
    const rail = left+w/2
    if (lift > 9) {
      line(ctx,project(l,rail,y-.53,7),project(l,rail,y+.53,top-2),'#847259',4.4)
      line(ctx,project(l,rail,y+.53,7),project(l,rail,y-.53,top-2),'#9f885f',4.1)
    }
    box(ctx,l,left,front,w,d,2,'#7a8b8a',top-2)
  }
}

const liftRails = ([x,y]) => [-.42,.42].map(dx=>[x+dx-.15,y-1.03,.30,2.08])

function barrierPieces([x,y],z) {
  return [[x-.53,y-.14,.24,.27,4,'#ba752d',z],[x+.30,y-.14,.24,.27,4,'#ba752d',z],
    [x-.62,y-.075,1.24,.16,12,'#dbab52',z+4]]
}

function paintBarrier(ctx,l,position,z) {
  const [x,y] = position
  for (const [u,v,w,d,h,color,height] of barrierPieces(position,z)) box(ctx,l,u,v,w,d,h,color,height)
  for (const dx of [-.46,-.15,.16,.47]) {
    line(ctx,project(l,x+dx-.10,y+.085,z+5),project(l,x+dx+.08,y+.085,z+15),'#725635',3)
  }
}

function reservedSpace(ctx,l,position,z,upstage) {
  const [x,y] = position
  paintedSpace(ctx,l,position,'#bcb7a4','#f3e5bf',upstage,z)
  paintBarrier(ctx,l,position,z)
  floorText(ctx,l,[x,y+1],z+1,'预留',1.14,'#6d5739',37)
}

function paintDesk(ctx,l,[x,y]) {
  box(ctx,l,x,y,1.65,.49,28,'#86a99d',7)
  box(ctx,l,x+.32,y+.05,.40,.19,6,'#527376',35)
}

function rackPieces([x,y],filled) {
  const pieces = []
  for (const z of [8,24,40]) {
    pieces.push([x,y,1.66,.40,3,'#6f9187',z])
    if (filled) for (let i=0;i<3;i+=1) {
      pieces.push([x+.07+i*.52,y+.06,.38,.27,10,i%2?'#89aca0':'#d6b17d',z+3])
    }
  }
  for (const dx of [0,1.6]) pieces.push([x+dx,y+.41,.052,.061,43,'#618475',7])
  return pieces
}

const rackReserve = ([x,y]) => [x+.83,y+.78]

function paintedSpace(ctx, l, [x,y], color, marking, upstage = true, z = 0) {
  tile(ctx, l, x-.73, y-1.4, 1.46, 2.8, color, z)
  const end = y+(upstage ? -1.4 : 1.4)
  for (const dx of [-.75,.75]) line(ctx,project(l,x+dx,y-1.4,z+1),project(l,x+dx,y+1.4,z+1),marking,1.65)
  line(ctx, project(l,x-.75,end,z+1), project(l,x+.75,end,z+1),marking,1.65)
  line(ctx, project(l,x-.43,end+(upstage?.22:-.22),z+1),project(l,x+.43,end+(upstage?.22:-.22),z+1),marking,2.6)
}

function striping(ctx, l, x1, x2, y, color) {
  for (let x=x1; x<x2-.3; x+=.83) line(ctx,project(l,x,y,1),project(l,Math.min(x+.45,x2),y,1),color,1.8)
}

function renderDriveway(ctx,l) {
  const lane = '#8d9996'
  pavedSurface(ctx,l,-.82,l.road-.86,l.siteWidth+1.76,1.76,'#737e7e')
  line(ctx,project(l,-.72,l.road+.83,1),project(l,l.siteWidth+.82,l.road+.83,1),'#c9cbc0',1.6)
  striping(ctx,l,-.70,l.siteWidth+.85,l.road+.44,'#e0d7bb')
  pavedSurface(ctx,l,.38,l.lane-1.54,l.siteWidth+(l.garage ? 1.31 : -.55),3.03,lane)
  striping(ctx,l,l.exit+.55,l.entry-.59,l.lane,'#dcdfce')
  for (const x of [l.entry,l.exit]) {
    pavedSurface(ctx,l,x-.9,l.lane+1.40,1.8,l.road-l.lane-1.38,lane)
    line(ctx,project(l,x-.92,l.lane+1.51),project(l,x-.92,l.road-.81),'#e9ecda',1.7)
    line(ctx,project(l,x+.92,l.lane+1.51),project(l,x+.92,l.road-.81),'#e9ecda',1.7)
    const dir = x===l.entry ? -1 : 1
    const y = l.road-1.8
    shape(ctx,[[x-.27,y],[x,y+dir*.48],[x+.27,y],[x+.085,y],[x+.085,y-dir*.36],
      [x-.085,y-dir*.36],[x-.085,y]].map(([u,v])=>project(l,u,v,1)),'#f5f5e4')
  }
  if (l.partsWalk) {
    const x = l.partsWalk[0]
    tile(ctx,l,x-.29,l.partsWalk[1],.58,l.partsDrop[1]-l.partsWalk[1],'#dce1cc')
    for (let y=l.lane-1.3; y<l.lane+1.3; y+=.36) tile(ctx,l,x-.36,y,.72,.16,'#f9f6e3',1)
  }
  if (l.pedestrianDoor) {
    tile(ctx,l,l.pedestrianDoor[0]-.34,l.d-.32,.68,l.pedestrianDoor[1]-l.d+.56,'#dce7d8',7)
  }
}

function paintGarage(ctx,l,capacity) {
  const { spaces, covered, left:x, right, lowerRight, end, upperRamp, lowerRamp } = l.garage
  const [upperStart,upperEnd] = upperRamp
  const [lowerStart,lowerEnd] = lowerRamp
  pavedSurface(ctx,l,x,1.72,right-x,upperStart-1.72,'#9ba7a6',5)
  pavedSurface(ctx,l,x,upperStart,right-x,upperEnd-upperStart,'#99a5a3',5,0)
  pavedSurface(ctx,l,x,lowerStart,lowerRight-x,lowerEnd-lowerStart,'#929fa0',0,5)
  pavedSurface(ctx,l,x,lowerEnd,lowerRight-x,end-lowerEnd,'#929fa0',5)
  box(ctx,l,x,1.68,right-x,.16,47,'#c6cfcb',5)
  for (const [center,y] of spaces) {
    if (y > l.lane) continue
    const u = center-.68
    box(ctx,l,u-.05,1.86,1.46,.08,26,'#7d8d8c',13)
    box(ctx,l,u,1.94,1.36,.07,22,'#a5b2b1',14)
    for (let z=17; z<=33; z+=4) line(ctx,project(l,u,2.02,z),project(l,u+1.36,2.02,z),'#d9e0da',1)
  }
  box(ctx,l,x,1.62,right-x,.27,5,'#65857e',52)
  for (const [i,position] of spaces.entries()) {
    const upstage = position[1]<l.lane
    if (i < capacity) {
      paintedSpace(ctx,l,position,'#899a9c','#dee7d7',upstage,5)
      floorText(ctx,l,[position[0],position[1]+1.07],5.3,String(i+1),.49,'#ecf2df',37)
    } else reservedSpace(ctx,l,position,5,upstage)
  }
  paintedSpace(ctx,l,covered,'#718789','#ebecd7',true,6)
  box(ctx,l,covered[0]+.74,covered[1]-1.72,.13,3.12,31,'#a6b8b4',6)
  box(ctx,l,covered[0]-.69,covered[1]-1.76,1.53,.26,12,'#587e78',49)
  line(ctx,project(l,x+.2,end,5),project(l,lowerRight-.14,end,5),'#66867a',2.5)
}

function floorText(ctx,l,at,height,text,width,color,size = 68) {
  const [x,y] = project(l,...at,height)
  const scale = l.scale/64
  ctx.save()
  ctx.transform(scale,scale*GROUND_SLOPE,-scale,scale*GROUND_SLOPE,x,y)
  ctx.font = 'bold ' + size + 'px "Microsoft YaHei", "PingFang SC", "Noto Sans SC", sans-serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillStyle = color
  ctx.fillText(text,0,2,width*64)
  ctx.restore()
}

function paintZone(ctx,l,id,{ at:[x,y], width, height = 0 }) {
  const [label, surface, lettering] = FLOOR_MARKS[id]
  tile(ctx,l,x-width/2,y-.44,width,.88,surface,height+.2)
  line(ctx,project(l,x-width/2,y+.44,height+.2),project(l,x+width/2,y+.44,height+.2),lettering,1)
  floorText(ctx,l,[x,y],height+.3,label,width-.34,lettering)
}

function renderGround(ctx, model, vacant) {
  const { layout:l, open, capacity, stock } = model
  ctx.fillStyle = '#e9eddd'
  ctx.fillRect(0,0,SCENE_WIDTH,SCENE_HEIGHT)
  const siteDepth = l.road+1.18
  const front = l.d-APRON_DEPTH/2
  tile(ctx,l,-.75,-.22,l.siteWidth+1.7,siteDepth+.25,'#c1caac',-10)
  pavedSurface(ctx,l,-.81,-.32,l.siteWidth+1.7,siteDepth+.25,SCENE_COLORS.ground)
  renderDriveway(ctx,l)
  for (const p of [[.10,.7],[.08,2.45],[.08,4.5],[.08,9.35],[l.siteWidth-.34,1.23],[l.siteWidth+.23,l.garage?9.75:6.0],
    [l.siteWidth-(l.garage?1.10:3.5),l.road-1.36]]) tree(ctx,l,...p)
  tile(ctx,l,.78,.77,l.w-.42,l.d-.36,'#829b8b43')
  box(ctx,l,1,1,l.w-1,front-1,6,'#f6f0df')
  pavedSurface(ctx,l,1,front,l.w-1,APRON_DEPTH,'#c4cec5',6,0)
  const tiledEdge = l.showroomEdge
  pavedSurface(ctx,l,1.02,1.01,tiledEdge-1.02,front-1.01,'#eaeae4',6)
  for (let x=1.5; x<tiledEdge; x+=.5) line(ctx,project(l,x,1.02,7),project(l,x,front,7),'#d6dace')
  for (let y=1.5; y<front; y+=.5) line(ctx,project(l,1.01,y,7),project(l,tiledEdge,y,7),'#d6dace')
  if (l.foyers) {
    const [x,y] = l.pedestrianDoor
    tile(ctx,l,x-.29,l.foyers[0][1],.58,l.d-l.foyers[0][1],'#dce7d8',7)
    line(ctx,project(l,x-.34,y-.3,3),project(l,x+.34,y-.3,3),'#7f9b8d',2)
  }
  if (l.parts) {
    const repairEdge = l.repairEdge
    if (l.deliveries) pavedSurface(ctx,l,tiledEdge,1.02,repairEdge-tiledEdge,front-1.02,'#dce0cf',6)
    pavedSurface(ctx,l,repairEdge,1.02,l.w-repairEdge,front-1.02,'#aebdb8',6)
  }
  tile(ctx,l,1.17,1.16,l.w-1.17,.49,'#51675d24',7)
  tile(ctx,l,1.17,1.65,.37,l.d-1.67,'#50645c1f',7)
  if (l.partsWalk) {
    const [x,y] = l.partsWalk
    tile(ctx,l,x-.23,y-.19,.46,l.d-y+.19,'#dce1cc',8)
    tile(ctx,l,l.parts[0]+.32,y-.19,x-l.parts[0]-.09,.38,'#dce1cc',8)
  }
  box(ctx,l,1,1,l.w-1,.15,58,SCENE_COLORS.wall,6)
  box(ctx,l,1,1,.16,l.d-1,58,SCENE_COLORS.wall,6)
  box(ctx,l,1.86,1.02,2.4,.22,17,open&&!vacant ? '#719e8e' : '#aaa99a',62)
  if (open&&!vacant) line(ctx,project(l,1.95,1.25,69),project(l,4.16,1.25,69),'#d9f1d6',2)
  for (let x=1.36; x<l.w-.82; x+=1.05) {
    windowPane(ctx,l,[x,1.155],[x+.87,1.155])
  }
  for (let y=1.65;y<l.d-.5;y+=1) {
    windowPane(ctx,l,[1.162,y+.65],[1.162,y])
  }
  if (!open || vacant) {
    for (const [x,y] of [[2.65,3.4],[5.11,4.5],[l.w-.96,5.6]]) {
      box(ctx,l,x,y,.54,.47,14,'#c5ac7e',7)
      line(ctx,project(l,x+.25,y,21),project(l,x+.25,y+.48,21),'#eee2ba',2)
    }
    return
  }
  for (const [id, zone] of Object.entries(l.zones)) {
    if (id !== 'garage') paintZone(ctx,l,id,zone)
  }
  paintDesk(ctx,l,l.desk)
  if (l.exhibits) {
    for (const [i,[x,y]] of l.exhibits.entries()) {
      if (i < capacity.sales+1) tile(ctx,l,x-.76,y-1.34,1.52,2.68,'#dbe2d6',7)
      else reservedSpace(ctx,l,[x,y],6,true)
    }
    if (capacity.sales>1) paintDesk(ctx,l,l.secondDesk)
    if (model.id === 'retail') {
      box(ctx,l,12.51,4.90,1.37,.49,19,'#9fb3a2',7)
      box(ctx,l,12.90,5.67,.52,.38,12,'#c5ad8c',7)
    }
  }
  if (model.id==='service') {
    box(ctx,l,6.10,2.16,1.36,.42,22,'#97aead',7)
    box(ctx,l,6.77,2.19,.46,.27,7,'#7f7160',29)
    for (let i=0;i<3;i+=1) box(ctx,l,2.2+i*.49,4.04,.33,.33,17,'#a5bab0',7)
  }
  if (l.parts) {
    const racks = capacity.parts>1 ? [l.parts,l.secondRack] : [l.parts]
    for (const rack of racks) for (const piece of rackPieces(rack,stock)) box(ctx,l,...piece)
    if (capacity.parts===1) {
      const [x,y] = l.secondRack
      tile(ctx,l,x-.12,y-.15,1.90,1.66,'#bcb7a4',6.2)
      paintBarrier(ctx,l,rackReserve(l.secondRack),6)
      floorText(ctx,l,[x+.83,y+1.28],6.5,'预留',1.24,'#6d5739',37)
    }
  }
  if (l.garage) {
    paintGarage(ctx,l,capacity.garage)
    paintZone(ctx,l,'garage',l.zones.garage)
  }
  for (const [i,position] of (l.trials ?? []).entries()) {
    if (i < capacity.sales) paintedSpace(ctx,l,position,'#aab8ae','#f0e7c8',false)
    else reservedSpace(ctx,l,position,0,false)
  }
  for (const [i,position] of (l.intakes ?? []).entries()) {
    if (i < capacity.intake) paintedSpace(ctx,l,position,'#aab8ae','#f0e7c8',false)
    else reservedSpace(ctx,l,position,0,false)
  }
  for (const [i,position] of (l.waiting ?? []).entries()) {
    if (i<capacity.waiting) paintedSpace(ctx,l,position,'#aab8ae','#f0e7c8',false)
    else reservedSpace(ctx,l,position,0,false)
  }
  for (const [i,position] of (l.deliveries ?? []).entries()) {
    if (i < capacity.delivery) {
      paintedSpace(ctx,l,position,'#b2c4ae','#fcf2ce',true,7)
      floorText(ctx,l,[position[0],position[1]+1],7.3,String(i+1),.55,'#3e5850',46)
    } else reservedSpace(ctx,l,position,6,true)
  }
  for (const [i,position] of (l.bays ?? []).entries()) {
    if (i < capacity.repair) {
      paintBay(ctx,l,position)
      floorText(ctx,l,[position[0],position[1]+1.17],7.3,String(i+1),.55,'#3e5850',46)
    } else reservedSpace(ctx,l,position,6,true)
  }
}

function target(key, name, outline, options = {}) {
  return { key,name,...hitGeometry(outline),...options }
}

function zoneTarget(layout,id,key,name,location) {
  const { at:[x,y], width, height = 0 } = layout.zones[id]
  return target(key,name,[groundOutline(layout,x-width/2,y-.44,width,.88,height+.2)],{ zone:id, location })
}

const parkingOutline = (l,[x,y],z) => [groundOutline(l,x-.75,y-1.4,1.5,2.8,z)]

function carTarget(l,key,name,actor,p,vehicle,options = {}) {
  const yaw = options.yaw ?? parkedHeading(l,p)
  return { key,name,...vehicleHit(l,p,floorHeight(l,p)+(options.lift ?? 0),vehicle,yaw),...options,actor }
}

function visitorOutline(l,p) {
  const [x,y] = project(l,...p,7)
  return [[[-4,-34],[4,-34],[6,-28],[4,-24],[7,-22],[9,-13],[5,-11],[5,1],
    [1,2],[0,-7],[-1,2],[-5,1],[-5,-11],[-9,-13],[-7,-22],[-4,-24],[-6,-28]].map(([u,v])=>[x+u,y+v])]
}

function reservedTarget(l,resource,i,p,z,name) {
  const pieces = barrierPieces(p,z).map(([x,y,w,d,h,,height])=>boxOutline(l,x,y,w,d,h,height))
  return target('upgrade:'+resource,name+' · 尚未启用',pieces,{ spot:resource+':'+i, reserve:resource })
}

export function describeScene(state, id) {
  const layout = SHOPS[id]
  const store = state.stores[id]
  const open = Boolean(store)
  const jobs = state.jobs.filter((job) => job.shop === id && job.completed === null)
  const targets = []
  const people = []
  if (!open) return { layout, id, open, targets, people, jobs, waiting:[], bays:[], deliveries:[] }
  const { capacity } = store
  const stock = Object.values(store.parts).some(n=>n>0)
  const display = [], trials = []
  function worker(point, role, job, index = 0) {
    const title = ROLES[role].title
    const trained = experienced(store,role)
    const description = job ? job.customer + ' · ' + jobStatus(state,job) :
      role==='parts' && state.shipments.some(s=>s.shop===id && !s.vehicle) ? '等待零件到店' : '空闲'
    const drawRole = role==='repair'?'tech':role==='parts'?'courier':'advisor'
    people.push({ point, role:drawRole, trained, serving:Boolean(job), worker:role, index })
    targets.push(target('staff:'+role,title+' · '+description,visitorOutline(layout,point),
      { worker:role, hint:title + (trained?'（熟练）':'')+' · '+description }))
  }
  const deskRole = layout.exhibits?'sales':'intake'
  worker([layout.desk[0]+.22,layout.desk[1]+.82],deskRole,jobsInSlots(state,id,deskRole)[0])

  if (layout.exhibits) {
    const day = dayOf(state.tick)
    const otherModels = id === 'retail' ? NEW_ENERGY_MODELS : ['n7','n6','nx7','nx8','teana','sylphy']
    const featured = otherModels[(day-1) % otherModels.length]
    const main = id === 'retail' ? otherModels[day % otherModels.length] : day % 2 ? 'sylphy' : 'teana'
    const rotation = otherModels.map((_,i)=>otherModels[(day+1+i)%otherModels.length])
    const vehicleOrder = [main,featured,rotation.find(vehicle=>vehicle!==main && vehicle!==featured)]
    targets.push(zoneTarget(layout,'showroom','sales','打开看车区和试驾安排','showroom'))
    targets.push(zoneTarget(layout,'trial','sales','查看试驾安排','trial'))
    for (const [i,position] of layout.exhibits.entries()) {
      if (i>capacity.sales) {
        targets.push(reservedTarget(layout,'sales',i,position,6,'预留展位'))
        continue
      }
      const vehicle = vehicleOrder[i]
      const actor = 'display:'+i
      display.push({ vehicle,position })
      targets.push(carTarget(layout,i===0?'sales':'model:'+vehicle,'查看展车 '+VEHICLES[vehicle].name+
        (i===0?' 的接待安排':''),actor,position,vehicle,{ yaw:0, label:VEHICLES[vehicle].name, secondary:true }))
    }
    const activeSales = jobsInSlots(state,id,'sales')
    const prospective = jobs.filter(job=>['lead','test'].includes(job.stage) && job.until===null)
    const visitors = jobs.filter(job=>job.stage==='test' && job.until===null)
    for (const [i,position] of layout.trials.entries()) {
      if (i>=capacity.sales) {
        targets.push(reservedTarget(layout,'sales','trial'+i,position,0,'预留试驾位'))
        continue
      }
      if (activeSales[i]?.stage==='test') {
        targets.push(target('sales','查看 '+(i+1)+' 号试驾位',parkingOutline(layout,position,0)))
      } else {
        const lastTrial = state.events.find(event=>event.shop===id && event.visual?.kind==='testReturn' && (event.visual.slot ?? 0)===i)
        const vehicle = prospective[i]?.vehicle ?? lastTrial?.visual.vehicle ?? vehicleOrder[i]
        trials.push({ i,position,vehicle })
        targets.push(carTarget(layout,'sales','查看 '+(i+1)+' 号试驾位的试驾安排','trial:'+i,position,vehicle))
      }
      const lead = activeSales[i] ?? visitors.shift()
      if (!lead || (lead.stage==='test' && lead.until!==null)) continue
      const p = layout.foyers[i]
      people.push({ point:p, role:'visitor', job:lead.id })
      targets.push(target('job:'+lead.id,lead.customer+' · 看车和试驾',visitorOutline(layout,p),{ visitor:lead.id }))
    }
    if (capacity.sales>1) worker([layout.secondDesk[0]+.22,layout.secondDesk[1]+.82],'sales',activeSales[1],1)
  }
  if (layout.parts) {
    targets.push(zoneTarget(layout,'parts','parts','查看库里的零件和运送进度'))
    const racks = capacity.parts>1 ? [layout.parts,layout.secondRack] : [layout.parts]
    for (const [i,rack] of racks.entries()) {
      const outline = rackPieces(rack,stock).map(([x,y,w,d,h,,z])=>boxOutline(layout,x,y,w,d,h,z))
      targets.push(target('parts','查看 '+(i+1)+' 号零件货架',outline))
    }
    if (capacity.parts===1) targets.push(reservedTarget(layout,'parts',1,rackReserve(layout.secondRack),6,'预留货架'))
    worker([layout.parts[0]+.48,layout.partsWalk[1]],'parts',jobs.find(job=>job.eta!==null || incomingPart(state,job)))
  }
  if (layout.bays) targets.push(zoneTarget(layout,'repair','repair','打开维修区'))
  const bays = jobsInSlots(state,id,'repair').map((job,i) => {
    const position = layout.bays[i]
    if (job) {
      const key = 'job:'+job.id
      targets.push(carTarget(layout,key,job.customer+' · '+VEHICLES[job.vehicle].name+'维修中',key,position,
        job.vehicle,{ label:'维修中', status:'live', lift:19, repair:true }))
    } else {
      const [x,y] = position
      const rails = liftRails(position).map(([u,v,w,d])=>boxOutline(layout,u,v,w,d,2,4))
      rails.push(boxOutline(layout,x-.25,y-1.60,.35,.18,18,7))
      targets.push(target('bay:'+i,'打开 '+(i+1)+' 号维修台',rails,{ repair:true }))
    }
    return { job, position }
  })
  for (let i=bays.length; i<(layout.bays?.length ?? 0); i+=1) {
    targets.push(reservedTarget(layout,'repair',i,layout.bays[i],6,'预留 '+(i+1)+' 号维修台'))
  }
  if (layout.deliveries) targets.push(zoneTarget(layout,'delivery','delivery','打开提车区','delivery'))
  const deliveries = jobsInSlots(state,id,'delivery').map((job,i) => {
    const position = layout.deliveries[i]
    if (job) {
      const key = 'job:'+job.id
      targets.push(carTarget(layout,key,job.customer+' · '+VEHICLES[job.vehicle].name+'提车前检查',key,position,
        job.vehicle,{ label:'提车前检查', status:'live' }))
    } else targets.push(target('delivery','打开 '+(i+1)+' 号提车位',parkingOutline(layout,position,7)))
    return { job, position }
  })
  for (let i=deliveries.length; i<(layout.deliveries?.length ?? 0); i+=1) {
    targets.push(reservedTarget(layout,'delivery',i,layout.deliveries[i],6,'预留 '+(i+1)+' 号提车位'))
  }
  const waiting = jobs.filter((job) => job.stage === 'repair' && job.until === null && job.waitingSlot !== undefined).map((job) => {
    const position = layout.waiting[job.waitingSlot]
    const key = 'job:'+job.id
    const label = jobStatus(state,job)
    targets.push(carTarget(layout,key,job.customer+' · '+VEHICLES[job.vehicle].name+' · '+label,key,position,
      job.vehicle,{ label, status:needsPart(state,job)?'attention':'' }))
    return { job, position }
  })
  if (layout.intakes) {
    targets.push(zoneTarget(layout,'intake','intake','打开维修登记','intake'))
    targets.push(zoneTarget(layout,'waiting','waiting','查看等候区的车辆'))
    for (let i=capacity.waiting; i<layout.waiting.length; i+=1) {
      targets.push(reservedTarget(layout,'waiting',i,layout.waiting[i],0,'预留 '+(i+1)+' 号等候车位'))
    }
  }
  const intakes = jobsInSlots(state,id,'intake').map((job,i)=>{
    const position = layout.intakes[i]
    if (job) {
      const key = 'job:'+job.id
      targets.push(carTarget(layout,key,job.customer+' · 登记维修',key,position,job.vehicle,
        { label:'登记中', status:'live', location:'intake' }))
    } else targets.push(target('intake','打开 '+(i+1)+' 号登记位',parkingOutline(layout,position,0)))
    return { job,position }
  })
  for (let i=intakes.length; i<(layout.intakes?.length ?? 0); i+=1) {
    targets.push(reservedTarget(layout,'intake',i,layout.intakes[i],0,'预留 '+(i+1)+' 号登记位'))
  }
  const parked = []
  if (layout.garage) {
    const total = Object.values(state.vehicles).reduce((sum, count) => sum+count, 0)
    targets.push(zoneTarget(layout,'garage','garage','打开待售车库和进车价格，共 '+total+' 台'))
    for (const [slot,position] of layout.garage.spaces.entries()) {
      const vehicle = state.garage[slot]
      if (slot>=capacity.garage) targets.push(reservedTarget(layout,'garage',slot,position,5,'预留 '+(slot+1)+' 号车位'))
      else if (vehicle) {
        parked.push({ slot,vehicle,position })
        targets.push(carTarget(layout,'garage:'+vehicle,'待售车库 '+(slot+1)+' 号位 '+VEHICLES[vehicle].name,
          'stock:'+slot,position,vehicle))
      } else targets.push(target('garage','打开 '+(slot+1)+' 号车位',parkingOutline(layout,position,5)))
    }
    if (total > parked.length) targets.push(target('garage','查看车库内侧停放的车辆',
      parkingOutline(layout,layout.garage.covered,5),{ label:'车库内侧 · '+(total-parked.length)+' 台' }))
  }
  for (const [i,{job,position:p}] of bays.entries()) worker([p[0]+.42,p[1]-1.51],'repair',job,i)
  for (const [i,{job,position:p}] of deliveries.entries()) {
    if (job) {
      worker([p[0]-.64,p[1]-1.59],'delivery',job,i)
      targets.push(target('job:'+job.id,job.customer+' · 等待提车',visitorOutline(layout,[p[0]+.12,p[1]-1.53]),{owner:job.id}))
    }
  }
  for (const [i,{job,position:p}] of intakes.entries()) {
    if (job) worker([p[0]+.86,p[1]+.3],'intake',job,i)
  }
  for (const spot of targets) {
    if (spot.reserve) {
      const option = shopUpgrade(state,id,spot.reserve)
      spot.hint = option.area+'扩建 · ¥'+option.price.toLocaleString('zh-CN')+' · 点击看效果'
    } else if (spot.actor?.startsWith('stock:')) {
      spot.hint = spot.name+' · 待售'
    } else if (spot.actor?.startsWith('trial:')) {
      spot.hint = VEHICLES[trials.find(t=>'trial:'+t.i===spot.actor).vehicle].name+' · 试驾安排'
    } else if (spot.key.startsWith('bay:')) {
      spot.hint = spot.name.slice(3)+' · 空闲，可安排车辆'
    } else if (spot.key.startsWith('job:')) {
      const job = jobs.find(j=>'job:'+j.id===spot.key)
      if (job) spot.hint = job.customer+' · '+VEHICLES[job.vehicle].name+' · '+jobStatus(state,job)
    } else if (spot.zone==='garage') {
      const next = state.shipments.find(s=>s.vehicle)
      if (next) spot.hint = VEHICLES[next.vehicle].name+' · '+moment(next.eta)+' 到店'
    }
  }
  return { layout,id,open,capacity,targets,people,jobs,bays,deliveries,waiting,intakes,parked,display,trials,
    stock, active:!state.paused }
}

export function appointmentSpot({ targets }, { key, location }) {
  if (!location) {
    const area = key.split(':')[0]
    const primary = area==='buy' ? 'garage' : area==='invite'?'sales':area
    return targets.find(spot=>spot.key===key) ?? targets.find(spot=>spot.key===primary)
  }
  if (location !== 'trial' && location !== 'showroom') {
    const vehicle = targets.find(spot => spot.key === key)
    if (vehicle) return vehicle
  }
  const area = location === 'pickup' ? 'intake' : location
  const spots = targets.filter(spot => spot.location === area)
  return spots.find(spot => !spot.key.startsWith('job:')) ?? spots[0] ?? targets.find(spot=>spot.key===key)
}

function sceneCars(model, previous) {
  const cars = new Map()
  const add = (key, vehicle, p, lift = 7, yaw = parkedHeading(model.layout,p)) => {
    const old = previous?.get(key)
    cars.set(key, old?.vehicle === vehicle && old.p === p ? { ...old, lift, yaw } : { vehicle, p, lift, yaw })
  }
  for (const [index, exhibit] of model.display.entries()) add('display:'+index, exhibit.vehicle, exhibit.position, 7, 0)
  for (const stock of model.parked) add('stock:'+stock.slot, stock.vehicle, stock.position)
  for (const { i,vehicle,position } of model.trials) add('trial:'+i,vehicle,position)
  for (const { job, position } of [...model.deliveries,...model.waiting,...model.intakes]) {
    if (job) add('job:'+job.id,job.vehicle,position)
  }
  for (const { job, position } of model.bays) {
    if (job) add('job:'+job.id,job.vehicle,position,26)
  }
  return cars
}

export function makeClip(events, replay, model, previous, priorCars) {
  const steps = events.map(event => {
    const motion = model ? shopMotion(model,event,replay) : null
    const beforeUpgrade = event.visual.kind==='upgrade' && !replay && previous?.open ? previous : null
    return { event, motion, beforeUpgrade, duration: motion?.duration ?? motionDuration(event) }
  })
  if (!model?.open) return { steps }

  // Each car holds its previous position until its turn to move.
  const current = sceneCars(previous?.open ? previous : model, priorCars)
  if (!previous?.open) for (const { motion } of steps) current.delete(motion?.key)
  for (const step of steps) {
    const { event, motion } = step
    if (replay) {
      const { kind, slot = 0 } = event.visual
      const spot = kind === 'deliveryDone' ? model.layout.deliveries?.[slot] :
        kind === 'repairDone' ? model.layout.bays?.[slot] : null
      for (const [key, { p }] of current) if (p === spot) current.delete(key)
    }
    const old = current.get(motion?.sourceKey ?? motion?.key)
    if (motion && !motion.role && old?.vehicle === event.visual.vehicle) {
      step.wheelStart = { distance:old.distance ?? 0, turned:old.turned ?? 0 }
    }
    current.delete(motion?.key)
    current.delete(motion?.sourceKey)
    step.cars = new Map(current)
    if (motion?.end && motion.key) {
      current.set(motion.key, {
        vehicle: event.visual.vehicle, p: motion.end, yaw: parkedHeading(model.layout,motion.end), lift: motion.endLift,
        distance: (step.wheelStart?.distance ?? 0)+motion.path.distance,
        turned: (step.wheelStart?.turned ?? 0)+motion.path.turned,
      })
    }
  }
  return { steps, parkedCars: replay ? priorCars : sceneCars(model,current) }
}

function paintTraffic(ctx, model, time, frame, cars, renderer, moving) {
  const l = model.layout
  const tasks = []
  const { event, motion, wheelStart } = frame ?? {}
  const vehicle = event?.visual.vehicle
  const kind = event?.visual.kind
  const staticCars = frame?.cars ?? cars
  const personAt = (p,role,movement=0,carries=false,trained=false,greeting=false) =>
    tasks.push({ p, draw:()=>person(ctx,l,p,role,movement,carries,trained,greeting) })
  const carAt = (actor) => {
    const pose = carSurface(l,actor,renderer?.axles(actor.vehicle))
    const { p, opacity = 1 } = pose
    ctx.save()
    ctx.globalAlpha *= opacity
    carShadow(ctx,l,pose,renderer)
    ctx.restore()
    tasks.push({ p, draw:()=>{
      ctx.save()
      ctx.globalAlpha *= opacity
      car(ctx,l,pose,renderer)
      ctx.restore()
    } })
  }
  for (const staff of model.people) {
    if (staff.role==='tech' || (kind==='partsArrive' && staff.role==='courier') ||
        (kind==='customerIn' && staff.job===event.visual.job)) continue
    const receiving = staff.serving && staff.role==='advisor'
    personAt(staff.point,staff.role,receiving ? time/520 : 0,false,staff.trained,receiving)
  }
  for (const actor of staticCars.values()) carAt(actor)
  for (const [i,{ position:p }] of model.bays.entries()) {
    const parked = [...staticCars.values()].find(actor => actor.p === p)
    const atLift = moving && (kind==='repairStart' || kind==='repairDone') &&
      Math.hypot(moving.p[0]-p[0],moving.p[1]-p[1])<.03
    const lift = parked?.lift ?? (atLift ? moving.lift : 7)
    paintLift(ctx,l,p,lift)
    const tech = model.people.find(person=>person.worker==='repair' && person.index===i)
    personAt(tech.point,'tech',lift > 24 ? time/505 : 0,false,tech.trained)
  }
  for (const { job, position:p } of model.deliveries) {
    if (!job || !staticCars.has('job:'+job.id)) continue
    personAt([p[0]+.12,p[1]-1.53],'visitor')
  }
  if (moving) {
    if (motion.role) personAt(moving.p,motion.role,moving.distance*7.8,motion.role==='courier')
    else carAt({ ...moving, vehicle, animated: true,
      distance:moving.distance+(wheelStart?.distance ?? 0), turned:moving.turned+(wheelStart?.turned ?? 0),
    })
  }
  tasks.sort((a,b)=>(a.p[0]+a.p[1])-(b.p[0]+b.p[1]))
  for (const task of tasks) task.draw()
}

const lastHits = new WeakMap()

function paintHit(button,geometry) {
  const {x,y,w,h,path} = geometry
  const previous = lastHits.get(button)
  if (x !== previous?.x) button.style.left = x/SCENE_WIDTH*100+'%'
  if (y !== previous?.y) button.style.top = y/SCENE_HEIGHT*100+'%'
  if (w !== previous?.w || h !== previous?.h) {
    button.style.width = w/SCENE_WIDTH*100+'%'
    button.style.height = h/SCENE_HEIGHT*100+'%'
    button.firstElementChild.setAttribute('viewBox','0 0 '+w+' '+h)
  }
  if (path !== previous?.path) button.firstElementChild.firstElementChild.setAttribute('d',path)
  lastHits.set(button,geometry)
}

function trafficHits(markers, model, frame, cars, moving, renderer, revealed) {
  const layout = model.layout
  const staticCars = frame?.cars ?? cars
  const movingKey = frame?.motion?.key
  let hasMarker = false
  for (const button of markers.cars) {
    const key = button.dataset.actor
    const animated = key===movingKey && moving && !frame.motion.role
    const pose = animated ? { ...moving, vehicle:frame.event.visual.vehicle, animated:true } : staticCars.get(key)
    button.toggleAttribute('hidden',!revealed || !pose || (pose.opacity ?? 1)<.18)
    if (button.hidden || pose===markers.poses.get(button)) continue
    markers.poses.set(button,pose)
    const { p,yaw,vehicle,lift,floor } = carSurface(layout,pose,renderer?.axles(pose.vehicle))
    const height = floor+Math.max(0,lift-7)
    paintHit(button,vehicleHit(layout,p,height,vehicle,yaw))
    if (animated) hasMarker = true
  }
  const activeVisitor = frame?.event.visual.kind==='customerIn' ? frame.event.visual.job : null
  for (const worker of markers.workers) {
    worker.toggleAttribute('hidden',!revealed || (worker.dataset.worker==='parts' && frame?.event.visual.kind==='partsArrive') ||
      (worker.dataset.owner !== undefined && !staticCars.has('job:'+worker.dataset.owner)))
  }
  for (const button of markers.visitors) {
    const following = moving && activeVisitor===Number(button.dataset.visitor)
    button.toggleAttribute('hidden',!revealed)
    if (following && revealed) {
      paintHit(button,hitGeometry(visitorOutline(layout,moving.p)))
      hasMarker = true
    } else if (button.dataset.following !== undefined) {
      const visitor = model.people.find(person=>person.job===Number(button.dataset.visitor))
      if (visitor) paintHit(button,hitGeometry(visitorOutline(layout,visitor.point)))
    }
    button.toggleAttribute('data-following',Boolean(following))
  }
  const follower = markers.follower
  const visual = frame?.event.visual
  follower.toggleAttribute('hidden',!revealed || !moving || hasMarker || (moving.opacity ?? 1)<.18 ||
    (frame.motion.role && frame.motion.role!=='visitor'))
  if (follower.hidden) return
  if (markers.followerId!==frame.event.id) {
    markers.followerId = frame.event.id
    follower.dataset.inspect = visual.job ? 'job:'+visual.job : 'garage:'+visual.vehicle
    const name = frame.motion.role==='visitor' ? '顾客' : VEHICLES[visual.vehicle].name
    follower.setAttribute('aria-label','查看'+name+'办理详情')
  }
  if (frame.motion.role==='visitor') paintHit(follower,hitGeometry(visitorOutline(layout,moving.p)))
  else {
    const pose = carSurface(layout,{ ...moving,animated:true },renderer?.axles(visual.vehicle))
    paintHit(follower,vehicleHit(layout,pose.p,pose.floor+Math.max(0,pose.lift-7),visual.vehicle,pose.yaw))
  }
}

const groundCache = new Map()
function groundLayer(model, width, height, vacant = false) {
  const fixtures = model.open && !vacant ? [model.stock,...Object.values(model.capacity)].join(':') : 'vacant'
  const key = [model.id,width,height,fixtures].join('/')
  if (!groundCache.has(key)) {
    const bitmap = document.createElement('canvas')
    bitmap.width = width
    bitmap.height = height
    const ctx = bitmap.getContext('2d',{ alpha:false })
    ctx.scale(width/SCENE_WIDTH,height/SCENE_HEIGHT)
    renderGround(ctx,model,vacant)
    groundCache.set(key,bitmap)
    if (groundCache.size > 4) groundCache.delete(groundCache.keys().next().value)
  }
  return groundCache.get(key)
}

export function mountScene(ground, canvas, model, clip, onFrame, frozen) {
  const background = ground.getContext('2d',{ alpha:false })
  const ctx = canvas.getContext('2d')
  const cars = model.open ? sceneCars(model,clip?.parkedCars) : new Map()
  const renderer = model.open ? vehicleRenderer() : null
  const world = canvas.parentElement
  const layer = world?.querySelector('.scene-spots')
  const markers = layer && model.open ? {
    cars:layer.querySelectorAll('[data-actor]'), visitors:layer.querySelectorAll('[data-visitor]'),
    follower:layer.querySelector('[data-motion-spot]'), workers:layer.querySelectorAll('[data-worker],[data-owner]'), poses:new WeakMap(),
  } : null
  const requested = new Set()
  let raf, idleTimer, lastLabel, lastReveal, disposed = false, dirty = true

  function schedule() {
    if (!disposed && raf === undefined) raf = requestAnimationFrame(draw)
  }

  function invalidate() {
    dirty = true
    schedule()
  }

  function requestVehicle(vehicle) {
    if (requested.has(vehicle)) return
    requested.add(vehicle)
    loadArtwork(vehicle).then(invalidate)
    renderer?.ready([vehicle]).then(invalidate)
  }

  function resize() {
    const displayWidth = canvas.getBoundingClientRect().width || canvas.clientWidth
    const width = Math.min(1920,Math.max(1,Math.round(displayWidth*Math.min(window.devicePixelRatio,2))))
    const height = Math.max(1, Math.round(width*SCENE_HEIGHT/SCENE_WIDTH))
    if (canvas.width !== width || canvas.height !== height || lastReveal === undefined) {
      for (const layer of [ground, canvas]) {
        layer.width = width
        layer.height = height
      }
      ctx.setTransform(width/SCENE_WIDTH,0,0,height/SCENE_HEIGHT,0,0)
      lastReveal = undefined
      return true
    }
    return false
  }

  function draw(now) {
    raf = undefined
    clearTimeout(idleTimer)
    const frame = frozen ? null : clipFrame(clip,now)
    const key = frame?.event.id
    const changed = key !== lastLabel
    if (changed) {
      lastLabel = key
      onFrame(frame)
    }
    const reveal = frame?.beforeUpgrade ? Math.min(1,frame.progress*3) :
      frame?.event.visual.kind === 'open' ? Math.max(0,Math.min(1,(frame.progress-.10)/.27)) : 1
    const revealChanged = reveal !== lastReveal
    if (revealChanged) {
      const { width, height } = ground
      if (reveal < 1) background.drawImage(groundLayer(frame?.beforeUpgrade ?? model,width,height,!frame?.beforeUpgrade),0,0)
      if (reveal > 0) {
        background.globalAlpha = reveal
        background.drawImage(groundLayer(model,width,height),0,0)
        background.globalAlpha = 1
      }
      lastReveal = reveal
    }
    const visibleCars = frame?.cars ?? cars
    for (const actor of visibleCars.values()) requestVehicle(actor.vehicle)
    if (frame?.motion && !frame.motion.role) requestVehicle(frame.event.visual.vehicle)

    const playing = frame && clip.pausedAt === undefined
    const working = model.active && !frozen && (model.people.some(staff=>staff.serving && staff.role==='advisor') ||
      [...visibleCars.values()].some(actor => actor.lift > 24))
    if (dirty || changed || revealChanged || (playing && frame.motion) || working) {
      ctx.clearRect(0,0,SCENE_WIDTH,SCENE_HEIGHT)
      const moving = frame?.motion?.path ? followPath(frame.motion.path,frame.progress) : null
      if (model.open && (frame?.beforeUpgrade || reveal > .13)) {
        ctx.globalAlpha = frame?.beforeUpgrade ? 1 : reveal
        paintTraffic(ctx,model,model.active&&!frozen ? now : 0,frame,cars,renderer,moving)
        ctx.globalAlpha = 1
      }
      if (markers && model.open) trafficHits(markers,model,frame,cars,moving,renderer,Boolean(frame?.beforeUpgrade) || reveal>.13)
      dirty = false
    }
    if (playing) schedule()
    else if (working) idleTimer = setTimeout(schedule,160)
  }

  resize()
  draw(performance.now())
  const refreshResolution = () => { if (resize()) invalidate() }
  const observer = new ResizeObserver(refreshResolution)
  observer.observe(canvas)
  world?.addEventListener('scenezoom',refreshResolution)
  return () => {
    disposed = true
    cancelAnimationFrame(raf)
    clearTimeout(idleTimer)
    observer.disconnect()
    world?.removeEventListener('scenezoom',refreshResolution)
  }
}
