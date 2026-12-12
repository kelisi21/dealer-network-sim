import { MODELS, NEW_ENERGY_MODELS, VEHICLES } from './vehicles.mjs?v=4'
import { collectBadges, customerNeed, experienced, ROLES } from './career.mjs?v=1'

export const DAY_TICKS = 16
export const MINUTES_PER_TICK = 30
export const TICK_MS = 60 * 60 * 1000 / DAY_TICKS
export const MAX_IDLE_MS = 8 * 60 * 60 * 1000
const INITIAL_GARAGE_SPACES = 4
const LEGACY_GARAGE_SPACES = 6
const INITIAL_WAITING_SPACES = 2

const UPGRADES = {
  sales: { area: '展厅', unit: '接待位', added: '新增 1 个接待位和 1 个试驾位，并摆上第 3 台展车。', limit: 2, step: 1, price: 18_000, daily: 220 },
  delivery: { area: '提车区', unit: '提车位', added: '可多安排 1 台车同时做提车前检查。', limit: 3, step: 1, price: 20_000, daily: 280 },
  intake: { area: '维修登记', unit: '登记位', added: '可多接待 1 台到店登记的车辆。', limit: 2, step: 1, price: 16_000, daily: 180 },
  repair: { area: '维修区', unit: '维修台', added: '可多安排 1 台车同时维修。', limit: 3, step: 1, price: 24_000, daily: 280 },
  garage: { area: '待售车库', unit: '车位', added: '开放 2 个车位，现有暂存车辆优先补入。', limit: 8, step: 2, price: 14_000, daily: 120 },
  waiting: { area: '等候区', unit: '车位', added: '可多停 1 台在店等候维修的车。', limit: 3, step: 1, price: 11_000, daily: 80 },
  parts: { area: '零件库', unit: '货架', added: '增加 1 组货架，常用零件每批补货从 3 件增加到 5 件。', limit: 2, step: 1, price: 10_000, daily: 90 },
}

export const PARTS = {
  maintenance: { name: '常用保养套件', cost: 180, price: 480 },
  electric: { name: '新能源车检查用品', cost: 120, price: 340 },
  repair: { name: '修车零件', cost: 420, price: 1_050 },
}

export const SITES = {
  avenue: { name: '城东汽车商圈', setup: 59_000, fixed: 1_400, detail: '试驾需求较多，租金较高' },
  garden: { name: '滨江汽车商圈', setup: 49_000, fixed: 1_160, detail: '保养预约较多，租金较低' },
}

export const TEAMS = {
  balanced: { name: '基础配置', delivery: 1, repair: 1, setup: 0, fixed: 0 },
  service: { name: '多一个维修台', delivery: 1, repair: 2, setup: 15_000, fixed: 350 },
  delivery: { name: '多一个提车位', delivery: 2, repair: 1, setup: 15_000, fixed: 350 },
}

export const BRANCHES = {
  retail: {
    name: '星洲广场零售中心',
    type: '零售中心',
    setup: 75_000,
    fixed: 760,
    detail: '顾客在这里看车、试驾和下单，首店负责备车，顾客去首店提车。',
  },
  service: {
    name: '滨河社区服务中心',
    type: '服务中心',
    setup: 92_000,
    fixed: 960,
    detail: '这里可以保养和修车，也能从首店调来缺少的零件。',
  },
}

const INITIAL_PARTS = { maintenance: 6, electric: 4, repair: 3 }
const SERVICE_PARTS = { maintenance: 4, electric: 2, repair: 0 }
const CREDIT_BUFFER = 3
const SAVE_VERSION = 8
const EXPRESS_FEE = 80
const EXPRESS_TICKS = 2
const STAGES = {
  lead: { resource: 'sales', ticks: 1, waiting: '等顾问联系' },
  test: { resource: 'sales', ticks: 1, waiting: '待试驾' },
  contract: { resource: 'sales', ticks: 1, waiting: '待确认订单' },
  handoff: { resource: 'sales', ticks: 1, waiting: '等首店接单' },
  delivery: { resource: 'delivery', ticks: 2, waiting: '等提车前检查' },
  intake: { resource: 'intake', ticks: 1, waiting: '等维修登记' },
  repair: { resource: 'repair', ticks: 2, waiting: '等维修台' },
}
const CUSTOMERS = ['林女士', '周先生', '陈女士', '许先生', '李女士', '邓先生', '贺女士', '何先生',
  '陆先生', '张女士', '郑先生', '肖女士', '王女士', '苏先生', '沈女士', '姚先生', '蒋女士', '高先生']
const SALES_ROTATION = ['n7', 'sylphy', 'n6', 'teana', 'nx7', 'nx8']
const LEGACY_MODELS = { fuel: 'sylphy', electric: 'n7' }
const initialStock = () => Object.fromEntries(MODELS.map((id) => [id, 0]))
const emptyGarage = (size = INITIAL_GARAGE_SPACES) => Array(size).fill(null)

function restoreModels(state) {
  const stock = initialStock()
  for (const [id, amount] of Object.entries(state.vehicles)) stock[LEGACY_MODELS[id] ?? id] = amount
  state.vehicles = stock
  for (const item of [...state.jobs, ...state.shipments, ...state.events.map(({ visual }) => visual).filter(Boolean)]) {
    const model = LEGACY_MODELS[item.vehicle]
    if (model) item.vehicle = model
  }
}

function previousShippingFee(state, job) {
  const sent = state.events.find(({ visual }) => visual?.kind === 'partsSent' && visual.job === job.id)
  if (sent) return /^加急(?:送零件|调拨) · /.test(sent.title) ? EXPRESS_FEE : 0
  const shipment = state.shipments.find(({ jobId }) => jobId === job.id)
  if (shipment) {
    if (!shipment.source) return 0
    if (shipment.departed === undefined) return null
    return shipment.eta - shipment.departed === EXPRESS_TICKS ? EXPRESS_FEE : 0
  }
  if (job.stage === 'intake' ||
      (job.completed === null && job.until === null && job.eta === null && !job.reserved)) return 0
  const historyCoversJob = state.events.at(-1)?.id <= job.id
  const unlinkedRush = state.events.some((event) =>
    !event.visual && event.id > job.id && event.shop === job.shop && /^加急(?:送零件|调拨) · /.test(event.title))
  return historyCoversJob && !unlinkedRush ? 0 : null
}

function baseReceipt(job) {
  if (job.benefit) return 0
  return (job.part ? PARTS[job.part] : VEHICLES[job.vehicle]).price
}

function earlierRepair(event) {
  const benefit = /^本(?:单|次)免检查/.test(event.detail)
  if (benefit || /^已用到常用保养套件|^常规保养套件已经安装/.test(event.detail)) {
    return { part: 'maintenance', benefit }
  }
  if (/^已用到新能源车检查用品|^新能源检查耗材已经安装/.test(event.detail)) return { part: 'electric' }
  if (/^已用到修车零件|^机修备件已经安装/.test(event.detail)) return { part: 'repair' }
  return null
}

