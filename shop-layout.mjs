export const SCENE_WIDTH = 1500
export const SCENE_HEIGHT = 740

const garageSpaces = [3.55, 11.65].flatMap(y => [17.85, 19.60, 21.35].map(x => [x, y]))

export const SHOPS = {
  hub: {
    ox: 602, oy: 95, scale: 34.2, w: 16.30, d: 7.16, siteWidth: 24.55,
    lane: 8.74, road: 14.86, entry: 16.12, exit: 1.18,
    showroom: [2.7, 3.65], secondCar: [4.76, 3.15], desk: [1.62, 1.61],
    foyer: [3.72, 4.57], pedestrianDoor: [4.42, 7.47], trial: [3.08, 11.65],
    parts: [11.23, 1.3], partsDrop: [16.68, 11.12], partsWalk: [16.68, 1.95],
    intake: [7.55, 11.65], waiting: [[9.75, 11.65], [11.83, 11.65]],
    bays: [[11.55, 4.26], [13.29, 4.26], [15.03, 4.26]],
    deliveries: [[6.56, 4.26], [8.21, 4.26], [9.86, 4.26]],
    garage: { spaces: garageSpaces, covered: [23.03, 3.55], left: 16.92, right: 23.88,
      lowerRight: 22.18, upperRamp: [6.43, 7.20], lowerRamp: [9.68, 10.16], end: 13.36 },
    zones: {
      showroom: { at: [2.95,6.23], width: 3.22, height: 6 },
      delivery: { at: [8.21,6.23], width: 4.78, height: 6 },
      repair: { at: [13.29,6.23], width: 4.93, height: 6 },
      parts: { at: [13.10,2.30], width: 3.17, height: 6 },
      trial: { at: [3.08,13.59], width: 3.15 },
      intake: { at: [6.87,13.59], width: 3.50 },
      waiting: { at: [10.93,13.59], width: 4.30 },
      garage: { at: [19.88,5.62], width: 5.24, height: 5 },
    },
  },
  retail: {
    ox: 732, oy: 131, scale: 43, w: 11.24, d: 7.16, siteWidth: 13.86,
    lane: 8.74, road: 14.76, entry: 11.65, exit: 2.18,
    showroom: [3.05, 3.62], secondCar: [7.15, 3.66], desk: [4.63, 1.58],
    foyer: [4.25, 4.37], pedestrianDoor: [4.08, 7.47], trial: [5.33, 11.59],
    zones: {
      showroom: { at: [6.24,6.23], width: 3.45, height: 6 },
      trial: { at: [5.33,13.49], width: 3.28 },
    },
  },
  service: {
    ox: 744, oy: 112, scale: 44, w: 12.82, d: 7.16, siteWidth: 14.83,
    lane: 8.74, road: 14.77, entry: 12.86, exit: 2.3,
    desk: [1.83, 1.65], parts: [8.2, 1.36], partsDrop: [12.52, 11.02], partsWalk: [12.52, 2.01],
    intake: [4.36, 11.56], waiting: [[6.65, 11.56], [8.9, 11.56]], bays: [[9.86, 4.26]],
    zones: {
      repair: { at: [9.86,6.23], width: 3.99, height: 6 },
      parts: { at: [8.32,2.92], width: 3.11, height: 6 },
      intake: { at: [4.33,13.51], width: 3.92 },
      waiting: { at: [8.42,13.51], width: 3.61 },
    },
  },
}

