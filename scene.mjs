import { dayOf, jobsInSlots, jobStatus, needsPart } from './game.mjs?v=4'
import { projectAt } from './camera.mjs?v=4'
import { MODELS, NEW_ENERGY_MODELS, VEHICLES, vehicleImage } from './vehicles.mjs?v=4'

export const SCENE_WIDTH = 1200
export const SCENE_HEIGHT = 650

const SHOPS = {
  hub: { ox: 563, oy: 150, w: 13, d: 8.15, showroom: [2.7, 4.3], secondCar: [5.3, 3.24], desk: [1.8, 2],
    parts: [7.15, 1.5], intake: [10.55, 8.9], waiting: [[9.12, 8.92], [12.15, 8.92]],
    bays: [[8.6, 4.04], [10.22, 4.04], [11.85, 4.04]], deliveries: [[5.45, 6.40], [7.0, 6.40], [8.55, 6.40]] },
  retail: { ox: 595, oy: 163, w: 10, d: 7.5, showroom: [2.85, 4.15], secondCar: [6.0, 4.1], desk: [4.6, 1.85] },
  service: { ox: 573, oy: 161, w: 11.3, d: 7.85, desk: [1.75, 2], parts: [7.0, 1.53],
    intake: [2.55, 6.25], waiting: [[5.5, 8.75], [7.22, 8.75]], bays: [[8.3, 4.86]] },
}