function restorePayments(state) {
  for (const stats of [state.today, state.totals, ...state.reports]) {
    // Earlier saves stored revenue minus the cost of vehicles and parts.
    stats.itemCosts ??= stats.revenue - stats.contribution
    delete stats.contribution
  }
  const jobsById = new Map()
  for (const job of state.jobs) {
    jobsById.set(job.id, job)
    if (job.part && job.shippingFee === undefined) job.shippingFee = previousShippingFee(state, job)
    if (job.completed !== null && (job.part || job.stage === 'delivery')) job.received ??= baseReceipt(job)
  }
  for (const event of state.events) {
    const { visual, earnings } = event
    if (!['deliveryDone', 'repairDone'].includes(visual?.kind)) continue
    const service = visual.kind === 'repairDone'
    if (earnings) {
      event.payment = { service, received: earnings.revenue, itemCost: earnings.cost, shippingFee: earnings.shippingFee }
      delete event.earnings
      continue
    }
    const retained = jobsById.get(visual.job)
    if (retained) {
      event.payment = jobBilling(retained)
      continue
    }
    const detail = service ? earlierRepair(event) : { vehicle: visual.vehicle }
    if (!detail) continue
    const job = { ...detail, id: visual.job, shop: event.shop, completed: event.tick }
    if (service) job.shippingFee = previousShippingFee(state, job)
    job.received = baseReceipt(job)
    event.payment = jobBilling(job)
  }
}

function restoreCashEntries(events) {
  for (const event of events) {
    if (event.cashLines) continue
    const paid = /^已付(进车款|零件款|加急运费) ¥([\d,]+)。/.exec(event.detail)
    if (paid) {
      const label = paid[1] === '零件款' ? '零件采购款' : paid[1]
      event.cashLines = [charge(label, Number(paid[2].replaceAll(',', '')))]
      event.detail = event.detail.slice(paid[0].length)
    } else if (event.detail.startsWith('这次送货免运费。')) {
      event.cashLines = [charge('普通运费', 0)]
      event.detail = event.detail.slice('这次送货免运费。'.length)
    }
  }
}

export function restoreGame(state) {
  if (state.version >= SAVE_VERSION) return state
  if (state.version < 6) {
    if (state.version === 1) restoreModels(state)
    if (state.version < 4) restorePayments(state)
    restoreCashEntries(state.events)
    if (!state.garage) {
      const garage = MODELS.filter((vehicle) => state.vehicles[vehicle] > 0)
      for (const vehicle of MODELS) {
        for (let unit = 1; unit < state.vehicles[vehicle] && garage.length < LEGACY_GARAGE_SPACES; unit += 1) garage.push(vehicle)
      }
      state.garage = emptyGarage(LEGACY_GARAGE_SPACES)
      garage.forEach((vehicle, slot) => { state.garage[slot] = vehicle })
    }
    for (const [shop, { capacity }] of Object.entries(state.stores)) {
      for (const resource of Object.keys(capacity)) {
        jobsInSlots(state, shop, resource).forEach((job, slot) => { if (job) job.slot = slot })
      }
      if (capacity.repair) parkWaiting(state, shop)
    }
  }
  if (state.stores.hub) state.stores.hub.capacity.garage = state.garage.length
  else state.garage = emptyGarage()
  for (const store of Object.values(state.stores)) {
    if (store.capacity.repair) {
      store.capacity.waiting ??= INITIAL_WAITING_SPACES
      store.capacity.parts ??= 1
    }
    store.experience = { delivery: store.deliveries, repair: store.repairs }
    store.queues = {}
  }
  state.badges = {}
  state.returnVisits = []
  state.seed = 1
  for (const job of state.jobs) {
    if (job.until !== null) job.duration = workDuration(job)
  }
  collectBadges(state)
  state.version = SAVE_VERSION
  state.revision += 1
  return state
}

export const dayOf = (tick) => Math.floor(tick / DAY_TICKS) + 1
export const timeOf = (tick, minute = 0) => {
  const minutes = (tick % DAY_TICKS) * MINUTES_PER_TICK + minute
  return String(9 + Math.floor(minutes / 60)).padStart(2, '0') + ':' + String(minutes % 60).padStart(2, '0')
}
export const moment = (tick) => '第 ' + dayOf(tick) + ' 日 ' + timeOf(tick)

function statistics() {
  return { leads: 0, tests: 0, orders: 0, deliveries: 0, repairs: 0, handoffs: 0, transfers: 0, onTime: 0, rebooked: 0, late: 0, revenue: 0, itemCosts: 0, costs: 0 }
}

export function createGame(now = Date.now()) {
  return {
    version: SAVE_VERSION,
    opened: false,
    paused: false,
    tick: 0,
    wall: now,
    carry: 0,
    cash: 310_000,
    stores: {},
    vehicles: initialStock(),
    garage: emptyGarage(),
    jobs: [],
    shipments: [],
    events: [],
    reports: [],
    badges: {},
    returnVisits: [],
    seed: (now >>> 0) || 1,
    totals: statistics(),
    today: statistics(),
    policies: { replenish: true, transfer: false },
    sequence: 0,
    revision: 0,
  }
}

export function openingCost(site, team) {
  return -openingCharges(site, team).reduce((sum, line) => sum + line.amount, 0)
}

function charge(label, amount) {
  return { label, amount: -amount }
}

function partsCharges(stock) {
  return Object.entries(stock).filter(([, quantity]) => quantity > 0)
    .map(([id, quantity]) => charge(PARTS[id].name + ' × ' + quantity, PARTS[id].cost * quantity))
}

function openingCharges(site, team) {
  return [
    charge('店址与开店设备', SITES[site].setup),
    charge('增配接待设备', TEAMS[team].setup),
    charge('轩逸家族进车款', VEHICLES.sylphy.cost),
    charge('N7 进车款', VEHICLES.n7.cost),
    ...partsCharges(INITIAL_PARTS),
  ].filter(({ amount }) => amount !== 0)
}

export function fixedCost(state) {
  return Object.values(state.stores).reduce((sum, shop) => sum + shop.fixed, 0)
}

function count(state, key, value = 1) {
  state.today[key] += value
  state.totals[key] += value
}

function log(state, shop, title, detail, type = 'operation', visual, payment, cashLines, link) {
  state.events.unshift({ id: ++state.sequence, tick: state.tick, shop, title, detail, type, visual, payment, cashLines, link })
  state.events.length = Math.min(160, state.events.length)
}

function showJob(job, kind, extra) {
  return { kind, job: job.id, vehicle: job.vehicle, slot: job.slot ?? 0, ...extra }
}

function newStore(id, name, fixed, capacity, parts) {
  return { id, name, fixed, capacity, parts, deliveries: 0, repairs: 0, handoffs: 0, experience: {}, queues: {} }
}

function startBusiness(state, site, team) {
  const place = SITES[site]
  const staff = TEAMS[team]
  const charges = openingCharges(site, team)
  state.opened = true
  state.cash += charges.reduce((sum, line) => sum + line.amount, 0)
  state.site = site
  state.stores.hub = newStore('hub', place.name + '全功能店', place.fixed + staff.fixed,
    { sales:1, delivery:staff.delivery, intake:1, repair:staff.repair, garage:INITIAL_GARAGE_SPACES,
      waiting:INITIAL_WAITING_SPACES, parts:1 }, { ...INITIAL_PARTS })
  state.vehicles = { ...initialStock(), sylphy: 1, n7: 1 }
  state.garage[1] = 'n7'
  state.garage[3] = 'sylphy'
  const first = addJob(state, 'hub', 'delivery', 1, {
    customer: '林女士', vehicle: 'sylphy', promise: 3, title: '第一次给客户交车',
  })
  log(state, 'hub', '第一家店开业了', '顾客可以来看车、提车、保养和修车。已有预约的事会由店员按时处理。', 'milestone',
    showJob(first, 'open'), undefined, charges)
  seedDay(state)
  dispatch(state)
}

