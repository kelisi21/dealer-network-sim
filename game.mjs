export const DAY_TICKS = 16
export const MINUTES_PER_TICK = 30
export const TICK_MS = 60 * 60 * 1000 / DAY_TICKS
export const MAX_IDLE_MS = 8 * 60 * 60 * 1000

export const VEHICLES = {
  fuel: { name: '轩逸家族', cost: 68_000, price: 86_000 },
  electric: { name: 'N7', cost: 89_000, price: 111_000 },
}

export const PARTS = {
  maintenance: { name: '常规保养套件', cost: 180, price: 480 },
  electric: { name: '新能源检查耗材', cost: 120, price: 340 },
  repair: { name: '机修备件', cost: 420, price: 1_050 },
}

export const SITES = {
  avenue: { name: '城东汽车商圈', setup: 59_000, fixed: 1_400, detail: '试驾需求较多，租金较高' },
  garden: { name: '滨江汽车商圈', setup: 49_000, fixed: 1_160, detail: '保养预约较多，租金较低' },
}

export const TEAMS = {
  balanced: { name: '基础班组', delivery: 1, repair: 1, setup: 0, fixed: 0 },
  service: { name: '售后增班', delivery: 1, repair: 2, setup: 15_000, fixed: 350 },
  delivery: { name: '交付增班', delivery: 2, repair: 1, setup: 15_000, fixed: 350 },
}

export const BRANCHES = {
  retail: {
    name: '星洲广场零售中心',
    type: '零售中心',
    setup: 75_000,
    fixed: 760,
    detail: '接待、试驾和接单，订单交给首店备车及交付。',
  },
  service: {
    name: '滨河社区服务中心',
    type: '服务中心',
    setup: 92_000,
    fixed: 960,
    detail: '新增一个维修工位，可承接保养预约并与首店调件。',
  },
}

const INITIAL_PARTS = { maintenance: 6, electric: 4, repair: 3 }
const CREDIT_BUFFER = 3
const STAGES = {
  lead: { resource: 'sales', ticks: 1, waiting: '待联系' },
  test: { resource: 'sales', ticks: 1, waiting: '待试驾' },
  contract: { resource: 'sales', ticks: 1, waiting: '待确认订单' },
  handoff: { resource: 'sales', ticks: 1, waiting: '待首店接收' },
  delivery: { resource: 'delivery', ticks: 2, waiting: '待交付检查' },
  intake: { resource: 'intake', ticks: 1, waiting: '待接车' },
  repair: { resource: 'repair', ticks: 2, waiting: '待派工' },
}
const CUSTOMERS = ['林女士', '周先生', '陈女士', '许先生', '李女士', '邓先生', '贺女士', '何先生']

export const dayOf = (tick) => Math.floor(tick / DAY_TICKS) + 1
export const timeOf = (tick, minute = 0) => {
  const minutes = (tick % DAY_TICKS) * MINUTES_PER_TICK + minute
  return String(9 + Math.floor(minutes / 60)).padStart(2, '0') + ':' + String(minutes % 60).padStart(2, '0')
}
export const moment = (tick) => '第 ' + dayOf(tick) + ' 日 ' + timeOf(tick)

function statistics() {
  return { leads: 0, tests: 0, orders: 0, deliveries: 0, repairs: 0, handoffs: 0, transfers: 0, onTime: 0, rebooked: 0, late: 0, revenue: 0, contribution: 0, costs: 0 }
}

export function createGame(now = Date.now()) {
  return {
    version: 1,
    opened: false,
    paused: false,
    tick: 0,
    wall: now,
    carry: 0,
    cash: 310_000,
    stores: {},
    vehicles: { fuel: 0, electric: 0 },
    jobs: [],
    shipments: [],
    events: [],
    reports: [],
    totals: statistics(),
    today: statistics(),
    policies: { replenish: true, transfer: false },
    sequence: 0,
    revision: 0,
  }
}