const distance = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1])
const mix = (a, b, t) => [a[0] + (b[0]-a[0])*t, a[1] + (b[1]-a[1])*t]
const clamp = (t) => Math.min(1, Math.max(0, t))
const angleDelta = (a, b) => Math.atan2(Math.sin(b-a), Math.cos(b-a))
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
  const moves = []
  for (let i = 1; i < points.length; i += 1) {
    const from = points[i-1], to = points[i]
    const span = distance(from, to)
    if (span < .0001) continue
    const yaw = Math.atan2(from[0]-to[0], to[1]-from[1]) + (reverse ? Math.PI : 0)
    const count = Math.max(points.length === 2 ? 2 : 1, Math.ceil(span/.25))
    for (let part = 0; part < count; part += 1) {
      moves.push({ from: mix(from,to,part/count), to: mix(from,to,(part+1)/count), span:span/count, yaw })
    }
  }
  const headings = moves.map(({yaw}, i) => {
    const previous = moves[i-1]?.yaw ?? yaw
    return yaw - angleDelta(previous,yaw)/2
  })
  headings.push(moves.at(-1).yaw)

  const maxSpeed = walk ? 1.15 : reverse ? 1.12 : 2.3
  const acceleration = walk ? 2.8 : reverse ? 1.5 : 1.85
  const speeds = [0]
  const curves = moves.map(({span}, i) => angleDelta(headings[i], headings[i+1])/span)
  const steering = curves.map((curve,i) => ((curves[i-1] ?? 0) + curve)/2)
  steering.push(0)
  for (let i = 0; i < moves.length; i += 1) {
    const limit = walk ? maxSpeed : Math.min(maxSpeed, Math.sqrt(1.5/Math.max(.03,Math.abs(curves[i]),Math.abs(curves[i+1] ?? 0))))
    speeds.push(Math.min(limit, Math.sqrt(speeds[i]**2 + 2*acceleration*moves[i].span)))
  }
  speeds[speeds.length-1] = 0
  for (let i = moves.length-1; i > 0; i -= 1) {
    speeds[i] = Math.min(speeds[i], Math.sqrt(speeds[i+1]**2 + 2*acceleration*moves[i].span))
  }

  let duration = 0, traveled = 0, turned = 0
  const segments = []
  const direction = reverse ? -1 : 1
  // Estimate body pitch and brake lights over neighboring samples to avoid flicker.
  const response = moves.map(({span}, i) => (speeds[i+1]**2-speeds[i]**2)/(2*span))
  const lean = speeds.map((speed, i) => {
    const average = ((response[i-1] ?? 0) + (response[i] ?? 0))/2
    return average * Math.min(1,speed/.38)
  })
  for (const [i, {from,to,span}] of moves.entries()) {
    const start = duration
    const initial = speeds[i], final = speeds[i+1]
    const average = (initial+final)/2
    const turn = angleDelta(headings[i], headings[i+1])
    duration += span / average * 1000
    segments.push({ from,to,start,end:duration, direction, initial,final,
      yaw:headings[i], turn, turned, lean:[lean[i],lean[i+1]],
      curvature:steering[i]*direction, nextCurvature:steering[i+1]*direction,
      distance:traveled, travel:span*direction })
    traveled += span*direction
    turned += turn
  }
  if (fadeIn || fadeOut) {
    const opacity = (time) => Math.min(fadeIn ? clamp(time/fadeIn) : 1, fadeOut ? clamp((duration-time)/fadeOut) : 1)
    for (const segment of segments) segment.opacity = [opacity(segment.start), opacity(segment.end)]
  }
  return { segments, duration, distance: traveled, turned }
}

function rest(point, yaw, duration, pose = {}) {
  return { segments: [{ from: point, to: point, yaw, start: 0, end: duration, ...pose }], duration, distance:0, turned:0 }
}

function join(legs) {
  let duration = 0, traveled = 0, turned = 0
  const segments = []
  for (const leg of legs) {
    for (const segment of leg.segments) segments.push({ ...segment, start: segment.start+duration,
      end: segment.end+duration, distance:(segment.distance ?? 0)+traveled, turned:(segment.turned ?? 0)+turned })
    duration += leg.duration
    traveled += leg.distance
    turned += leg.turned
  }
  return { segments, duration, distance:traveled, turned }
}

export function followPath(path, progress) {
  const time = clamp(progress)*path.duration
  const segment = path.segments.find(({ end }) => time < end) ?? path.segments.at(-1)
  const elapsed = clamp((time-segment.start)/(segment.end-segment.start))
  const { lift = [7, 7], opacity = [1, 1], lean = [0, 0], initial = 0, final = 0, direction = 0,
    turn = 0, turned = 0, curvature = 0, nextCurvature = 0, distance = 0, travel = 0 } = segment
  const speed = initial + (final-initial)*elapsed
  const fraction = initial+final > 0 ? elapsed*(initial+speed)/(initial+final) : elapsed
  const response = lean[0]+(lean[1]-lean[0])*elapsed
  const liftTravel = elapsed*elapsed*(3-2*elapsed)
  return { p: mix(segment.from, segment.to, fraction), yaw: segment.yaw+turn*fraction,
    lift: lift[0]+(lift[1]-lift[0])*liftTravel, opacity: opacity[0]+(opacity[1]-opacity[0])*elapsed,
    distance: distance+travel*fraction, turned:turned+turn*fraction, curvature:curvature+(nextCurvature-curvature)*fraction,
    speed:speed*direction, acceleration:response*direction,
    braking:clamp(-response/1.4),
  }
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