function addJob(state, shop, stage, delay, data = {}) {
  const id = ++state.sequence
  const busy = new Set(state.jobs.filter(other => other.completed === null).map(other => other.customer))
  for (const visit of state.returnVisits) if (visit.due <= state.tick) busy.add(visit.customer)
  const customer = CUSTOMERS.map((_,i) => CUSTOMERS[(id+i) % CUSTOMERS.length]).find(name => !busy.has(name))
  const job = {
    id, origin: shop, shop, stage, ready: state.tick + delay, until: null, completed: null,
    customer: customer ?? CUSTOMERS[id % CUSTOMERS.length], reserved: false, eta: null,
    ...data,
  }
  state.jobs.push(job)
  return job
}

function addService(state, shop, delay, part, options = {}) {
  const promise = state.tick + delay + (part === 'repair' ? 6 : 5)
  const day = dayOf(state.tick)
  const vehicle = part === 'electric' ? NEW_ENERGY_MODELS[(day - 1) % NEW_ENERGY_MODELS.length] :
    day % 2 === 0 ? 'teana' : 'sylphy'
  return addJob(state, shop, 'intake', delay, {
    part, promise, vehicle, shippingFee: 0,
    title: part === 'repair' ? '预约修车' : '定期保养',
    ...options,
  })
}

function seedShop(state, id, day, initial = false) {
  const shop = state.stores[id]
  shop.invited = false
  const backlog = state.jobs.filter((job) => job.shop === id && job.completed === null).length
  if (!initial && backlog >= 12) return
  if (shop.capacity.sales) {
    const models = id === 'retail' ? NEW_ENERGY_MODELS : SALES_ROTATION
    addJob(state, id, 'lead', 1, {
      vehicle: models[(day - 1) % models.length],
      converts: id === 'retail' || day % 4 !== 3,
    })
    if (id === 'hub' && state.site === 'avenue' && day % 3 === 0) {
      // Recurring demand for the opening display model rewards planning a restock.
      addJob(state, id, 'lead', 6, { vehicle: day % 2 ? 'n7' : 'teana', converts: true })
    }
  }
  // Two afternoon peaks. Demand is fixed when the day starts, even across reloads.
  const pick = Math.imul((state.seed ^ day) >>> 0, 0x9e3779b1) >>> 0
  if (shop.capacity.sales && !initial) {
    const models = id === 'retail' ? NEW_ENERGY_MODELS : SALES_ROTATION
    const late = 8 + pick % 3
    addJob(state, id, 'lead', late, {
      vehicle: models[(day + 1) % models.length], converts: day % 2 === 0,
      need: pick % 2 ? 'family' : 'commute', walkIn: true,
    })
    if (id === 'hub' && state.site === 'avenue') {
      addJob(state, id, 'lead', late, { vehicle: models[(day + 2) % models.length], converts: false, walkIn: true })
    }
  }
  if (!shop.capacity.repair) return
  if (initial && id === 'service') {
    addService(state, id, 0, 'repair', { title: '第一辆待修的车', customer: '唐女士', needsTransfer: true })
    addService(state, id, 2, 'maintenance')
    return
  }
  if (id === 'hub' && state.stores.service && day % 2 === 0) {
    const job = addService(state, 'service', 2, 'maintenance', { title: '由首店转来的保养' })
    log(state, 'service', job.customer + '改去服务中心保养', '首店店员已告诉车主去哪里、几点到。', 'cross')
  } else {
    addService(state, id, 2, 'maintenance', day === 1 && id === 'hub' ?
      { title: '第二次保养', benefit: '本次免检查费，机油和机油滤芯免费', customer: '周先生' } : {})
  }
  addService(state, id, state.stores.service ? 4 : 5, 'electric')
  if (id === 'hub' && state.site === 'garden' && !state.stores.service) addService(state, id, 5, 'maintenance')
  if (day % 3 === 0) addService(state, id, 9, 'repair')
  if (!initial) {
    const start = 9 + (pick >>> 12) % 2
    addService(state,id,start,'maintenance',{ title: '午后保养', promise: state.tick + start + 4 })
    if (id === 'service' || state.site === 'garden' || day % 2 === 1) {
      addService(state,id,start+1,'electric',{ title: '临时到店检查', promise: state.tick + start + 4 })
    }
  }
}

function seedDay(state) {
  for (const id of Object.keys(state.stores)) seedShop(state, id, dayOf(state.tick))
  const shop = state.stores.service ? 'service' : 'hub'
  const i = state.returnVisits.findIndex(item => item.due <= state.tick &&
    !state.jobs.some(j=>j.completed===null && j.customer===item.customer))
  if (i >= 0 && state.jobs.filter(j => j.shop === shop && j.completed === null).length < 12) {
    const { customer, vehicle, bought } = state.returnVisits.splice(i,1)[0]
    const job = addService(state, shop, 6, NEW_ENERGY_MODELS.includes(vehicle) ? 'electric' : 'maintenance',
      { customer, vehicle, bought, returning: true, title: '老客户回店保养' })
    log(state,shop,customer + '约了回店保养','第 ' + dayOf(bought) + ' 日交付的' + VEHICLES[vehicle].name +
      '，这次约在中午。','service',undefined,undefined,undefined,'job:' + job.id)
  }
}

function finishJob(state, job) {
  job.completed = state.tick
  if (job.promise !== undefined) {
    const outcome = state.tick > job.promise ? 'late' : job.rebooked ? 'rebooked' : 'onTime'
    count(state, outcome)
    job.feedback = outcome === 'late' ? '比约好的时间晚了，希望下次提前说一声。' :
      outcome === 'rebooked' ? '虽然改了时间，还好你们提前通知了我。' :
      job.guided || job.part || job.customer === '林女士' ? customerNeed(job).reply : '准时提到了车，今天很顺利。'
    job.rating = outcome === 'late' ? 2 : outcome === 'rebooked' ? 3 : job.guided || job.returning || job.part ? 5 : 4
  }
}

function gainExperience(state, shop, role) {
  shop.experience[role] = (shop.experience[role] ?? 0) + 1
  if (shop.experience[role] === ROLES[role].target) {
    log(state,shop.id,ROLES[role].title + '已熟练',ROLES[role].perk + '。','milestone',undefined,undefined,undefined,'staff')
  }
}

export function jobBilling(job) {
  if (job.completed !== null && job.stage === 'test') return null
  const service = Boolean(job.part)
  const item = service ? PARTS[job.part] : VEHICLES[job.vehicle]
  const costs = { service, itemCost: item.cost, shippingFee: service ? job.shippingFee ?? null : 0 }
  if (job.completed !== null) return { ...costs, received: job.received ?? null }
  const base = baseReceipt(job)
  const spread = base ? (service ? 80 : 3_000) : 0
  return { ...costs, range: [base - spread, base + spread] }
}