export function openingCost(site, team) {
  const parts = Object.entries(INITIAL_PARTS).reduce((sum, [key, count]) => sum + PARTS[key].cost * count, 0)
  return SITES[site].setup + TEAMS[team].setup + VEHICLES.fuel.cost + VEHICLES.electric.cost + parts
}

export function fixedCost(state) {
  return Object.values(state.stores).reduce((sum, shop) => sum + shop.fixed, 0)
}

function count(state, key, value = 1) {
  state.today[key] += value
  state.totals[key] += value
}

function log(state, shop, title, detail, type = 'operation', visual) {
  state.events.unshift({ id: ++state.sequence, tick: state.tick, shop, title, detail, type, visual })
  state.events.length = Math.min(64, state.events.length)
}

function showJob(job, kind, extra) {
  return { kind, job: job.id, vehicle: job.vehicle, slot: job.slot ?? 0, ...extra }
}

function newStore(id, name, fixed, capacity, parts) {
  return { id, name, fixed, capacity, parts, deliveries: 0, repairs: 0, handoffs: 0 }
}

function startBusiness(state, site, team) {
  const place = SITES[site]
  const staff = TEAMS[team]
  state.opened = true
  state.cash -= openingCost(site, team)
  state.site = site
  state.stores.hub = newStore('hub', place.name + '全功能店', place.fixed + staff.fixed,
    { sales: 1, delivery: staff.delivery, intake: 1, repair: staff.repair }, { ...INITIAL_PARTS })
  state.vehicles = { fuel: 1, electric: 1 }
  const first = addJob(state, 'hub', 'delivery', 1, {
    customer: '林女士', vehicle: 'fuel', promise: 3, title: '首台新车交付',
  })
  log(state, 'hub', '首店挂牌营业', '展厅、交付区和维修车间已开放，基础业务由员工按排程处理。', 'milestone',
    showJob(first, 'open'))
  seedDay(state)
  dispatch(state)
}

function addJob(state, shop, stage, delay, data = {}) {
  const id = ++state.sequence
  const job = {
    id, origin: shop, shop, stage, ready: state.tick + delay, until: null, completed: null,
    customer: CUSTOMERS[id % CUSTOMERS.length], reserved: false, eta: null,
    ...data,
  }
  state.jobs.push(job)
  return job
}

function addService(state, shop, delay, part, options = {}) {
  const promise = state.tick + delay + (part === 'repair' ? 6 : 5)
  return addJob(state, shop, 'intake', delay, {
    part, promise, vehicle: part === 'electric' ? 'electric' : 'fuel',
    title: part === 'repair' ? '预约机修' : '到期保养',
    ...options,
  })
}

function seedShop(state, id, day, initial = false) {
  const shop = state.stores[id]
  const backlog = state.jobs.filter((job) => job.shop === id && job.completed === null).length
  if (!initial && backlog >= 12) return
  if (shop.capacity.sales) {
    addJob(state, id, 'lead', 1, {
      vehicle: id === 'retail' || day % 2 === 0 ? 'electric' : 'fuel',
      converts: id === 'retail' || day % 4 !== 3,
    })
    if (id === 'hub' && state.site === 'avenue' && day % 3 === 0) {
      addJob(state, id, 'lead', 6, { vehicle: 'fuel', converts: true })
    }
  }
  if (!shop.capacity.repair) return
  if (initial && id === 'service') {
    addService(state, id, 0, 'repair', { title: '首单机修 · 待备件', customer: '唐女士', needsTransfer: true })
    addService(state, id, 2, 'maintenance')
    return
  }
  if (id === 'hub' && state.stores.service && day % 2 === 0) {
    const job = addService(state, 'service', 2, 'maintenance', { title: '首店分流保养' })
    log(state, 'service', job.customer + '确认跨店保养', '服务中心已预留预约。首店顾问已告知到店地点和时段。', 'cross')
  } else {
    addService(state, id, 2, 'maintenance', day === 1 && id === 'hub' ?
      { title: '轩逸二保', benefit: '本单免检查工时及机油、机滤材料费', customer: '周先生' } : {})
  }
  addService(state, id, state.stores.service ? 4 : 5, 'electric')
  if (id === 'hub' && state.site === 'garden' && !state.stores.service) addService(state, id, 5, 'maintenance')
  if (day % 3 === 0) addService(state, id, 9, 'repair')
}

