import assert from 'node:assert/strict'
import test from 'node:test'
import {
  act, advance, canGuide, createGame, DAY_TICKS, earlyArrival, expansion, expansionPreview,
  incomingPart, invitation, jobBilling, jobTiming, MAX_IDLE_MS, needsPart, partOptions,
  plannedFinish, restoreGame, scheduleChoices, syncClock, TICK_MS, vehicleOffer, waitingForParts,
} from '../game.mjs'
import { worklist } from '../worklist.mjs'
import { describeScene } from '../scene.mjs'
import { experienced } from '../career.mjs'

function open(site = 'avenue', team = 'balanced', seed = 1) {
  const state = createGame(seed)
  assert.equal(act(state,{ type:'open',site,team }), '')
  return state
}

function run(state, action) {
  assert.equal(act(state, action),'')
}

test('three days of reserve and one purchase per arriving model', () => {
  const state = open()
  const before = structuredClone(state)
  assert.equal(vehicleOffer(state,'n7').shortfall,2020)
  assert.ok(act(state,{type:'stock',vehicle:'n7'}))
  assert.ok(act(state,{type:'stock',vehicle:'n6',cash:state.cash-1,tick:state.tick}))
  assert.deepEqual(state,before)
  const offer = vehicleOffer(state,'n6')
  assert.equal(offer.reserve,4200)
  run(state,{type:'stock',vehicle:'n6',cash:state.cash,tick:state.tick})
  assert.equal(state.cash,offer.balance)
  assert.equal(state.events[0].cashLines[0].amount,-84000)
  assert.ok(act(state,{type:'stock',vehicle:'n6'}))
  assert.equal(state.shipments.length,1)
  advance(state,offer.eta)
  assert.equal(state.vehicles.n6,1)
})

test('an automatic batch covers a repair without a second debit, even for a stale action', () => {
  const state = open()
  const job = state.jobs.find(j=>j.part==='electric')
  state.stores.hub.parts.electric=0
  advance(state,job.ready+1)
  const batch = incomingPart(state,job)
  assert.equal(batch.amount,3)
  assert.equal(needsPart(state,job),false)
  assert.equal(worklist(state).find(item=>item.job===job.id).kind,'scheduled')
  assert.deepEqual(partOptions(state,job),[])
  const before = structuredClone(state)
  assert.ok(act(state,{type:'part',job:job.id,method:'supplier'}))
  assert.deepEqual(state,before)
  advance(state,batch.eta-state.tick+4)
  assert.ok(job.completed !== null && job.completed<=batch.eta+4)
  assert.equal(state.events.filter(e=>e.title.includes('补了 3 件新能源车检查用品')).length,1)
})

test('a batch has finite coverage and only a faster transfer can replace it', () => {
  const s = open()
  advance(s,48)
  run(s,{type:'branch',shop:'service'})
  advance(s,1)
  const j = waitingForParts(s).find(job=>job.shop==='service')
  s.shipments.push({ shop:'service',part:'repair',amount:1,eta:s.tick+5 })
  const next = { ...j, id:++s.sequence, customer:'另一位顾客' }
  s.jobs.push(next)
  assert.ok(incomingPart(s,j))
  assert.ok(needsPart(s,next))
  assert.deepEqual(partOptions(s,j).map(o=>o.id),['express'])
  run(s,{type:'part',method:'express',job:j.id})
  assert.ok(incomingPart(s,next))
  assert.equal(needsPart(s,next),false)
})

test('booking changes disclose and restore the original pickup promise', () => {
  const s=open()
  const job=s.jobs[0]
  assert.deepEqual(scheduleChoices(s,job),[1,3])
  assert.equal(plannedFinish(s,job,3),5)
  run(s,{type:'schedule',job:job.id,at:3})
  assert.equal(job.promise,5)
  assert.equal(job.originalPromise,3)
  run(s,{type:'schedule',job:job.id,at:1})
  assert.equal(job.promise,3)
  assert.equal(job.rebooked,false)
  advance(s,3)
  assert.equal(s.totals.onTime,1)
  assert.equal(s.totals.rebooked,0)
})

test('cross-store delivery previews match actual payment and pickup times', () => {
  const s=open()
  advance(s,48)
  assert.ok(expansion(s,'service').allowed)
  run(s,{type:'branch',shop:'service'})
  advance(s,1)
  const job=waitingForParts(s).find(j=>j.shop==='service')
  const options=partOptions(s,job)
  assert.deepEqual(options.map(o=>[o.cost,o.eta,o.finish]),[[0,54,57],[80,51,54],[420,57,60]])
  for (const o of options) {
    const copy=structuredClone(s)
    const j=copy.jobs.find(x=>x.id===job.id)
    run(copy,{type:'part',job:j.id,method:o.id,eta:o.eta})
    assert.equal(copy.cash,s.cash-o.cost)
    assert.equal(j.promise,o.finish)
    assert.equal(jobBilling(j).received,undefined)
    advance(copy,o.finish-copy.tick)
    assert.equal(j.completed,o.finish)
    assert.equal(jobBilling(j).shippingFee,o.shippingFee)
    assert.equal(j.rating,o.id==='express'?5:3)
    assert.ok(j.feedback)
    assert.ok(act(copy,{type:'part',job:j.id,method:o.id}))
  }
})