function settleJob(state, job) {
  const { itemCost, range: [low, high] } = jobBilling(job)
  const increment = job.part ? 20 : 500
  // The job ID gives each customer a stable amount within the displayed range.
  const fraction = (Math.imul(job.id, 0x9e3779b1) >>> 0) / 0x100000000
  job.received = low + increment * Math.floor(fraction * ((high - low) / increment + 1))
  count(state, 'revenue', job.received)
  count(state, 'itemCosts', itemCost)
  state.cash += job.received
  finishJob(state, job)
  return jobBilling(job)
}

function completeTask(state, job) {
  const shop = state.stores[job.shop]
  const vehicle = VEHICLES[job.vehicle]
  job.until = null
  job.ready = state.tick
  if (!['lead','contract','handoff'].includes(job.stage)) gainExperience(state,shop,STAGES[job.stage].resource)

  switch (job.stage) {
    case 'lead':
      count(state, 'leads')
      job.stage = 'test'
      job.ready = Math.max(state.tick + 1, job.testAt ?? 0)
      log(state, job.shop, job.customer + '到店看车', vehicle.name + ' · 店员确认了可以试开车辆的时间。', 'sales',
        showJob(job, 'customerIn'))
      break
    case 'test':
      count(state, 'tests')
      if (!job.converts && (job.guided || (experienced(shop,'sales') && job.walkIn && job.need))) {
        job.converts = true
        job.won = true
      }
      log(state, job.shop, job.customer + '完成试驾', vehicle.name +
        (job.won ? ' · ' + (job.guided ? '你的专门讲解' : '熟练顾问的接待') + '打消了顾客的顾虑，准备订车。' :
          job.converts ? ' · 顾客回到展厅谈买车。' : ' · 店员会之后再联系顾客。'), 'sales', showJob(job, 'testReturn'))
      if (job.converts) {
        job.stage = 'contract'
      } else {
        finishJob(state, job)
      }
      break
    case 'contract':
      count(state, 'orders')
      job.stage = job.shop === 'retail' ? 'handoff' : 'delivery'
      log(state, job.shop, job.customer + '订了车', vehicle.name + ' · 店员确认了车型配置和付款方式。', 'sales',
        undefined, jobBilling(job), undefined, 'job:' + job.id)
      break
    case 'handoff':
      job.shop = 'hub'
      job.stage = 'delivery'
      shop.handoffs += 1
      count(state, 'handoffs')
      log(state, 'retail', '首店接收新能源订单', '首店会准备好' + job.customer + '的' + vehicle.name + '，顾客去首店提车。', 'cross',
        showJob(job, 'handoff', { from: 'retail', to: 'hub' }), jobBilling(job))
      break
    case 'delivery': {
      shop.deliveries += 1
      count(state, 'deliveries')
      const payment = settleJob(state, job)
      if (job.rating >= 4 && state.returnVisits.length < 6) {
        state.returnVisits.push({ customer: job.customer, vehicle: job.vehicle, bought: state.tick,
          due: (dayOf(state.tick) + 1) * DAY_TICKS })
      }
      log(state, job.shop, job.customer + '提走' + vehicle.name, '检查完成，已交付资料。顾客评价 ' + job.rating + '/5「' + job.feedback + '」', 'sales',
        showJob(job, 'deliveryDone'), payment)
      break
    }
    case 'intake':
      job.authorized = true
      job.stage = 'repair'
      job.atIntake = true
      job.intakeSlot = job.slot ?? 0
      break
    case 'repair': {
      const part = PARTS[job.part]
      shop.repairs += 1
      count(state, 'repairs')
      const payment = settleJob(state, job)
      log(state, job.shop, job.customer + '取车 · ' + jobTitle(job),
        (job.benefit ?? '已用到' + part.name) + '。顾客评价 ' + job.rating + '/5「' + job.feedback + '」', 'service',
        showJob(job, 'repairDone'), payment)
      break
    }
  }
}

function shipping(state, shipment) {
  state.shipments.push({ id: ++state.sequence, departed: state.tick, ...shipment })
}

function receive(state) {
  state.shipments = state.shipments.filter((shipment) => {
    if (shipment.eta > state.tick) return true
    if (shipment.vehicle) {
      const { vehicle } = shipment
      const garageSlot = state.garage.indexOf(null)
      if (garageSlot >= 0) state.garage[garageSlot] = vehicle
      state.vehicles[vehicle] += 1
      log(state, 'hub', VEHICLES[vehicle].name + '到店',
        garageSlot < 0 ? '新车已检查，停到车库里面。' : '新车已检查，停进待售车库的车位。', 'inventory',
        { kind: 'stockArrive', vehicle, garageSlot })
    } else if (shipment.jobId) {
      const job = state.jobs.find(({ id }) => id === shipment.jobId)
      gainExperience(state,state.stores[job.shop],'parts')
      job.reserved = true
      job.eta = null
      if (shipment.source) count(state, 'transfers')
      log(state, job.shop, PARTS[job.part].name + '已送到', '这件零件留给' + job.customer + '的车。', 'cross',
        showJob(job, 'partsArrive', { from: shipment.source, to: job.shop }))
    } else {
      gainExperience(state,state.stores[shipment.shop],'parts')
      state.stores[shipment.shop].parts[shipment.part] += shipment.amount
      log(state, shipment.shop, PARTS[shipment.part].name + '已送到', shipment.amount + ' 件已检查，可以使用。', 'inventory',
        { kind: 'partsArrive' },undefined,undefined,'parts')
    }
    return false
  })
}

function canSpend(state, amount, extraDaily = 0) {
  return budget(state, amount, extraDaily).shortfall === 0
}

export function budget(state, amount, extraDaily = 0) {
  const reserve = (fixedCost(state) + extraDaily) * CREDIT_BUFFER
  const balance = state.cash - amount
  return { reserve, balance, shortfall: Math.max(0, reserve - balance) }
}

export function vehicleOffer(state, vehicle) {
  const cost = VEHICLES[vehicle].cost
  const arrival = state.shipments.find(item => item.vehicle === vehicle)
  return { cost, arrival, eta: arrival?.eta ?? state.tick + 6, ...budget(state, cost) }
}

export function shopUpgrade(state, shop, resource) {
  if (!Object.hasOwn(UPGRADES,resource) || !Object.hasOwn(state.stores,shop)) return null
  const capacity = state.stores[shop].capacity[resource]
  if (!capacity) return null
  const option = UPGRADES[resource]
  const increase = Math.min(option.step,option.limit-capacity)
  return { ...option, capacity, increase, affordable: canSpend(state,option.price,option.daily) }
}

function upgradeShop(state, { shop, resource, capacity }) {
  const option = shopUpgrade(state,shop,resource)
  if (!option) return '这家门店没有这个扩建项目'
  if (capacity !== undefined && option.capacity !== capacity) return '这个区域的容量已更新，请查看最新情况'
  if (option.increase <= 0) return '这个区域的预留位置已全部启用'
  if (!option.affordable) return '留够三天固定开销后，余额还不够扩建'
  const store = state.stores[shop]
  state.cash -= option.price
  store.fixed += option.daily
  store.capacity[resource] += option.increase
  if (resource === 'garage') {
    const available = { ...state.vehicles }
    for (const id of state.garage) if (id) available[id] -= 1
    for (let i=0; i<option.increase; i+=1) {
      const id = MODELS.find(model => available[model]>0)
      if (id) available[id] -= 1
      state.garage.push(id ?? null)
    }
  }
  log(state,shop,option.area+'扩建完成',option.added+' 每天固定开销增加 ¥'+option.daily+'。','milestone',
    { kind:'upgrade', resource, slot:option.capacity },undefined,[charge(option.area+'扩建费',option.price)])
  dispatch(state)
  return ''
}

