// Store teams improve through work. Times are half-hour business slots.
export const ROLES = {
  sales:    { title: '销售顾问', target: 6, perk: '能独立接待犹豫的顾客，争取更多订单' },
  delivery: { title: '交车专员', target: 8, perk: '提车前检查从 60 分钟缩短到 30 分钟' },
  intake:   { title: '服务顾问', target: 8, perk: '登记后优先安排取车时间更紧的顾客' },
  repair:   { title: '维修技师', target: 8, perk: '修车从 90 分钟缩短到 60 分钟' },
  parts:    { title: '零件专员', target: 4, perk: '整批补货时间从 150 分钟缩短到 120 分钟' },
}

export function experienced(store, role) {
  return (store?.experience?.[role] ?? 0) >= ROLES[role].target
}

export const NEEDS = {
  first: { quote: '第一次买车，想知道提车前还要准备什么。', action: '一起核对提车资料', reply: '手续都讲清楚了，第一次买车也放心。' },
  commute: { quote: '每天开车上班，我最关心平时的用车开销。', action: '讲解日常用车费用', reply: '现在知道每天通勤大概要花多少钱了。' },
  tech: { quote: '我想实际试试车里的导航和语音控制。', action: '安排座舱体验', reply: '亲手试过车机，用起来确实方便。' },
  family: { quote: '周末要带孩子出门，想试试后排和行李厢。', action: '演示家庭出行空间', reply: '一家人出门，东西放得下就好。' },
  urgent: { quote: '今天还要用车，能按原来的时间取吗？', reply: '赶上了原来的安排，谢谢你们！' },
  regular: { quote: '上次在你们店买的车，今天回来做保养。', reply: '还记得我的车，下次保养还来。' },
  service: { quote: '这次要做哪些项目？取车时请帮我讲讲。', reply: '做过的项目都讲清楚了，开着放心。' },
}

export function customerNeed(job) {
  if (job.returning) return NEEDS.regular
  if (job.part) return job.part === 'repair' || job.customer === '周先生' ? NEEDS.urgent : NEEDS.service
  if (job.need) return NEEDS[job.need]
  if (job.customer === '林女士') return NEEDS.first
  if (job.customer === '许先生') return NEEDS.tech
  return NEEDS[['first','commute','tech','family'][job.id % 4]]
}

export const BADGES = {
  welcome:  { title: '用心接待', goal: '亲自回应一位顾客的需求' },
  trial:    { title: '初次试驾', goal: '陪顾客完成一次试驾' },
  delivery: { title: '交出第一把钥匙', goal: '完成第一辆新车交付' },
  service:  { title: '放心上路', goal: '完成一次保养或维修' },
  timely:   { title: '守时店长', goal: '单日完成至少 3 笔，全部按原约定交车' },
  expand:   { title: '焕然一新', goal: '启用任意一处预留区域' },
  regular:  { title: '熟客回店', goal: '为自己交付过的车完成保养' },
  team:     { title: '行家带队', goal: '培养出一个熟练岗位' },
  network:  { title: '跨店搭档', goal: '完成首次跨店调件或订单交接' },
  city:     { title: '云港店长', goal: '让三种门店共同营业' },
}

export function collectBadges(state) {
  const { totals, jobs, reports } = state
  const stores = Object.values(state.stores)
  const achieved = {
    welcome: jobs.some(j => j.guided),
    trial: totals.tests,
    delivery: totals.deliveries,
    service: totals.repairs,
    timely: reports.some(r => r.onTime >= 3 && !r.rebooked && !r.late),
    expand: state.events.some(e => e.visual?.kind === 'upgrade'),
    regular: jobs.some(j => j.returning && j.completed !== null),
    team: stores.some(store => Object.keys(ROLES).some(role => experienced(store,role))),
    network: totals.transfers || totals.handoffs,
    city: stores.length === 3,
  }
  for (const [id, done] of Object.entries(achieved)) {
    if (done && state.badges[id] === undefined) state.badges[id] = state.tick
  }
}

export function shopTitle(state) {
  const size = Object.keys(state.badges).length
  return size >= 10 ? '云港金牌店长' : size >= 6 ? '资深店长' : size >= 3 ? '独当一面' : '新任店长'
}