function seedDay(state) {
  for (const id of Object.keys(state.stores)) seedShop(state, id, dayOf(state.tick))
}

function finishJob(state, job) {
  job.completed = state.tick
  if (job.promise !== undefined) {
    const outcome = state.tick > job.promise ? 'late' : job.rebooked ? 'rebooked' : 'onTime'
    count(state, outcome)
  }
}

function completeTask(state, job) {
  const shop = state.stores[job.shop]
  const vehicle = VEHICLES[job.vehicle]
  job.until = null
  job.ready = state.tick

  switch (job.stage) {
    case 'lead':
      count(state, 'leads')
      job.stage = 'test'
      job.ready = Math.max(state.tick + 1, job.testAt ?? 0)
      log(state, job.shop, job.customer + '到店看车', vehicle.name + '｜销售顾问接待并核对试驾时段。', 'sales',
        showJob(job, 'customerIn'))
      break
    case 'test':
      count(state, 'tests')
      log(state, job.shop, job.customer + '完成试驾', vehicle.name +
        (job.converts ? '｜客户已返回展厅洽谈。' : '｜客户预约后续跟进。'), 'sales', showJob(job, 'testReturn'))
      if (job.converts) {
        job.stage = 'contract'
      } else {
        finishJob(state, job)
      }
      break
    case 'contract':
      count(state, 'orders')
      job.stage = job.shop === 'retail' ? 'handoff' : 'delivery'
      log(state, job.shop, job.customer + '确认订单', vehicle.name + '｜顾问已核对配置、付款条件和待交付事项。', 'sales')
      break
    case 'handoff':
      job.shop = 'hub'
      job.stage = 'delivery'
      shop.handoffs += 1
      count(state, 'handoffs')
      log(state, 'retail', '首店接收新能源订单', job.customer + '的' + vehicle.name + '已进入首店交付排程。', 'cross',
        showJob(job, 'handoff', { from: 'retail', to: 'hub' }))
      break
    case 'delivery':
      shop.deliveries += 1
      count(state, 'deliveries')
      count(state, 'revenue', vehicle.price)
      count(state, 'contribution', vehicle.price - vehicle.cost)
      state.cash += vehicle.price
      finishJob(state, job)
      log(state, job.shop, job.customer + '提走' + vehicle.name, '款项到账，备车检查、车辆资料和交车讲解已完成。', 'sales',
        showJob(job, 'deliveryDone'))
      break
    case 'intake':
      job.authorized = true
      job.stage = 'repair'
      break
    case 'repair': {
      const part = PARTS[job.part]
      const amount = job.benefit ? 0 : part.price
      shop.repairs += 1
      count(state, 'repairs')
      count(state, 'revenue', amount)
      count(state, 'contribution', amount - part.cost)
      state.cash += amount
      finishJob(state, job)
      log(state, job.shop, job.customer + '取车 · ' + job.title.replace(' · 待备件', ''),
        (job.benefit ?? part.name + '已经安装') + '，完工检查及结算已确认。', 'service',
        showJob(job, 'repairDone'))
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
      state.vehicles[shipment.vehicle] += 1
      log(state, 'hub', VEHICLES[shipment.vehicle].name + '到店', '整车已验收入库，可用于备车和交付。', 'inventory',
        { kind: 'stockArrive', vehicle: shipment.vehicle })
    } else if (shipment.jobId) {
      const job = state.jobs.find(({ id }) => id === shipment.jobId)
      job.reserved = true
      job.eta = null
      if (shipment.source) count(state, 'transfers')
      log(state, job.shop, PARTS[job.part].name + '验收入库', '该件已分配给' + job.customer + '的工单。', 'cross',
        showJob(job, 'partsArrive', { from: shipment.source, to: job.shop }))
    } else {
      state.stores[shipment.shop].parts[shipment.part] += shipment.amount
      log(state, shipment.shop, PARTS[shipment.part].name + '补货到店', shipment.amount + ' 件已验收入库。', 'inventory',
        { kind: 'partsArrive' })
    }
    return false
  })
}