function coverCosts(state, amount) {
  state.cash -= amount
  count(state, 'costs', amount)
}

function supplyVehicle(state, vehicle) {
  const { cost, arrival, eta, shortfall } = vehicleOffer(state, vehicle)
  if (arrival) return '已经有一台这款车在送来'
  if (shortfall) return '留足三天开销后，还差 ¥' + shortfall + '，可等收款后再进车'
  state.cash -= cost
  shipping(state, { shop: 'hub', vehicle, eta })
  log(state, 'hub', '进了一台' + VEHICLES[vehicle].name,
    '预计 ' + moment(eta) + ' 送到待售车库。', 'inventory',
    undefined, undefined, [charge('进车款', cost)], 'garage:' + vehicle)
  return ''
}

function supplyPart(state, shop, part) {
  const amount = state.stores[shop].capacity.parts === 2 ? 5 : 3
  const cost = PARTS[part].cost * amount
  if (state.shipments.some((s) => s.shop === shop && s.part === part && !s.jobId)) return '这款零件已有一批在送来'
  if (!canSpend(state, cost)) return '留够开店的钱后，余额还不够买这批零件'
  state.cash -= cost
  const eta = state.tick + (experienced(state.stores[shop], 'parts') ? 4 : 5)
  shipping(state, { shop, part, amount, eta })
  log(state, shop, '补了 ' + amount + ' 件' + PARTS[part].name,
    '预计 ' + moment(eta) + ' 送到零件库。', 'inventory',
    undefined, undefined, [charge('零件采购款', cost)], 'parts')
  return ''
}

// Match a finite batch to waiting vehicles in dispatch order. A job-specific
// shipment is already reserved and cannot be counted towards a second car.
export function incomingPart(state, job) {
  if (!lacksPart(state, job)) return null
  const batch = state.shipments.find(s => !s.jobId && s.shop === job.shop && s.part === job.part)
  if (!batch) return null
  const ahead = state.jobs.filter(other => dispatchOrder(state,other,job) < 0 && other.shop === job.shop &&
    other.part === job.part && lacksPart(state, other)).length
  return ahead < batch.amount ? batch : null
}

export function partOptions(state, job) {
  const batch = incomingPart(state, job)
  const source = Object.values(state.stores).find((shop) => shop.id !== job.shop && shop.parts[job.part] > 0)
  const supplier = { id: 'supplier', label: '向仓库订零件', cost: PARTS[job.part].cost, ticks: 8, shippingFee: 0 }
  const choices = source ? [
    { id: 'normal', label: '从别店取零件', source: source.id, cost: 0, ticks: 5, shippingFee: 0 },
    { id: 'express', label: '加急送零件', source: source.id, cost: EXPRESS_FEE, ticks: EXPRESS_TICKS, shippingFee: EXPRESS_FEE },
    supplier,
  ] : [supplier]
  const store = state.stores[job.shop]
  const bays = jobsInSlots(state, job.shop, 'repair')
  const available = Math.min(...bays.map(other => other?.until ?? state.tick))
  const finish = at => Math.max(at, available) + workDuration(job,store)
  return choices.filter(option => !batch || finish(state.tick + option.ticks) < finish(batch.eta))
    .map(option => {
      const eta = state.tick + option.ticks
      return { ...option, eta, finish: finish(eta), shortfall: budget(state,option.cost).shortfall }
    })
}

function lacksPart(state, job) {
  return job.stage === 'repair' && job.completed === null && job.until === null &&
    !job.reserved && job.eta === null && state.stores[job.shop].parts[job.part] <= 0
}

export function needsPart(state, job) {
  return lacksPart(state, job) && !incomingPart(state,job)
}

export function waitingForParts(state) {
  return state.jobs.filter((job) => needsPart(state, job))
}

function requestPart(state, job, mode) {
  if (!job || !lacksPart(state, job)) return '这辆车的零件已经安排好了'
  const choice = partOptions(state, job).find(({ id }) => id === mode)
  if (!choice || choice.shortfall) return '在途零件或余额有变化，请重新查看到货时间和费用'
  if (choice.source) {
    state.stores[choice.source].parts[job.part] -= 1
    coverCosts(state, choice.cost)
  } else {
    state.cash -= choice.cost
  }
  job.shippingFee = choice.shippingFee
  job.eta = choice.eta
  updatePromise(job, choice.finish)
  shipping(state, { shop: job.shop, source: choice.source, jobId: job.id, part: job.part, eta: job.eta })
  const chargeName = choice.id === 'supplier' ? '零件采购款' : choice.shippingFee ? '加急运费' : '普通运费'
  log(state, job.shop, choice.label + ' · ' + PARTS[job.part].name,
    '预计 ' + moment(job.eta) + ' 到店。' +
    (job.rebooked ? '店员已和车主约好新的取车时间。' : '店员已把送货时间告诉车主。'), 'cross',
    showJob(job, 'partsSent', { from: choice.source, to: job.shop }), undefined, [charge(chargeName, choice.cost)])
  return ''
}

// Records created before station assignments occupy the first vacant positions.
export function jobsInSlots(state, shop, resource) {
  const count = state.stores[shop]?.capacity[resource] ?? 0
  const slots = Array(count).fill(null)
  const active = state.jobs.filter((job) => job.shop === shop && job.until !== null &&
    STAGES[job.stage].resource === resource)
  const unassigned = []
  for (const job of active) {
    if (slots[job.slot] === null) slots[job.slot] = job
    else unassigned.push(job)
  }
  for (const job of unassigned) {
    const vacancy = slots.indexOf(null)
    if (vacancy >= 0) slots[vacancy] = job
  }
  return slots
}

function appointmentAt(job) {
  // A sales lead can retain its trial booking when it becomes a delivery order.
  if (job.stage === 'delivery' && job.appointment !== job.ready) return undefined
  return job.appointment
}

export function scheduleChoices(state, job) {
  if (job.completed !== null || !['lead', 'test', 'delivery'].includes(job.stage)) return []
  if (job.stage !== 'lead' && job.until !== null) return []
  if (job.stage === 'delivery' && state.vehicles[job.vehicle] < 1) return []
  const sales = job.stage !== 'delivery'
  const resource = sales ? 'sales' : 'delivery'
  const length = sales ? STAGES.test.ticks : workDuration(job,state.stores[job.shop])
  const slots = jobsInSlots(state, job.shop, resource)
  if (!slots.length) return []
  const earliest = job.stage === 'lead' ? (job.until ?? Math.max(state.tick, job.ready) + 1) + 1 :
    job.earliest ?? job.ready
  const releases = slots.map((active) => active?.until ?? state.tick)
  const reserved = state.jobs.filter((other) => other !== job && other.shop === job.shop &&
    other.completed === null && appointmentAt(other) !== undefined &&
    (sales ? ['lead', 'test'].includes(other.stage) : other.stage === 'delivery') &&
    (other.until === null || other.stage === 'lead'))
  const first = Math.max(state.tick + 1, earliest, Math.min(...releases))
  const choices = []
  for (let at = first; at < first + DAY_TICKS && choices.length < 2; at += 1) {
    const free = Array.from({ length }, (_, i) => at+i).every((point) =>
      releases.filter((until) => until > point).length +
      reserved.filter((other) => {
        const booked = appointmentAt(other)
        return booked <= point && point < booked + length
      }).length < slots.length)
    if (free) {
      choices.push(at)
      at += 1
    }
  }
  return choices
}

