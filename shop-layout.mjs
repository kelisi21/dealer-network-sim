export const SCENE_WIDTH = 1380
export const SCENE_HEIGHT = 666

const garageSpaces = [3.45, 10.25].flatMap(y => [17.3, 19, 20.7].map(x => [x, y]))

export const SHOPS = {
  hub: {
    ox: 535, oy: 92, scale: 34.2, w: 15.68, d: 5.78, siteWidth: 23.55,
    lane: 7.10, road: 12.96, entry: 15.54, exit: 1.18,
    showroom: [2.7, 3.65], secondCar: [4.76, 3.15], desk: [1.62, 1.61],
    foyer: [3.72, 4.57], pedestrianDoor: [3.54, 6.07], trial: [3.08, 10.19],
    parts: [11.23, 1.3], partsDrop: [16.11, 9.6], partsWalk: [16.11, 1.95],
    intake: [7.55, 10.19], waiting: [[9.75, 10.19], [11.83, 10.19]],
    bays: [[11.55, 3.89], [13.2, 3.89], [14.85, 3.89]],
    deliveries: [[6.56, 3.89], [8.21, 3.89], [9.86, 3.89]],
    garage: { spaces: garageSpaces, covered: [22.25, 3.45], sign: [19, 1.26] },
  },
  retail: {
    ox: 666, oy: 132, scale: 43, w: 11.02, d: 5.8, siteWidth: 13.54,
    lane: 7.1, road: 12.7, entry: 11.21, exit: 2.18,
    showroom: [3.05, 3.62], secondCar: [7.15, 3.66], desk: [4.63, 1.58],
    foyer: [4.25, 4.37], pedestrianDoor: [4.08, 6.11], trial: [5.33, 10.08],
  },
  service: {
    ox: 634, oy: 115, scale: 44, w: 12.18, d: 5.81, siteWidth: 14.62,
    lane: 7.10, road: 12.72, entry: 12.34, exit: 2.3,
    desk: [1.83, 1.65], parts: [8.2, 1.36], partsDrop: [11.82, 9.5], partsWalk: [11.82, 2.01],
    intake: [4.36, 10.15], waiting: [[6.65, 10.15], [8.9, 10.15]], bays: [[9.86, 3.94]],
  },
}

const distance = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1])
const mix = (a, b, t) => [a[0] + (b[0]-a[0])*t, a[1] + (b[1]-a[1])*t]
const clamp = (t) => Math.min(1, Math.max(0, t))
export const parkedHeading = (layout, point) => point[1] < layout.lane ? Math.PI : 0

// Sample tangent-continuous corners once so cars can slow through each turn.
function roundedPath(vertices, radius) {
  const points = [vertices[0]]
  for (let i = 1; i < vertices.length-1; i += 1) {
    const prev = vertices[i-1], pivot = vertices[i], next = vertices[i+1]
    const inLength = distance(prev, pivot), outLength = distance(pivot, next)
    if (inLength < .02 || outLength < .02) continue
    const corner = Math.min(radius, inLength*.48, outLength*.48)
    const start = mix(pivot, prev, corner/inLength)
    const end = mix(pivot, next, corner/outLength)
    points.push(start)
    for (let step = 1; step <= 20; step += 1) {
      const t = step/20
      points.push(mix(mix(start, pivot, t), mix(pivot, end, t), t))
    }
  }
  points.push(vertices.at(-1))
  return points
}

function movement(vertices, { reverse = false, walk = false, fadeIn = 0, fadeOut = 0 } = {}) {
  const points = roundedPath(vertices, walk ? .30 : 1.27)
  const speed = walk ? .95 : reverse ? 1.02 : 2.12
  let duration = 0
  const segments = []
  for (let i = 1; i < points.length; i += 1) {
    const from = points[i-1], to = points[i]
    const span = distance(from, to)
    if (span < .0001) continue
    const yaw = Math.atan2(from[0]-to[0], to[1]-from[1]) + (reverse ? Math.PI : 0)
    const start = duration
    // Close samples belong to the bend. The car takes those at parking speed.
    duration += span/speed * (span < .18 && !walk ? 1.52 : 1) * 1000
    segments.push({ from, to, yaw, start, end: duration })
  }
  if (fadeIn || fadeOut) {
    const opacity = (time) => Math.min(fadeIn ? clamp(time/fadeIn) : 1, fadeOut ? clamp((duration-time)/fadeOut) : 1)
    for (const segment of segments) segment.opacity = [opacity(segment.start), opacity(segment.end)]
  }
  return { segments, duration }
}

function rest(point, yaw, duration, pose = {}) {
  return { segments: [{ from: point, to: point, yaw, start: 0, end: duration, ...pose }], duration }
}

function join(legs) {
  let duration = 0
  const segments = []
  for (const leg of legs) {
    for (const segment of leg.segments) segments.push({ ...segment, start: segment.start+duration, end: segment.end+duration })
    duration += leg.duration
  }
  return { segments, duration }
}