function canSpend(state, amount, extraDaily = 0) {
  return state.cash - amount >= (fixedCost(state) + extraDaily) * CREDIT_BUFFER
}

function coverCosts(state, amount) {
  state.cash -= amount
  count(state, 'costs', amount)
}

function supplyVehicle(state, vehicle) {
  const cost = VEHICLES[vehicle].cost
  if (state.shipments.some((shipment) => shipment.vehicle === vehicle)) return '这款车已有一台在途'
  if (!canSpend(state, cost)) return '保留营业资金后，当前余额不足以进车'
  state.cash -= cost
  shipping(state, { shop: 'hub', vehicle, eta: state.tick + 6 })
  log(state, 'hub', '订购一台' + VEHICLES[vehicle].name, '预计' + moment(state.tick + 6) + '验收入库。', 'inventory')
  return ''
}

function supplyPart(state, shop, part, amount = 3) {
  const cost = PARTS[part].cost * amount
  if (state.shipments.some((s) => s.shop === shop && s.part === part && !s.jobId)) return '该配件已有一批在途'
  if (!canSpend(state, cost)) return '保留营业资金后，当前余额不足以补货'
  state.cash -= cost
  shipping(state, { shop, part, amount, eta: state.tick + 5 })
  return ''
}

export function partOptions(state, job) {
  const source = Object.values(state.stores).find((shop) => shop.id !== job.shop && shop.parts[job.part] > 0)
  if (source) return [
    { id: 'normal', label: '普通调拨', source: source.id, cost: 0, ticks: 5 },
    { id: 'express', label: '加急调拨', source: source.id, cost: 80, ticks: 2 },
    { id: 'supplier', label: '仓库订货', cost: PARTS[job.part].cost, ticks: 8 },
  ]
  return [{ id: 'supplier', label: '仓库订货', cost: PARTS[job.part].cost, ticks: 8 }]
}

export function waitingForParts(state) {
  return state.jobs.filter((job) => job.stage === 'repair' && job.completed === null && job.until === null
    && !job.reserved && job.eta === null && state.stores[job.shop].parts[job.part] <= 0)
}