export function plannedFinish(state, job, at) {
  return at + (job.stage === 'delivery' ? workDuration(job,state.stores[job.shop]) : STAGES.test.ticks)
}

function updatePromise(job, finish) {
  const original = job.originalPromise ?? job.promise
  if (original === undefined || (finish <= original && !job.rebooked)) return
  job.originalPromise = original
  job.promise = Math.max(original, finish)
  job.rebooked = finish > original
}

function scheduleJob(state, job, at) {
  if (!job || !scheduleChoices(state, job).includes(at)) return '可约时段已变化，请重新选择'
  const delivery = job.stage === 'delivery'
  job.earliest ??= job.ready
  job.appointment = at
  if (job.stage === 'lead') job.testAt = at
  else job.ready = at
  if (delivery) updatePromise(job,plannedFinish(state,job,at))
  else job.trialBooked = true
  log(state, job.shop, job.customer + (delivery ? '已约提车检查' : '已约试驾'),
    '店员已确认从 ' + moment(at) + ' 开始。' + (job.rebooked ? '改约至 ' + moment(job.promise) + ' 提车。' : ''),
    'sales', undefined, undefined, undefined, 'job:' + job.id)
  return ''
}

const SHOW_START = { test: ['出发试驾', 'testOut'], delivery: ['的新车开到提车区', 'deliveryStart'],
  intake: ['到店登记维修', 'intake'], repair: ['的车开上维修台', 'repairStart'] }

function parkWaiting(state, shop, animate = false) {
  const waiting = state.jobs.filter((job) =>
    job.shop === shop && job.stage === 'repair' && job.completed === null && job.until === null)
  const free = Array.from({ length: state.stores[shop].capacity.waiting ?? INITIAL_WAITING_SPACES }, (_, index) => index)
    .filter((slot) => !waiting.some((job) => job.waitingSlot === slot))
  for (const job of waiting) {
    if (job.waitingSlot !== undefined) continue
    const arrived = Boolean(job.atIntake)
    const slot = free.shift()
    if (slot === undefined && !arrived) continue
    if (slot !== undefined) job.waitingSlot = slot
    if (animate) log(state, shop, job.customer + '的车等候维修',
      slot === undefined ? '店前位置已满，先停到场外等候。' : '车辆已安排到等候车位。', 'service',
      showJob(job, 'repairWait', { waitingSlot: slot, fromIntake: arrived, intakeSlot: job.intakeSlot }))
    delete job.atIntake
    delete job.intakeSlot
  }
}

function workDuration(job, store) {
  if (job.stage === 'repair' && job.part === 'repair') return experienced(store,'repair') ? 2 : 3
  if (job.stage === 'delivery' && experienced(store,'delivery')) return 1
  return STAGES[job.stage].ticks
}

export function jobTiming(job) {
  return job.until === null ? null : { start: job.until - (job.duration ?? workDuration(job)), end: job.until }
}

export function jobAppointments(state) {
  const rows = []
  for (const job of state.jobs) {
    if (job.completed !== null) continue
    const { stage, ready } = job
    const timing = jobTiming(job)
    const add = (location, title, at, status, edit) => rows.push({ job, location, title, at, status, edit })
    if (stage === 'lead') {
      add('showroom', '到店看车', timing?.start ?? ready, timing ? '接待中' : ready > state.tick ? '已预约' : '等接待')
    }
    if (stage === 'lead' || stage === 'test') {
      const confirmed = appointmentAt(job)
      const trial = stage === 'test'
      const active = trial && timing
      add('trial', '试驾', confirmed ?? (trial ? timing?.start ?? ready : null),
        active ? '试驾中' : confirmed !== undefined ? '已预约' : trial ? '待试驾' : '待安排',
        active ? null : confirmed !== undefined ? '改约' : '选时间')
    }
    if (stage === 'intake') {
      add('intake', '到店登记', ready, timing ? '登记中' : ready > state.tick ? '已预约' : '等登记')
    }
    if (stage === 'delivery') {
      const confirmed = appointmentAt(job)
      const inStock = state.vehicles[job.vehicle] > 0
      add('delivery', '提车前检查', confirmed ?? timing?.start ?? (inStock && ready > state.tick ? ready : null),
        timing ? '检查中' : !inStock ? '等新车到店' : confirmed !== undefined ? '已预约' : '等检查',
        timing ? null : confirmed !== undefined ? '改约' : '选时间')
    }
    if (job.promise !== undefined) {
      add(job.part ? 'pickup' : 'delivery', job.part ? '取车' : '提车', job.promise,
        job.promise < state.tick ? '已过约定时间' : job.rebooked ? '已改约' : '已约定')
    }
  }
  return rows.sort((a, b) => (a.at ?? Infinity) - (b.at ?? Infinity) || a.job.id - b.job.id)
}

function recordStart(state, job, garageSlot) {
  const cue = SHOW_START[job.stage]
  if (!cue) return
  const extra = job.stage === 'repair' ? { waitingSlot: job.waitingSlot, fromIntake: Boolean(job.atIntake), intakeSlot: job.intakeSlot } :
    job.stage === 'delivery' ? { garageSlot } : undefined
  log(state, job.shop, job.customer + cue[0], VEHICLES[job.vehicle].name + ' · ' + jobTitle(job),
    job.part ? 'service' : 'sales', showJob(job, cue[1], extra),
    job.part || job.stage === 'delivery' ? jobBilling(job) : undefined)
  delete job.atIntake
  delete job.intakeSlot
  delete job.waitingSlot
}

// Staff can order an approved repair's supplies without waiting for an empty lift.
function arrangeSupplies(state, job) {
  if (job.completed !== null || job.until !== null || job.ready > state.tick) return
  if (job.stage === 'delivery' && !state.vehicles[job.vehicle] && state.policies.replenish) {
    supplyVehicle(state,job.vehicle)
  }
  if (job.authorized && needsPart(state,job)) {
    const options = partOptions(state, job)
    if (state.policies.transfer && options[0]?.source) requestPart(state, job, 'normal')
    else if (state.policies.replenish && !job.needsTransfer && job.part !== 'repair') supplyPart(state,job.shop,job.part)
  }
}

function dispatchOrder(state, a, b) {
  const priority = job => appointmentAt(job) ?? (job.stage === 'repair' && experienced(state.stores[job.shop],'intake')
    ? job.promise : Infinity)
  return priority(a) - priority(b) || a.id - b.id
}