test('forecast is read-only and a second lift can avoid an actual delay', () => {
  const s=open()
  const upgraded=structuredClone(s)
  const estimate=expansionPreview(s,'hub','repair')
  assert.deepEqual(s,upgraded)
  assert.deepEqual(estimate,{current:30,expanded:0})
  run(upgraded,{type:'upgrade',shop:'hub',resource:'repair',capacity:1})
  assert.equal(upgraded.badges.expand,0)
  advance(s,16)
  advance(upgraded,16)
  assert.ok(upgraded.totals.late<s.totals.late)
  assert.ok(Object.hasOwn(upgraded.badges,'timely'))
})

test('optional guidance, early arrival and invitation change the day without pausing it', () => {
  const s=open()
  const firstWalkIn=s.jobs.find(j=>j.walkIn)
  advance(s,firstWalkIn.ready-1)
  assert.ok(earlyArrival(s,firstWalkIn))
  run(s,{type:'early',job:firstWalkIn.id})
  assert.equal(jobTiming(firstWalkIn).start,s.tick)
  assert.ok(act(s,{type:'early',job:firstWalkIn.id}))
  const offer=invitation(s,'hub')
  run(s,{type:'invite',shop:'hub',at:offer.at})
  assert.equal(s.jobs.find(j=>j.invited).ready,offer.at)
  assert.equal(invitation(s,'hub'),null)
  run(s,{type:'guide',job:firstWalkIn.id})
  assert.equal(canGuide(firstWalkIn),false)
  advance(s,6)
  assert.ok(firstWalkIn.won)
  assert.ok(Object.hasOwn(s.badges,'welcome'))
  assert.equal(s.paused,false)
})

test('repeat customers keep their car and team perks reduce real work', () => {
  const s=open()
  const first=s.jobs[0]
  advance(s,32)
  const repeat=s.jobs.find(j=>j.returning)
  assert.equal(repeat.customer,first.customer)
  assert.equal(repeat.vehicle,first.vehicle)
  assert.equal(repeat.bought,first.completed)
  assert.equal(s.stores.hub.experience.repair,7)
  assert.equal(experienced(s.stores.hub,'repair'),false)
  advance(s,5)
  assert.equal(s.stores.hub.experience.repair,8)
  assert.ok(experienced(s.stores.hub,'repair'))
  advance(s,11)
  assert.ok(Object.hasOwn(s.badges,'regular'))
  assert.equal(s.jobs.find(j=>j.part==='repair').duration,2)
})

test('v7 migration keeps expanded spaces, money, purchases and active deadlines', () => {
  const s=open()
  for (const resource of ['waiting','garage','parts']) run(s,{type:'upgrade',shop:'hub',resource})
  advance(s,1)
  s.version=7
  delete s.badges
  delete s.seed
  delete s.returnVisits
  delete s.stores.hub.experience
  delete s.stores.hub.queues
  for (const j of s.jobs) delete j.duration
  const original=structuredClone(s)
  const updated=restoreGame(s)
  assert.deepEqual(updated.stores.hub.capacity,original.stores.hub.capacity)
  assert.equal(updated.cash,original.cash)
  assert.deepEqual(updated.garage,original.garage)
  assert.equal(updated.jobs[0].until,original.jobs[0].until)
  assert.deepEqual(jobTiming(updated.jobs[0]),{start:1,end:3})
  assert.deepEqual(restoreGame(structuredClone(updated)),updated)
})

test('pause, one-hour days, eight-hour cap and multi-day cash entries stay consistent', () => {
  assert.equal(TICK_MS*DAY_TICKS,3600000)
  const s=open()
  run(s,{type:'pause'})
  const now=s.wall+MAX_IDLE_MS
  assert.equal(syncClock(s,now),0)
  run(s,{type:'pause'})
  assert.equal(syncClock(s,now+2*MAX_IDLE_MS),8*DAY_TICKS)
  assert.equal(s.reports.length,8)
  for (const site of ['avenue','garden']) {
    const state=open(site)
    for(let n=0;n<128;n++) {
      const {sequence,cash}=state
      advance(state,1)
      const fresh=state.events.filter(e=>e.id>sequence)
      const delta=fresh.reduce((sum,e)=>sum+(e.payment?.received??0)+
        (e.cashLines??[]).reduce((a,line)=>a+line.amount,0),0)
      assert.equal(state.cash,cash+delta)
      const scene=describeScene(state,'hub')
      assert.ok(scene.targets.some(t=>t.worker==='sales'))
      assert.equal(scene.parked.length,state.garage.filter(Boolean).length)
      assert.ok(Object.values(state.vehicles).every(n=>n>=0))
      assert.ok(Object.values(state.stores.hub.parts).every(n=>n>=0))
    }
  }
})