export function followPath(path, progress) {
  const time = clamp(progress)*path.duration
  const segment = path.segments.find(({ end }) => time < end) ?? path.segments.at(-1)
  const fraction = clamp((time-segment.start)/(segment.end-segment.start))
  const { lift = [7, 7], opacity = [1, 1] } = segment
  return { p: mix(segment.from, segment.to, fraction), yaw: segment.yaw,
    lift: lift[0]+(lift[1]-lift[0])*fraction, opacity: opacity[0]+(opacity[1]-opacity[0])*fraction }
}

function parkingApproach(l, to, from = null) {
  const lane = [to[0], l.lane]
  const start = from ?? [l.siteWidth+.15, l.road]
  const points = from
    ? [start, lane, to]
    : [start, [l.entry, l.road], [l.entry, l.lane], lane, to]
  return movement(points, { fadeIn: from ? 0 : 1250 })
}

function backOut(l, point, direction) {
  const merge = [point[0]-direction*1.93, l.lane]
  const backing = movement([point, [point[0], l.lane], merge], { reverse: true })
  return { merge, legs: [backing, rest(merge, followPath(backing, 1).yaw, 420)] }
}

function depart(l, spot) {
  const { merge, legs } = backOut(l, spot, -1)
  return join([...legs, movement([merge, [l.exit, l.lane], [l.exit, l.road], [-.7, l.road]], { fadeOut: 1250 })])
}

function moveBetween(l, from, to) {
  const direction = Math.sign(to[0] - from[0]) || -1
  const { merge, legs } = backOut(l, from, direction)
  return join([...legs, parkingApproach(l, to, merge)])
}

export function shopMotion(model, event, replay) {
  const l = model.layout
  const visual = event.visual
  const { kind, slot = 0, waitingSlot, garageSlot } = visual
  const bay = l.bays?.[slot] ?? l.bays?.[0]
  const delivery = l.deliveries?.[slot] ?? l.deliveries?.[0]
  const waiting = l.waiting?.[waitingSlot]
  const garageParking = l.garage?.spaces[garageSlot]
  const covered = l.garage?.covered
  let key = 'job:'+visual.job
  let end
  let sourceKey
  let endLift = 7
  let path
  if (kind === 'customerIn') {
    path = movement([l.pedestrianDoor, [l.foyer[0], l.pedestrianDoor[1]], l.foyer], { walk: true })
    return { path, role: 'visitor', duration: path.duration }
  }
  if (kind === 'partsArrive' && l.parts) {
    const shelf = [l.parts[0]+.48, l.partsWalk[1]]
    path = movement([l.partsDrop, l.partsWalk, shelf], { walk: true })
    return { path, role: 'courier', duration: path.duration }
  }
  if (kind === 'testOut' || kind === 'testReturn') {
    key = 'trial'
    path = kind === 'testOut' ? depart(l, l.trial) : parkingApproach(l, l.trial)
    end = kind === 'testReturn' ? l.trial : null
  }
  if (kind === 'intake') {
    path = parkingApproach(l, l.intake)
    end = l.intake
  }
  if (kind === 'repairWait') path = visual.fromIntake
    ? waiting ? moveBetween(l, l.intake, waiting) : depart(l, l.intake)
    : waiting && parkingApproach(l, waiting)
  if (kind === 'repairWait') end = waiting
  if (kind === 'deliveryStart' && delivery) {
    end = delivery
    if (garageParking) {
      sourceKey = 'stock:'+garageSlot
      path = moveBetween(l, garageParking, delivery)
    } else {
      path = covered ? join([rest(covered, Math.PI, 550, { opacity: [0, 1] }), moveBetween(l, covered, delivery)]) :
        parkingApproach(l, delivery)
    }
  }
  if (kind === 'stockArrive' && covered) {
    path = garageParking ? parkingApproach(l, garageParking) :
      join([parkingApproach(l, covered), rest(covered, Math.PI, 550, { opacity: [1, 0] })])
    key = garageParking ? 'stock:'+garageSlot : null
    end = garageParking
  }
  if (kind === 'repairStart' && bay) {
    const from = visual.fromIntake ? l.intake : waiting
    path = join([from ? moveBetween(l, from, bay) : parkingApproach(l, bay),
      rest(bay, Math.PI, 300), rest(bay, Math.PI, 1150, { lift: [7, 26] })])
    end = bay
    endLift = 26
  }
  if (kind === 'repairDone' || kind === 'deliveryDone') {
    const spot = kind === 'repairDone' ? bay : delivery
    if (spot) {
      const leave = kind === 'repairDone' && !replay ?
        join([rest(spot, Math.PI, 1150, { lift: [26, 7] }), rest(spot, Math.PI, 300), depart(l, spot)]) : depart(l, spot)
      path = replay
        ? join([parkingApproach(l, spot), rest(spot, parkedHeading(l, spot), 1100), leave])
        : leave
    }
  }
  return path ? { path, duration: path.duration, key, sourceKey, end, endLift } : null
}