function dispatch(state) {
  const occupancy = new Map()
  const arrivals = []
  const queue = state.jobs.filter((job) => job.until === null && job.completed === null && job.ready <= state.tick)
  // Confirmed appointments take the next available compatible staff slot.
  queue.sort((a,b) => dispatchOrder(state,a,b))
  for (const job of queue) {
    const stage = STAGES[job.stage]
    const shop = state.stores[job.shop]
    arrangeSupplies(state,job)
    const key = job.shop + '/' + stage.resource
    if (!occupancy.has(key)) occupancy.set(key, jobsInSlots(state, job.shop, stage.resource))
    const slots = occupancy.get(key)
    const slot = job.stage === 'repair' && slots[job.preferredBay] === null ? job.preferredBay : slots.indexOf(null)
    if (slots[slot] !== null) continue
    let garageSlot
    if (job.stage === 'delivery') {
      if (appointmentAt(job) === undefined && workDuration(job,shop) > 1) {
        const tomorrow = state.tick + 1
        const reserved = state.jobs.filter((other) => other.shop === shop.id && other.stage === 'delivery' &&
          appointmentAt(other) === tomorrow && other.until === null && other.completed === null).length
        if (slots.filter((active) => !active || active.until <= tomorrow).length <= reserved) continue
      }
      if (state.vehicles[job.vehicle] < 1) continue
      state.vehicles[job.vehicle] -= 1
      garageSlot = state.garage.indexOf(job.vehicle)
      if (garageSlot >= 0) state.garage[garageSlot] = null
      job.promise ??= state.tick + workDuration(job,shop) + 1
    }
    if (job.stage === 'repair') {
      if (!job.authorized || job.eta !== null) continue
      if (lacksPart(state,job)) continue
      if (!job.reserved) shop.parts[job.part] -= 1
      job.reserved = false
    }
    job.slot = slot
    const metric = shop.queues[stage.resource] ??= { handled: 0, waited: 0, minutes: 0 }
    metric.handled++
    if (state.tick > job.ready) {
      metric.waited++
      metric.minutes += (state.tick - job.ready) * MINUTES_PER_TICK
    }
    job.duration = workDuration(job, shop)
    job.until = state.tick + job.duration
    slots[slot] = job
    if (job.stage === 'intake') arrivals.push(job)
    else recordStart(state, job, garageSlot)
  }
  for (const [shop, store] of Object.entries(state.stores)) {
    if (store.capacity.repair) parkWaiting(state, shop, true)
  }
  for (const job of arrivals) recordStart(state, job)
}

function closeDay(state) {
  const dailyCharges = Object.values(state.stores).map((store) => charge(store.name + '固定开销', store.fixed))
  coverCosts(state, -dailyCharges.reduce((sum, line) => sum + line.amount, 0))
  log(state, 'hub', '第 ' + dayOf(state.tick - 1) + ' 日固定开销', '日终按门店扣款。', 'daily',
    undefined, undefined, dailyCharges)
  state.reports.unshift({ ...state.today, day: dayOf(state.tick - 1), cash: state.cash })
  state.reports.length = Math.min(21, state.reports.length)
  state.today = statistics()
  for (const shop of Object.values(state.stores)) shop.queues = {}
  state.jobs = state.jobs.filter((job) => job.completed === null || job.completed >= state.tick - DAY_TICKS)
  seedDay(state)
}

export function advance(state, ticks) {
  if (!state.opened) return
  for (let step = 0; step < ticks; step += 1) {
    state.tick += 1
    const sequence = state.sequence
    receive(state)
    for (const job of state.jobs) {
      if (job.until !== null && job.until <= state.tick) completeTask(state, job)
      if (job.completed === state.tick - 4 && (job.stage === 'delivery' || job.stage === 'repair')) {
        const delivery = job.stage === 'delivery'
        log(state, job.shop, '店员联系了' + job.customer,
          (delivery ? '提醒车主首次保养。' : '确认维修后用车情况。') + (job.feedback ? '「' + job.feedback + '」' : ''),
          'followup', undefined, undefined, undefined, 'job:' + job.id)
      }
    }
    if (state.tick % DAY_TICKS === 0) {
      // Settle supplies triggered by the final slot before issuing the report.
      for (const job of state.jobs) arrangeSupplies(state,job)
      for (const event of state.events) {
        if (event.id <= sequence) break
        event.atClose = true
      }
      closeDay(state)
    }
    dispatch(state)
    collectBadges(state)
  }
  state.revision += ticks
}

export function clockCredit(state, now = Date.now()) {
  if (!state.opened || state.paused) return state.carry
  return state.carry + Math.min(MAX_IDLE_MS, Math.max(0, now - state.wall))
}

export function syncClock(state, now = Date.now()) {
  const credit = clockCredit(state, now)
  state.wall = Math.max(now, state.wall)
  if (!state.opened || state.paused) return 0
  const ticks = Math.floor(credit / TICK_MS)
  state.carry = credit % TICK_MS
  if (ticks) advance(state, ticks)
  return ticks
}

export function expansion(state, branch) {
  const offer = BRANCHES[branch]
  const collaboration = state.totals.handoffs + state.totals.transfers
  const reasons = []
  if (!state.opened) reasons.push('先开第一家店')
  if (state.tick < DAY_TICKS * 3) reasons.push('经营满 3 个营业日')
  if (state.totals.deliveries < 1) reasons.push('等第一位顾客提车')
  if (state.totals.repairs < 1) reasons.push('等第一辆车保养或修好')
  if ((state.stores.retail || state.stores.service) && !collaboration) reasons.push('先完成一次门店间送零件或转订单')
  if (!canSpend(state, offer.setup, offer.fixed)) reasons.push('钱要够开店，再留出三天开销')
  return { allowed: reasons.length === 0, reasons }
}

function openBranch(state, key) {
  const offer = BRANCHES[key]
  const isRetail = key === 'retail'
  state.cash -= offer.setup
  state.stores[key] = newStore(key, offer.name, offer.fixed,
    isRetail ? { sales:1 } : { intake:1, repair:1, waiting:INITIAL_WAITING_SPACES, parts:1 },
    isRetail ? {} : { ...SERVICE_PARTS })
  seedShop(state, key, dayOf(state.tick), true)
  const first = state.jobs.find((job) => job.shop === key && job.stage === 'intake')
  const starterParts = isRetail ? [] : partsCharges(SERVICE_PARTS)
  const spaceCost = offer.setup + starterParts.reduce((sum, line) => sum + line.amount, 0)
  log(state, key, offer.type + '开业', offer.detail, 'milestone', first ? showJob(first, 'open') : { kind: 'open' },
    undefined, [charge('店址与开店设备', spaceCost), ...starterParts])
  dispatch(state)
}

export function jobStatus(state, job) {
  if (job.completed !== null) return '已完成'
  if (job.eta !== null || incomingPart(state,job)) return '零件运送中'
  if (job.until !== null) {
    if (job.stage === 'repair') return '正在修车或检查'
    if (job.stage === 'delivery') return '正在为提车做准备'
    if (job.stage === 'test') return '试驾中'
    if (job.stage === 'intake') return '正在登记维修'
    return '办理中'
  }
  if (job.stage === 'delivery' && state.vehicles[job.vehicle] === 0) return '等新车到店'
  if (needsPart(state, job)) return '缺零件'
  if (job.ready > state.tick) return '已预约'
  return STAGES[job.stage].waiting
}

export function jobTitle(job) {
  if (job.part) return job.title.replace('轩逸二保', '第二次保养').replace('首单机修 · 待备件', '第一辆待修的车')
    .replace('预约机修', '预约修车').replace('首店分流保养', '由首店转来的保养').replace('到期保养', '定期保养')
  return VEHICLES[job.vehicle].name + (job.stage === 'lead' || job.stage === 'test' ? '试驾' : '新车订单')
}