const SCENE_COLORS = {
  asphalt: '#9ba8a5', ground: '#d4ddc1', shade: '#6d7d7250', wall: '#f7f3e3', glass: '#aad0cc',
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
export const motionTitle = (event) => LABELS[event.visual.kind] ?? event.title
export const motionDuration = (event, replay) => replay && ['deliveryDone', 'repairDone'].includes(event.visual.kind) ? 3500 :
  event.visual.kind === 'open' ? 2250 : 1650

export function clipFrame(clip, now) {
  if (!clip) return null
  let elapsed = now - clip.start
  for (const event of clip.events) {
    const duration = motionDuration(event, clip.replay)
    if (elapsed < duration) return { event, progress: Math.max(0, elapsed / duration), replay: clip.replay }
    elapsed -= duration
  }
  return null
}

const project = (layout, x, y, z = 0) => projectAt(layout.ox, layout.oy, 42, x, y, z)
const shade = (fill, factor) => '#' + [1, 3, 5].map((i) =>
  Math.min(255, Math.round(parseInt(fill.slice(i, i + 2), 16) * factor)).toString(16).padStart(2, '0')).join('')
const carArt = new Map()
let artworkReady

function loadArtwork() {
  artworkReady ??= Promise.all(MODELS.map((model) => new Promise((resolve) => {
    const img = new Image()
    img.onload = () => {
      carArt.set(model, img)
      resolve()
    }
    img.onerror = resolve
    img.src = vehicleImage(model)
  })))
  return artworkReady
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

function tree(ctx, l, x, y, scale = 1) {
  const [cx, cy] = project(l,x,y)
  oval(ctx, cx+7,cy+3,24*scale,8*scale,'#758f6640')
  line(ctx,[cx,cy],[cx,cy-29*scale],'#8d805f',4*scale)
  oval(ctx,cx,cy-32*scale,19*scale,20*scale,'#7f9e6b')
  oval(ctx,cx-7*scale,cy-39*scale,14*scale,16*scale,'#a6bd82')
  oval(ctx,cx+8*scale,cy-28*scale,12*scale,13*scale,'#91ae77')
}

function car(ctx, l, p, id, lift = 0, yaw = 0) {
  const { width, length, roof, shape: body, color } = VEHICLES[id]
  const cos = Math.cos(yaw), sin = Math.sin(yaw)
  const point = (x, y, z = 0) => project(l, p[0]+x*cos-y*sin, p[1]+x*sin+y*cos, z+lift)
  const [sx,sy] = project(l,...p)
  oval(ctx, sx+3, sy+6, 45*length, 20*width, SCENE_COLORS.shade)
  const side = cos + sin >= 0 ? 1 : -1
  const front = cos - sin >= 0
  const bumper = front ? length : -length
  const deck = body === 'SUV' ? 21 : 17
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

function person(ctx, l, p, role, motion = 0, carries = false) {
  const color = { advisor:'#5c8c7e', tech:'#437582', visitor:'#bd8d61', courier:'#778e50' }[role]
  const [x,y] = project(l,...p,7)
  const walk = Math.sin(motion) * 3
  oval(ctx,x+2,y+2,7,3,'#62796f46')
  line(ctx,[x-2,y-9],[x-3+walk,y+1],'#354c46',3)
  line(ctx,[x+2,y-9],[x+3-walk,y+1],'#354c46',3)
  shape(ctx,[[x-5,y-24],[x+5,y-24],[x+4,y-8],[x-4,y-8]],color)
  line(ctx,[x-5,y-21],[x-7,y-14+walk],color,3)
  line(ctx,[x+4,y-21],[x+7,y-14-walk],color,3)
  oval(ctx,x,y-28,4.5,5,'#d5a278')
  oval(ctx,x,y-32,4.8,2.5,role==='tech'?'#5e8c9b':'#405b4f')
  if (carries) box(ctx,l,p[0]+.16,p[1]+.11,.31,.25,8,'#dcb57a',13)
}

function paintBay(ctx,l,p) {
  const [x,y] = p
  tile(ctx,l,x-.64,y-1.31,1.28,2.65,'#a9b8b0',7)
  for (const offset of [-.69,.69]) {
    line(ctx,project(l,x+offset,y-1.41,8),project(l,x+offset,y+1.37,8),'#edcd86',2.4)
    box(ctx,l,x+offset-.05,y-.42,.105,.16,48,'#d8a760',7)
  }
  box(ctx,l,x-.38,y-1.51,.32,.20,19,'#7a979f',7)
}

function paintRack(ctx,l,p,filled) {
  const [x,y] = p
  for (const z of [8,24,40]) {
    box(ctx,l,x,y,1.66,.40,3,'#6f9187',z)
    if (filled) for (let i=0;i<3;i+=1) {
      box(ctx,l,x+.07+i*.52,y+.06,.38,.27,10,i%2?'#89aca0':'#d6b17d',z+3)
    }
  }
  for (const dx of [0,1.6]) box(ctx,l,x+dx,y+.41,.052,.061,43,'#618475',7)
}

function renderGround(ctx, model, vacant) {
  const { layout:l, open, bays, deliveries, stock } = model
  ctx.fillStyle = '#e9eddd'
  ctx.fillRect(0,0,SCENE_WIDTH,SCENE_HEIGHT)
  const street = l.d+2.45
  tile(ctx,l,-.45,-.25,l.w+1.22,l.d+4.2,'#c1caac',-11)
  tile(ctx,l,-.55,-.35,l.w+1.22,l.d+4.2,SCENE_COLORS.ground)
  tile(ctx,l,-.52,street-.32,l.w+1.18,1.55,SCENE_COLORS.asphalt)
  tile(ctx,l,-.51,street-.50,l.w+1.16,.18,'#efe9d6')
  for (let x = -.25; x < l.w+.15; x+=1.2) line(ctx,project(l,x,street+.47),project(l,x+.61,street+.47),'#f4eac8',2)
  for (const p of [[.02,1.25],[.02,3.3],[.02,6.1],[l.w+.4,1.5],[l.w+.4,5.5],[2.2,l.d+3.55],[l.w-1.55,l.d+3.65]]) tree(ctx,l,...p)
  tile(ctx,l,.78,.77,l.w-.42,l.d-.36,'#829b8b43')
  box(ctx,l,1,1,l.w-1,l.d-1,6,'#f6f0df')
  const showroomEdge = l.showroom ? (model.id==='retail'?l.w:l.parts[0]-.45) : 3.9
  tile(ctx,l,1.02,1.01,showroomEdge-1.02,l.d-1.06,'#f0efe4',6)
  for (let x=1.5; x<showroomEdge; x+=.5) line(ctx,project(l,x,1.02,7),project(l,x,l.d,7),'#d6dace')
  for (let y=1.5; y<l.d; y+=.5) line(ctx,project(l,1.01,y,7),project(l,showroomEdge,y,7),'#d6dace')
  if (l.parts) tile(ctx,l,showroomEdge,1.02,l.w-showroomEdge,l.d-1.07,'#cbd3c9',6)
  box(ctx,l,1,1,l.w-1,.15,58,SCENE_COLORS.wall,6)
  box(ctx,l,1,1,.16,l.d-1,58,SCENE_COLORS.wall,6)
  box(ctx,l,1.86,1.02,2.4,.22,17,open&&!vacant ? '#719e8e' : '#aaa99a',62)
  if (open&&!vacant) line(ctx,project(l,1.95,1.25,69),project(l,4.16,1.25,69),'#d9f1d6',2)
  for (let x=1.32; x<l.w-.49; x+=.54) {
    shape(ctx,[project(l,x,1.15,47),project(l,x+.42,1.15,47),project(l,x+.42,1.15,25),project(l,x,1.15,25)],SCENE_COLORS.glass)
  }
  for (let y=1.65;y<l.d-.5;y+=1) {
    shape(ctx,[project(l,1.16,y,48),project(l,1.16,y+.61,48),project(l,1.16,y+.61,26),project(l,1.16,y,26)],'#bad1c4')
  }
  for (const [x,y] of l.waiting ?? []) {
    tile(ctx,l,x-.62,y-1.05,1.28,2.13,'#bfc8b6')
    line(ctx,project(l,x-.64,y-1.12),project(l,x-.64,y+1.15),'#e9ddad',2)
  }
  if (!open || vacant) {
    for (const [x,y] of [[2.65,3.4],[5.11,4.5],[l.w-.96,5.6]]) {
      box(ctx,l,x,y,.54,.47,14,'#c5ac7e',7)
      line(ctx,project(l,x+.25,y,21),project(l,x+.25,y+.48,21),'#eee2ba',2)
    }
    return
  }
  const [dx,dy] = l.desk
  box(ctx,l,dx,dy,1.65,.49,28,'#86a99d',7)
  box(ctx,l,dx+.32,dy+.05,.40,.19,6,'#527376',35)
  if (model.id !== 'hub') box(ctx,l,dx+1.95,dy+1.1,.80,.37,20,'#d7b17f',7)
  if (l.showroom) {
    for (const [x,y] of [l.showroom, l.secondCar]) tile(ctx,l,x-.76,y-1.28,1.52,2.61,'#dbe2d6',7)
    if (model.id === 'retail') {
      box(ctx,l,7.52,5.8,1.37,.49,19,'#9fb3a2',7)
      box(ctx,l,8,6.51,.52,.38,12,'#c5ad8c',7)
    }
  }
  if (model.id==='service') {
    box(ctx,l,8.96,2.13,1.48,.42,22,'#97aead',7)
    box(ctx,l,9.77,2.17,.46,.27,7,'#7f7160',29)
    for (let i=0;i<3;i+=1) box(ctx,l,2.2+i*.49,4.04,.33,.33,17,'#a5bab0',7)
  }
  if (l.parts) paintRack(ctx,l,l.parts,stock)
  for (const { position:p } of deliveries) {
    tile(ctx,l,p[0]-.65,p[1]-1.29,1.3,2.43,'#b2c4ae',7)
    line(ctx,project(l,p[0]-.65,p[1]-1.30,8),project(l,p[0]-.65,p[1]+1.14,8),'#fcf2ce',2.7)
  }
  for (const { position } of bays) paintBay(ctx,l,position)
}

function target(layout, key, position, label, name, status = '', z = 21) {
  const [x,y] = project(layout,...position,z)
  return { key, label, name, status, x: x/SCENE_WIDTH*100, y:y/SCENE_HEIGHT*100 }
}

export function describeScene(state, id) {
  const layout = SHOPS[id]
  const store = state.stores[id]
  const open = Boolean(store)
  const jobs = state.jobs.filter((job) => job.shop === id && job.completed === null)
  const targets = []
  const people = []
  const display = []
  if (!open) return { layout, id, open, targets, people, jobs, waiting:[], bays:[], deliveries:[] }
  people.push({ point: [layout.desk[0]+.22,layout.desk[1]+.82], role:'advisor' })

  if (layout.showroom) {
    const day = dayOf(state.tick)
    const otherModels = id === 'retail' ? NEW_ENERGY_MODELS : ['n7','n6','nx7','nx8','teana','sylphy']
    const featured = otherModels[(day-1) % otherModels.length]
    const main = id === 'retail' ? otherModels[day % otherModels.length] : day % 2 ? 'sylphy' : 'teana'
    display.push({ vehicle:main, position:layout.showroom }, { vehicle:featured, position:layout.secondCar })
    targets.push(target(layout,'sales',layout.showroom,'展厅 · 看车试驾','打开看车区和试驾安排'))
    targets.push(target(layout,'model:'+featured,layout.secondCar,VEHICLES[featured].name,'查看展车 '+VEHICLES[featured].name,'',26))
    const lead = jobs.find(({ stage }) => ['lead','test','contract'].includes(stage))
    if (lead && (lead.stage !== 'test' || lead.until === null)) {
      const p = [layout.showroom[0]+1.08,layout.showroom[1]+.50]
      people.push({ point:p, role:'visitor', job:lead.id }, { point:[p[0]+.49,p[1]-.32], role:'advisor' })
      targets.push(target(layout,'job:'+lead.id,p,'',lead.customer+' · 看车和试驾'))
    }
  }
  if (layout.parts) {
    targets.push(target(layout,'parts',[layout.parts[0]+.72,layout.parts[1]+.24],'零件库','查看库里的零件和运送进度','',26))
    people.push({ point:[layout.parts[0]+1.04,layout.parts[1]+.87], role:'courier' })
  }
  const bays = jobsInSlots(state,id,'repair').map((job,i) => {
    const position = layout.bays[i]
    targets.push({ ...target(layout,job?'job:'+job.id:'bay:'+i,position,job?'维修中':'维修台 '+(i+1),
      job?job.customer+' · '+VEHICLES[job.vehicle].name+'维修中':'打开 '+(i+1)+' 号维修台',job?'live':'',job?35:10), repair: true })
    return { job, position }
  })
  const deliveries = jobsInSlots(state,id,'delivery').map((job,i) => {
    const position = layout.deliveries[i]
    targets.push(target(layout,job?'job:'+job.id:'delivery',position,job?'提车前检查':'提车位 '+(i+1),
      job?job.customer+' · '+VEHICLES[job.vehicle].name+'提车前检查':'打开提车区 '+(i+1),job?'live':''))
    return { job, position }
  })
  const wait = jobs.filter((job) => job.stage === 'repair' && job.until === null)
  wait.sort((a,b) => Number(needsPart(state,b))-Number(needsPart(state,a)))
  const waiting = wait.slice(0,layout.waiting?.length ?? 0).map((job,i) => {
    const position = layout.waiting[i]
    const status = jobStatus(state,job)
    targets.push(target(layout,'job:'+job.id,position,status,
      job.customer+' · '+VEHICLES[job.vehicle].name+' · '+status,needsPart(state,job)?'attention':''))
    return { job, position }
  })
  const intake = jobs.find((job) => job.stage==='intake' && job.until!==null)
  if (intake) targets.push(target(layout,'job:'+intake.id,layout.intake,'登记维修',intake.customer+' · 登记维修','live'))
  else if (layout.intake) targets.push(target(layout,'intake',layout.intake,'维修登记','维修登记和等待修理的车辆','',10))
  const parked = id === 'hub' ? MODELS.filter((v)=>state.vehicles[v]>0).slice(0,3) : []
  return { layout,id,open,targets,people,jobs,bays,deliveries,waiting,intake,parked,display,
    stock:Object.values(store.parts).some((n)=>n>0), active:!state.paused }
}

function paintPeopleAndCars(ctx, model, time, visual) {
  const l = model.layout
  const skip = visual?.job
  const tasks = []
  const personAt = (p,role,movement=0) => tasks.push({ p, draw:()=>person(ctx,l,p,role,movement) })
  const carAt = (p,job,lift=7) => {
    if (job.id !== skip) tasks.push({ p, draw:()=>car(ctx,l,p,job.vehicle,lift) })
  }
  for (const exhibit of model.display) carAt(exhibit.position, { vehicle:exhibit.vehicle, id:'exhibit' })
  for (const staff of model.people) {
    if (!staff.job || staff.job!==skip) personAt(staff.point,staff.role,Math.sin(time/580)*.35)
  }
  for (const [i,type] of model.parked.entries()) {
    if (['open','stockArrive'].includes(visual?.kind) && visual.vehicle === type) continue
    carAt([2.9+i*1.42,l.d+1.12],{ vehicle:type, id:'stock' })
  }
  for (const { job, position:p } of model.bays) {
    if (!job || job.id !== skip) personAt([p[0]-.76,p[1]+.55],'tech',job ? time/185:0)
    if (job && job.id!==skip) {
      line(ctx,project(l,p[0]-.66,p[1]-.39,28),project(l,p[0]+.64,p[1]-.39,28),'#8f754d',4.5)
      line(ctx,project(l,p[0]-.66,p[1]+.45,28),project(l,p[0]+.64,p[1]+.45,28),'#8f754d',4.5)
      carAt(p,job,26)
    }
  }
  for (const { job, position:p } of model.deliveries) {
    if (!job || job.id === skip) continue
    carAt(p,job)
    personAt([p[0]+.72,p[1]+.36],'visitor',time/650)
  }
  for (const { job, position:p } of model.waiting) carAt(p,job)
  if (model.intake) {
    carAt(l.intake,model.intake)
    personAt([l.intake[0]-.68,l.intake[1]+.46],'advisor')
  }
  tasks.sort((a,b)=>(a.p[0]+a.p[1])-(b.p[0]+b.p[1]))
  for (const task of tasks) task.draw()
}

function travel(points, progress) {
  const lengths = points.slice(1).map((p,i) => Math.hypot(p[0]-points[i][0],p[1]-points[i][1]))
  let left = Math.max(0,Math.min(1,progress))*lengths.reduce((total,n)=>total+n,0)
  let i = 0
  while (i+1 < lengths.length && left > lengths[i]) { left -= lengths[i]; i+=1 }
  const [x,y] = points[i]
  const [dx,dy] = [points[i+1][0]-x,points[i+1][1]-y]
  const fraction = lengths[i] ? Math.min(1,left/lengths[i]) : 1
  return { p: [x+dx*fraction,y+dy*fraction], yaw:Math.atan2(-dx,dy) }
}

function paintMotion(ctx, model, frame, time) {
  const l=model.layout
  const { visual }=frame.event
  const p=frame.progress
  const { kind,slot=0 }=visual
  const repair = kind.startsWith('repair')
  const test = kind.startsWith('test')
  const road = l.d+2.62
  const vehicle = visual.vehicle ?? 'n7'
  const bay = l.bays?.[slot] ?? l.bays?.[0]
  const delivery = l.deliveries?.[slot] ?? l.deliveries?.[0]
  const entrance = [l.w+.28,road]
  const exit = [-.4,road]
  const trackTo = (v) => [entrance,[v[0],road],v]
  const trackOut = (v) => [v,[v[0],road],exit]
  if (kind==='partsArrive' && l.parts) {
    const to = [l.parts[0]+.54,l.parts[1]+.92]
    const path = travel([[l.w-.55,l.d+.76],[to[0],l.d+.76],to],p)
    person(ctx,l,path.p,'courier',p*29,true)
    return
  }
  if (kind==='upgrade') {
    const spot = visual.resource==='repair'?bay:delivery
    if (!spot) return
    const [x,y]=project(l,...spot,30)
    oval(ctx,x,y,30+13*p,12+9*p,'#f4d68b70')
    person(ctx,l,[spot[0]-.7,spot[1]+1-p*.58],'tech',p*17)
    return
  }
  if (kind==='open' && !visual.vehicle && !l.intake) {
    person(ctx,l,[l.showroom[0]+1.1,l.d-2.8*p],'visitor',p*37)
    return
  }
  if (kind==='customerIn') {
    const location = [l.showroom[0]+1.08,l.showroom[1]+.5]
    person(ctx,l,travel([[location[0]+.75,l.d+.76],[location[0]+.75,location[1]],location],p).p,'visitor',p*40)
    return
  }
  if (kind==='handoff' || kind==='partsSent') return
  const parking = [2.9+Math.max(0,model.parked.indexOf(visual.vehicle))*1.42,l.d+1.12]
  const position = repair ? bay : test ? [l.showroom[0]+1.4,l.d+.75] :
    kind==='stockArrive'||(kind==='open'&&model.id==='hub') ? parking :
    kind==='intake'||kind==='open' ? l.intake : delivery
  if (!position) return
  const done = kind.endsWith('Done')
  let path = trackTo(position), progress=p, lift=7
  if (kind==='testOut') path=trackOut(position)
  if (kind==='open') progress=Math.max(0,(p-.34)/.66)
  if (kind==='open' && p<.34) return
  if (kind==='repairStart') {
    progress=Math.min(1,p/.74)
    lift=7+Math.max(0,(p-.74)/.26)*19
  }
  if (done && frame.replay && p<.70) {
    progress=Math.min(1,p/.37)
    lift = repair ? 7+Math.max(0,1-Math.abs(p-.52)/.14)*19 : 7
    if (p>.34) person(ctx,l,[position[0]+.71,position[1]+.56],repair?'tech':'visitor',p*35)
  } else if (done) {
    path=trackOut(position)
    progress=frame.replay?(p-.70)/.30:Math.max(0,(p-.13)/.87)
    lift=repair&&!frame.replay?7+19*Math.max(0,1-p/.15):7
    if (!repair && p<.26) person(ctx,l,[position[0]+.75,position[1]+1.05-p*2.3],'visitor',p*42)
  }
  const at=travel(path,progress)
  car(ctx,l,at.p,vehicle,lift,at.yaw)
  if (kind==='repairStart' || (done && repair)) {
    person(ctx,l,[position[0]-.76,position[1]+.5],'tech',time/185)
  }
}

function layer(model, vacant) {
  const bitmap=document.createElement('canvas')
  bitmap.width=SCENE_WIDTH*2
  bitmap.height=SCENE_HEIGHT*2
  const ctx=bitmap.getContext('2d')
  ctx.scale(2,2)
  renderGround(ctx,model,vacant)
  return bitmap
}

export function mountScene(canvas, model, clip, onFrame, frozen) {
  const ctx=canvas.getContext('2d')
  ctx.setTransform(canvas.width/SCENE_WIDTH,0,0,canvas.height/SCENE_HEIGHT,0,0)
  const solid=layer(model,false)
  const before=clip?.events.some(({visual})=>visual.kind==='open') ? layer(model,true) : null
  let raf, rendered=-Infinity, lastLabel, disposed=false
  function draw(now) {
    raf = undefined
    if (now-rendered>=32 || frozen) {
      rendered=now
      const frame=frozen?null:clipFrame(clip,now)
      const key=frame?.event.id
      if (key!==lastLabel) {
        lastLabel=key
        onFrame(frame)
      }
      const reveal = frame?.event.visual.kind==='open' ? Math.max(0,Math.min(1,(frame.progress-.10)/.27)) : 1
      if (before && reveal<1) ctx.drawImage(before,0,0,SCENE_WIDTH,SCENE_HEIGHT)
      ctx.globalAlpha = reveal
      ctx.drawImage(solid,0,0,SCENE_WIDTH,SCENE_HEIGHT)
      if (model.open && reveal>.13) paintPeopleAndCars(ctx,model,model.active&&!frozen?now:0,frame?.event.visual)
      if (frame) paintMotion(ctx,model,frame,now)
      ctx.globalAlpha = 1
    }
    if (!frozen && (model.active || clipFrame(clip,now))) raf=requestAnimationFrame(draw)
  }
  draw(performance.now())
  if (model.open && carArt.size < MODELS.length) {
    loadArtwork().then(() => {
      if (!disposed && raf === undefined) {
        rendered = -Infinity
        draw(performance.now())
      }
    })
  }
  return () => { disposed=true; cancelAnimationFrame(raf) }
}