function requestPart(state, job, mode) {
  const choice = partOptions(state, job).find(({ id }) => id === mode)
  if (!choice || !canSpend(state, choice.cost)) return '当前配件或预算有变，请查看新的选项'
  if (choice.source) {
    state.stores[choice.source].parts[job.part] -= 1
    coverCosts(state, choice.cost)
  } else {
    state.cash -= choice.cost
  }
  job.eta = state.tick + choice.ticks
  const estimatedFinish = job.eta + (job.part === 'repair' ? 3 : 2)
  if (estimatedFinish > job.promise) {
    job.originalPromise ??= job.promise
    job.promise = estimatedFinish
    job.rebooked = true
  }
  shipping(state, { shop: job.shop, source: choice.source, jobId: job.id, part: job.part, eta: job.eta })
  log(state, job.shop, choice.label + ' · ' + PARTS[job.part].name,
    '预计' + moment(job.eta) + '到店。' + (job.rebooked ? '顾问已与客户确认新的取车时段。' : '顾问已告知备件进度。'), 'cross',
    showJob(job, 'partsSent', { from: choice.source, to: job.shop }))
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

export function scheduleChoices(state, job) {
  if (job.completed !== null || !['lead', 'test', 'delivery'].includes(job.stage)) return []
  if (job.stage !== 'lead' && job.until !== null) return []
  if (job.stage === 'delivery' && state.vehicles[job.vehicle] < 1) return []
  const sales = job.stage !== 'delivery'
  const resource = sales ? 'sales' : 'delivery'
  const length = sales ? STAGES.test.ticks : STAGES.delivery.ticks
  const slots = jobsInSlots(state, job.shop, resource)
  if (!slots.length) return []
  const earliest = job.stage === 'lead' ? (job.until ?? Math.max(state.tick, job.ready) + 1) + 1 :
    job.earliest ?? job.ready
  const releases = slots.map((active) => active?.until ?? state.tick)
  const reserved = state.jobs.filter((other) => other !== job && other.shop === job.shop &&
    other.completed === null && other.appointment !== undefined &&
    (sales ? ['lead', 'test'].includes(other.stage) : other.stage === 'delivery') &&
    (other.until === null || other.stage === 'lead'))
  const first = Math.max(state.tick + 1, earliest, Math.min(...releases))
  const choices = []
  for (let at = first; at < first + DAY_TICKS && choices.length < 2; at += 1) {
    const free = Array.from({ length }, (_, i) => at+i).every((point) =>
      releases.filter((until) => until > point).length +
      reserved.filter(({ appointment }) => appointment <= point && point < appointment + length).length < slots.length)
    if (free) {
      choices.push(at)
      at += 1
    }
  }
  return choices
}

function scheduleJob(state, job, at) {
  if (!job || !scheduleChoices(state, job).includes(at)) return '可约时段已变化，请重新选择'
  const delivery = job.stage === 'delivery'
  job.earliest ??= job.ready
  job.appointment = at
  if (job.stage === 'lead') job.testAt = at
  else job.ready = at
  if (delivery && job.promise !== undefined && at + STAGES.delivery.ticks > job.promise) {
    job.originalPromise ??= job.promise
    job.promise = at + STAGES.delivery.ticks
    job.rebooked = true
  }
  log(state, job.shop, job.customer + (delivery ? '已约交付' : '已约试驾'),
    '顾问已确认从' + moment(at) + '开始安排。', 'sales')
  return ''
}

const SHOW_START = { test: ['试驾驶出', 'testOut'], delivery: ['进入交付区', 'deliveryStart'],
  intake: ['驶入接车区', 'intake'], repair: ['进入维修工位', 'repairStart'] }

function workDuration(job) {
  return job.stage === 'repair' && job.part === 'repair' ? 3 : STAGES[job.stage].ticks
}

export function jobTiming(job) {
  return job.until === null ? null : { start: job.until - workDuration(job), end: job.until }
}

function dispatch(state) {
  const occupancy = new Map()
  const queue = state.jobs.filter((job) => job.until === null && job.completed === null && job.ready <= state.tick)
  // Confirmed appointments take the next available compatible staff slot.
  queue.sort((a, b) => (a.appointment ?? Infinity) - (b.appointment ?? Infinity) || a.id - b.id)
  for (const job of queue) {
    const stage = STAGES[job.stage]
    const shop = state.stores[job.shop]
    const key = job.shop + '/' + stage.resource
    if (!occupancy.has(key)) occupancy.set(key, jobsInSlots(state, job.shop, stage.resource))
    const slots = occupancy.get(key)
    const slot = job.stage === 'repair' && job.preferredBay !== undefined ? job.preferredBay : slots.indexOf(null)
    if (slots[slot] !== null) continue
    if (job.stage === 'delivery') {
      if (job.appointment === undefined) {
        const tomorrow = state.tick + 1
        const reserved = state.jobs.filter((other) => other.shop === shop.id && other.stage === 'delivery' &&
          other.appointment === tomorrow && other.until === null && other.completed === null).length
        if (slots.filter((active) => !active || active.until <= tomorrow).length <= reserved) continue
      }
      if (state.vehicles[job.vehicle] < 1) {
        if (state.policies.replenish) supplyVehicle(state, job.vehicle)
        continue
      }
      state.vehicles[job.vehicle] -= 1
      job.promise ??= state.tick + stage.ticks + 1
    }
    if (job.stage === 'repair') {
      if (!job.authorized || job.eta !== null) continue
      if (!job.reserved && shop.parts[job.part] < 1) {
        const options = partOptions(state, job)
        if (state.policies.transfer && options[0].source) requestPart(state, job, 'normal')
        else if (state.policies.replenish && !job.needsTransfer && job.part !== 'repair') supplyPart(state, job.shop, job.part)
        continue
      }
      if (!job.reserved) shop.parts[job.part] -= 1
      job.reserved = false
    }
    job.slot = slot
    job.until = state.tick + workDuration(job)
    slots[slot] = job
    const cue = SHOW_START[job.stage]
    if (cue) log(state, job.shop, job.customer + cue[0], VEHICLES[job.vehicle].name + ' · ' + jobTitle(job),
      job.part ? 'service' : 'sales', showJob(job, cue[1]))
  }
}

function closeDay(state) {
  coverCosts(state, fixedCost(state))
  state.reports.unshift({ ...state.today, day: dayOf(state.tick - 1), cash: state.cash })
  state.reports.length = Math.min(21, state.reports.length)
  state.today = statistics()
  state.jobs = state.jobs.filter((job) => job.completed === null || job.completed >= state.tick - DAY_TICKS)
  seedDay(state)
}

export function advance(state, ticks) {
  if (!state.opened) return
  for (let step = 0; step < ticks; step += 1) {
    state.tick += 1
    receive(state)
    for (const job of state.jobs) {
      if (job.until !== null && job.until <= state.tick) completeTask(state, job)
      if (job.completed === state.tick - 4 && (job.stage === 'delivery' || job.stage === 'repair')) {
        const delivery = job.stage === 'delivery'
        log(state, job.shop, job.customer + (delivery ? '完成交车回访' : '完成维修回访'),
          delivery ? '顾问已确认用车情况并告知首保查询入口。' : '服务顾问已确认用车情况并登记反馈。', 'followup')
      }
    }
    if (state.tick % DAY_TICKS === 0) closeDay(state)
    dispatch(state)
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
  if (!state.opened) reasons.push('首店挂牌营业')
  if (state.tick < DAY_TICKS * 3) reasons.push('结算满 3 个营业日')
  if (state.totals.deliveries < 1) reasons.push('完成首台交付')
  if (state.totals.repairs < 1) reasons.push('完成首张维修单')
  if ((state.stores.retail || state.stores.service) && !collaboration) reasons.push('完成一次跨店接收或备件调拨')
  if (!canSpend(state, offer.setup, offer.fixed)) reasons.push('备足建设资金与三日运营金')
  return { allowed: reasons.length === 0, reasons }
}

function openBranch(state, key) {
  const offer = BRANCHES[key]
  const isRetail = key === 'retail'
  state.cash -= offer.setup
  state.stores[key] = newStore(key, offer.name, offer.fixed,
    isRetail ? { sales: 1 } : { intake: 1, repair: 1 },
    isRetail ? {} : { maintenance: 4, electric: 2, repair: 0 })
  seedShop(state, key, dayOf(state.tick), true)
  const first = state.jobs.find((job) => job.shop === key && job.stage === 'intake')
  log(state, key, offer.type + '开业', offer.detail, 'milestone', first ? showJob(first, 'open') : { kind: 'open' })
  dispatch(state)
}

export function jobStatus(state, job) {
  if (job.completed !== null) return '已办结'
  if (job.eta !== null) return '配件在途'
  if (job.until !== null) {
    if (job.stage === 'repair') return '维修及复检中'
    if (job.stage === 'delivery') return '备车交付中'
    if (job.stage === 'test') return '试驾中'
    if (job.stage === 'intake') return '接车中'
    return '办理中'
  }
  if (job.stage === 'delivery' && state.vehicles[job.vehicle] === 0) return '待车源入库'
  if (job.stage === 'repair' && !job.reserved && state.stores[job.shop].parts[job.part] <= 0) return '待配件'
  if (job.ready > state.tick) return '已预约'
  return STAGES[job.stage].waiting
}

export function jobTitle(job) {
  if (job.part) return job.title
  return VEHICLES[job.vehicle].name + (job.stage === 'lead' || job.stage === 'test' ? '试驾' : '新车订单')
}

export function act(state, action) {
  let error = ''
  if (action.type === 'open' && !state.opened && Object.hasOwn(SITES, action.site) && Object.hasOwn(TEAMS, action.team)) {
    startBusiness(state, action.site, action.team)
  } else if (!state.opened) {
    error = '请先完成首店筹开'
  } else if (action.type === 'pause') {
    state.paused = !state.paused
  } else if (action.type === 'schedule') {
    error = scheduleJob(state, state.jobs.find(({ id }) => id === action.job), action.at)
  } else if (action.type === 'bay') {
    const job = state.jobs.find(({ id }) => id === action.job)
    if (job?.completed === null && ['intake', 'repair'].includes(job.stage) &&
      (job.stage === 'intake' || job.until === null) && Number.isInteger(action.bay) &&
      action.bay >= 0 && action.bay < state.stores[job.shop].capacity.repair) {
      job.preferredBay = action.bay
      log(state, job.shop, job.customer + '已分配工位', '授权、工位和备件齐全后进入 ' + (action.bay + 1) + ' 号工位。', 'service')
      dispatch(state)
    } else {
      error = '该工单或工位已变化，请查看当前排程'
    }
  } else if (action.type === 'branch' && Object.hasOwn(BRANCHES, action.shop) && !state.stores[action.shop]) {
    const eligibility = expansion(state, action.shop)
    if (eligibility.allowed) openBranch(state, action.shop)
    else error = eligibility.reasons.join('、')
  } else if (action.type === 'policy' && Object.hasOwn(state.policies, action.policy)) {
    if (action.policy === 'transfer' && state.totals.transfers < 1) {
      error = '完成首次备件调拨及验收后可启用'
    } else {
      state.policies[action.policy] = !state.policies[action.policy]
      dispatch(state)
    }
  } else if (action.type === 'part') {
    const job = waitingForParts(state).find(({ id }) => id === action.job)
    error = job ? requestPart(state, job, action.method) : '该工单的配件已经安排'
  } else if (action.type === 'stock' && Object.hasOwn(VEHICLES, action.vehicle)) {
    error = supplyVehicle(state, action.vehicle)
  } else if (action.type === 'upgrade' && action.shop === 'hub' && ['repair', 'delivery'].includes(action.resource)) {
    const shop = state.stores.hub
    const repair = action.resource === 'repair'
    const price = repair ? 24_000 : 20_000
    const label = repair ? '增加快保工位' : '增加交付班次'
    if (shop.capacity[action.resource] >= 3 || !canSpend(state, price, 280)) {
      error = '当前容量或可用资金已达到上限'
    } else {
      state.cash -= price
      shop.fixed += 280
      shop.capacity[action.resource] += 1
      log(state, 'hub', label, '新资源已加入排程，后续每日固定支出增加 ¥280。', 'milestone',
        { kind: 'upgrade', resource: action.resource, slot: shop.capacity[action.resource] - 1 })
      dispatch(state)
    }
  } else {
    error = '这项安排已处理或暂时不可用'
  }
  if (!error) state.revision += 1
  return error
}