export function canGuide(job) {
  return job.completed === null && !job.guided && (job.stage === 'lead' || job.stage === 'test')
}

export function earlyArrival(state, job) {
  if (!job.walkIn || job.stage!=='lead' || job.completed!==null || job.until!==null ||
    job.ready!==state.tick+1 || !jobsInSlots(state,job.shop,'sales').includes(null)) return false
  return !state.jobs.some(other => other.shop===job.shop && STAGES[other.stage].resource==='sales' &&
    other.completed===null && other.until===null && other.ready<=state.tick)
}

export function invitation(state, shop) {
  const store = state.stores[shop]
  const slot = state.tick % DAY_TICKS
  if (!store?.capacity.sales || store.invited || slot > 10) return null
  const models = shop === 'retail' ? NEW_ENERGY_MODELS : SALES_ROTATION
  const vehicle = models[dayOf(state.tick) % models.length]
  const at = state.tick + Math.max(1,8-slot)
  const expected = state.jobs.filter(j => j.shop === shop && j.stage === 'lead' && j.ready === at).length
  return { vehicle, at, crowded: expected >= store.capacity.sales }
}

function nextCustomer(state, shop) {
  const offer = invitation(state,shop)
  if (!offer) return '今天的邀约已完成或时段已过'
  state.stores[shop].invited = true
  const job = addJob(state,shop,'lead',offer.at-state.tick,{ vehicle: offer.vehicle, invited:true, converts: true })
  log(state,shop,job.customer + '接受了邀约',moment(offer.at) + ' 到店看' + VEHICLES[offer.vehicle].name +
    '，已加入接待队列。','sales',undefined,undefined,undefined,'job:' + job.id)
  return ''
}

export function queueInfo(state, shopId, resource) {
  const store = state.stores[shopId]
  const stat = store.queues[resource]
  const jobs = state.jobs.filter(j => j.shop === shopId && j.completed === null && j.until === null &&
    STAGES[j.stage].resource === resource && j.ready <= state.tick)
  return {
    queued: jobs.length,
    blocked: jobs.filter(j => lacksPart(state,j) || j.eta !== null ||
      (j.stage === 'delivery' && !state.vehicles[j.vehicle])).length,
    waited: stat?.waited ?? 0,
    average: stat ? Math.round(stat.minutes / stat.handled) : 0,
  }
}

// Forecast just the currently known queue. Never advance the saved clock, place
// real orders or assume future unscheduled customers when previewing a purchase.
export function expansionPreview(state, shop, resource) {
  const option = shopUpgrade(state,shop,resource)
  if (!option?.increase || !['sales','intake','delivery','repair'].includes(resource)) return null
  const horizon = DAY_TICKS - state.tick % DAY_TICKS
  function project(extra) {
    const copy = structuredClone(state)
    copy.stores[shop].capacity[resource] += extra
    dispatch(copy)
    let minutes = 0
    for (let i=0; i<horizon; i++) {
      minutes += queueInfo(copy,shop,resource).queued * MINUTES_PER_TICK
      if (i+1 < horizon) advance(copy,1)
    }
    return minutes
  }
  return { current: project(0), expanded: project(option.increase) }
}

export function act(state, action) {
  let error = ''
  if (action.type === 'open' && !state.opened && Object.hasOwn(SITES, action.site) && Object.hasOwn(TEAMS, action.team)) {
    startBusiness(state, action.site, action.team)
  } else if (!state.opened) {
    error = '请先开第一家店'
  } else if (action.type === 'pause') {
    state.paused = !state.paused
  } else if (action.type === 'schedule') {
    const job = state.jobs.find(j => j.id===action.job)
    if (job && action.finish !== undefined && plannedFinish(state,job,action.at)!==Number(action.finish)) return '办理时长已变化，请重新选时间'
    error = scheduleJob(state,job,action.at)
  } else if (action.type === 'early') {
    const job = state.jobs.find(j=>j.id===action.job)
    if (!job || !earlyArrival(state,job)) return '接待位或到店时间有变化，店员会按当前预约办理'
    job.ready = state.tick
    log(state,job.shop,job.customer + '提前到店','已用空闲接待位提前半小时接待。','sales',
      undefined,undefined,undefined,'job:' + job.id)
    dispatch(state)
  } else if (action.type === 'guide') {
    const job = state.jobs.find(j => j.id === action.job)
    if (!job || !canGuide(job)) return '顾客已完成接待，请看看其他顾客'
    job.guided = true
    log(state,job.shop,'为' + job.customer + customerNeed(job).action,'顾问会按这位顾客的需求讲解，试驾后再确认购买意向。',
      'sales',undefined,undefined,undefined,'job:' + job.id)
  } else if (action.type === 'invite') {
    if (Number.isFinite(action.at) && invitation(state,action.shop)?.at!==action.at) return '邀约时段已更新，请重新确认'
    error = nextCustomer(state,action.shop)
  } else if (action.type === 'bay') {
    const job = state.jobs.find(({ id }) => id === action.job)
    if (job?.completed === null && ['intake', 'repair'].includes(job.stage) &&
      (job.stage === 'intake' || job.until === null) && Number.isInteger(action.bay) &&
      action.bay >= 0 && action.bay < state.stores[job.shop].capacity.repair) {
      job.preferredBay = action.bay
      log(state, job.shop, job.customer + '已选维修台', '车辆到店、零件齐后优先用 ' + (action.bay + 1) +
        ' 号台。忙时会用其他空台。', 'service',undefined,undefined,undefined,'job:' + job.id)
      dispatch(state)
    } else {
      error = '车辆或维修台状态有变，请重新看看'
    }
  } else if (action.type === 'branch' && Object.hasOwn(BRANCHES, action.shop) && !state.stores[action.shop]) {
    const eligibility = expansion(state, action.shop)
    if (eligibility.allowed) openBranch(state, action.shop)
    else error = eligibility.reasons.join('、')
  } else if (action.type === 'policy' && Object.hasOwn(state.policies, action.policy)) {
    if (!Object.hasOwn(state.policies, action.policy)) return '这项安排已不可用'
    if (action.policy === 'transfer' && state.totals.transfers < 1) {
      error = '自己安排过一次从别店送零件后，就能交给店员做'
    } else {
      state.policies[action.policy] = !state.policies[action.policy]
      dispatch(state)
    }
  } else if (action.type === 'part') {
    const job = state.jobs.find(({ id }) => id === action.job)
    if (job && action.eta !== undefined && partOptions(state,job).find(o=>o.id===action.method)?.eta!==Number(action.eta)) {
      return '预计到货时间已变化，请重新选择送件方式'
    }
    error = requestPart(state, job, action.method)
  } else if (action.type === 'stock' && Object.hasOwn(VEHICLES, action.vehicle)) {
    if (action.cash !== undefined && (Number(action.cash)!==state.cash || Number(action.tick)!==state.tick)) {
      return '余额或到货时间已更新，请核对后再确认'
    }
    error = supplyVehicle(state, action.vehicle)
  } else if (action.type === 'upgrade') {
    error = upgradeShop(state,action)
  } else {
    error = '这项安排已处理或暂时不可用'
  }
  if (!error) {
    collectBadges(state)
    state.revision += 1
  }
  return error
}
