import { GROUND_SLOPE } from './camera.mjs?v=10'

const SCALE = 96
const WIDTH = 392
const HEIGHT = 280
const ANCHOR_X = WIDTH / 2
const ANCHOR_Y = 156
const VERTICAL = Math.sqrt(2 * (1 - GROUND_SLOPE ** 2))
const STRIDE = 20

const vertexSource = `#version 300 es
precision highp float;
layout(location=0) in vec3 position;
layout(location=1) in vec3 normal;
layout(location=2) in float material;
layout(location=3) in vec2 uv;
layout(location=4) in vec3 color;
uniform vec2 heading;
uniform vec4 wheel;
uniform vec4 spin;
uniform vec2 tilt;
uniform bool castingShadow;
out vec3 surfaceNormal;
out vec2 texCoord;
flat out int materialId;
out vec3 tint;

vec2 turn(vec2 v, vec2 cs) {
  return vec2(cs.x * v.x - cs.y * v.y, cs.y * v.x + cs.x * v.y);
}
void main() {
  vec3 point = position / 4096.0;
  vec3 n = normal;
  if (wheel.w != 0.0) {
    point.x *= wheel.w;
    n.x *= wheel.w;
    point.yz = turn(point.yz, spin.xy);
    n.yz = turn(n.yz, spin.xy);
    point.xy = turn(point.xy, spin.zw);
    n.xy = turn(n.xy, spin.zw);
    point += wheel.xyz;
  } else {
    point.yz = turn(point.yz, tilt);
    n.yz = turn(n.yz, tilt);
  }
  point.xy = turn(point.xy, heading);
  n.xy = turn(n.xy, heading);
  if (castingShadow) {
    point.xy += vec2(.55,.29) * point.z;
    point.z = 0.0;
  }
  float horizontal = ${SCALE}.0 * (point.x - point.y);
  float vertical = ${SCALE}.0 * (${GROUND_SLOPE} * (point.x + point.y) - ${VERTICAL} * point.z);
  gl_Position = vec4(horizontal / ${ANCHOR_X}.0, 1.0 - 2.0 * (${ANCHOR_Y}.0 + vertical) / ${HEIGHT}.0,
    -(point.x + point.y + ${2 * GROUND_SLOPE / VERTICAL} * point.z) * .29, 1.0);
  surfaceNormal = n;
  materialId = int(material + .5);
  texCoord = uv;
  tint = color;
}`

const fragmentSource = `#version 300 es
precision highp float;
in vec3 surfaceNormal;
in vec2 texCoord;
flat in int materialId;
in vec3 tint;
uniform sampler2D surfaceMaps;
uniform float brake;
uniform bool castingShadow;
out vec4 pixel;

void main() {
  int kind = materialId & 7;
  vec4 tex = materialId >= 8 ? texture(surfaceMaps, texCoord) : vec4(1.0);
  if (castingShadow) {
    if (tex.a < .2) discard;
    pixel = vec4(.12,.18,.16,1.0);
    return;
  }
  vec3 n = normalize(surfaceNormal);
  vec3 view = normalize(vec3(1.0, 1.0, .645));
  vec3 light = normalize(vec3(-.55, -.29, 1.0));
  vec3 reflected = reflect(-view,n);
  float sky = smoothstep(-.18,.52,reflected.z);
  float horizon = exp(-14.0 * abs(reflected.z + .06));
  float fresnel = pow(1.0 - clamp(dot(n,view),0.0,1.0), 3.0);
  float softbox = pow(max(0.0,dot(reflected,light)),18.0);
  float lit = max(0.0,dot(n,light));
  vec3 ambient = mix(vec3(.28,.31,.29),vec3(.83,.91,1.0),sky);
  vec3 rgb = tint * (.52 + .36*lit + .19*max(0.0,n.z));
  if (kind == 0) {
    rgb *= mix(.61,1.0,tex.r);
    rgb += ambient * (.07 + .09*sky + .12*fresnel);
    rgb += vec3(.98,.95,.9) * (.14*softbox + .09*horizon);
  } else if (kind == 2) {
    rgb = tint * .8 + ambient * (.09+.23*sky+.09*fresnel) + .12*horizon;
  } else if (kind == 3) {
    rgb = mix(rgb*tex.rgb,ambient,.30) + .18*softbox + .12*horizon;
  } else if (kind == 5 || kind == 6) {
    if (materialId >= 8) {
      if (tex.a < .20) discard;
      rgb = tex.rgb * (.76 + lit*.24) + .06 * ambient;
    }
    if (kind == 6) rgb += vec3(.47,.027,.018) * brake * max(.12, rgb.r);
  } else if (kind == 7 && materialId >= 8) {
    if (tex.a < .20) discard;
    rgb = tex.rgb * (.58 + lit*.37);
  } else {
    rgb *= mix(.45,1.0,tex.r);
    rgb += ambient * (kind == 4 ? .018 : .038) + .053*softbox;
  }
  pixel=vec4(clamp(rgb,0.0,1.0),1.0);
}`

function program(gl) {
  const output = gl.createProgram()
  for (const [type, source] of [[gl.VERTEX_SHADER, vertexSource], [gl.FRAGMENT_SHADER, fragmentSource]]) {
    const shader = gl.createShader(type)
    gl.shaderSource(shader, source)
    gl.compileShader(shader)
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      const error = gl.getShaderInfoLog(shader)
      gl.deleteShader(shader)
      throw new Error(error)
    }
    gl.attachShader(output, shader)
    gl.deleteShader(shader)
  }
  gl.linkProgram(output)
  if (!gl.getProgramParameter(output,gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(output))
  return output
}

function meshBuffers(gl, bytes, meta, offset) {
  const { vertexCount, elements } = meta
  const indicesAt = offset + vertexCount * STRIDE
  const end = indicesAt + elements * 4
  const vao = gl.createVertexArray()
  gl.bindVertexArray(vao)
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
  gl.bufferData(gl.ARRAY_BUFFER, new Uint8Array(bytes,offset,indicesAt-offset), gl.STATIC_DRAW)
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer())
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array(bytes,indicesAt,elements),gl.STATIC_DRAW)
  const attrs = [[3,gl.SHORT,false,0],[3,gl.BYTE,true,6],[1,gl.UNSIGNED_BYTE,false,9],
    [2,gl.UNSIGNED_SHORT,true,10],[3,gl.UNSIGNED_BYTE,true,14]]
  for (const [i,[size,type,normalized,at]] of attrs.entries()) {
    gl.enableVertexAttribArray(i)
    gl.vertexAttribPointer(i,size,type,normalized,STRIDE,at)
  }
  gl.bindVertexArray(null)
  return { vao, elements, end }
}

async function fetchModel(model) {
  // Gzip payload: UTF-8 manifest, aligned to four bytes, then interleaved vertices and indices for each mesh.
  const source = './assets/vehicles/models/' + model
  const atlas = new Image()
  atlas.src = source + '.webp?v=10'
  const [response] = await Promise.all([fetch(source + '.bin?v=10'), atlas.decode()])
  if (!response.ok) throw new Error('Vehicle geometry missing for ' + model)
  const bytes = await new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
  const header = new DataView(bytes).getUint32(0,true)
  const modelData = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes,4,header)))
  return { bytes, offset:4+((header+3)&~3), modelData, atlas }
}

function initializeRenderer() {
  if (typeof DecompressionStream !== 'function') return null
  const canvas = document.createElement('canvas')
  canvas.width = WIDTH
  canvas.height = HEIGHT
  const gl = canvas.getContext('webgl2',{ alpha:true, depth:true, antialias:true, preserveDrawingBuffer:true })
  if (!gl) return null
  const pipeline = program(gl)
  gl.useProgram(pipeline)
  gl.enable(gl.DEPTH_TEST)
  gl.depthFunc(gl.LEQUAL)
  gl.clearColor(0,0,0,0)
  const uniforms = Object.fromEntries(['heading','tilt','wheel','spin','brake','castingShadow'].map(name => [name,gl.getUniformLocation(pipeline,name)]))
  const assets = new Map()
  const parked = new Map()
  const movingShadow = document.createElement('canvas')
  movingShadow.width = WIDTH
  movingShadow.height = HEIGHT
  let lastShadow

  function load(model) {
    const asset = { promise:null, gpu:null }
    assets.set(model,asset)
    asset.promise = fetchModel(model).then(({ bytes, offset, modelData, atlas }) => {
      if (gl.isContextLost()) return
      const texture = gl.createTexture()
      gl.bindTexture(gl.TEXTURE_2D,texture)
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,atlas)
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE)
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE)
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR)
      gl.generateMipmap(gl.TEXTURE_2D)
      const meshes = modelData.meshes.map(meta => {
        const geometry = meshBuffers(gl,bytes,meta,offset)
        offset = geometry.end
        return geometry
      })
      asset.gpu = { ...modelData, meshes, texture }
    }).catch(error => { console.warn('Vehicle rendering:',error.message) })
    return asset.promise
  }

  function render(asset, pose, shadow) {
    const { yaw = 0, distance = 0, turned = 0, curvature = 0, speed = 0, braking = 0, acceleration = 0,
      grade = 0, wheelLift = [0,0,0,0] } = pose
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
    gl.bindTexture(gl.TEXTURE_2D,asset.texture)
    gl.uniform1i(uniforms.castingShadow,shadow ? 1 : 0)
    gl.uniform2f(uniforms.heading,Math.cos(yaw),Math.sin(yaw))
    const pitch = grade + Math.max(-.016,Math.min(.016,.009*acceleration))
    gl.uniform2f(uniforms.tilt,Math.cos(pitch),Math.sin(pitch))
    gl.uniform1f(uniforms.brake,braking)
    gl.uniform4f(uniforms.wheel,0,0,0,0)
    const [body,tire] = asset.meshes
    gl.bindVertexArray(body.vao)
    gl.drawElements(gl.TRIANGLES,body.elements,gl.UNSIGNED_INT,0)
    gl.bindVertexArray(tire.vao)
    const wheelbase = asset.wheelCenters[0][1]-asset.wheelCenters[1][1]
    const wheelTurn = curvature * Math.min(1,Math.abs(speed)*2.8)
    for (const [axle,[x,y,z]] of asset.wheelCenters.entries()) {
      for (const side of [1,-1]) {
        const roll = -(distance + x*side*turned) / asset.radius
        const steer = axle === 0 ? Math.max(-.55,Math.min(.55,
          Math.atan(wheelTurn*wheelbase/Math.max(.3,1+wheelTurn*x*side)))) : 0
        gl.uniform4f(uniforms.wheel,x*side,y,z+wheelLift[2*axle+(side < 0 ? 1 : 0)],side)
        gl.uniform4f(uniforms.spin,Math.cos(roll),Math.sin(roll),Math.cos(steer),Math.sin(steer))
        gl.drawElements(gl.TRIANGLES,tire.elements,gl.UNSIGNED_INT,0)
      }
    }
    return canvas
  }

  return {
    ready(ids) {
      return Promise.all(ids.map(id => assets.get(id)?.promise ?? load(id)))
    },
    axles(id) {
      return assets.get(id)?.gpu?.wheelCenters
    },
    draw(ctx, model, x, y, scale, pose, shadow = false) {
      const asset = assets.get(model)?.gpu
      if (!asset || gl.isContextLost()) return false
      const blur = (1.5+Math.max(0,(pose.lift ?? 7)-7)*.08)*SCALE/scale
      let image
      if (pose.animated && !shadow) image = render(asset,pose,false)
      else if (pose.animated) {
        // The soft silhouette can reuse nearby poses while the visible wheels still turn each frame.
        const key = [model,Math.round(pose.yaw*24),Math.round((pose.grade ?? 0)*36),
          Math.round((pose.curvature ?? 0)*8),Math.round(blur*2)].join(':')
        image = movingShadow
        if (key !== lastShadow) {
          const buffer = image.getContext('2d')
          buffer.clearRect(0,0,WIDTH,HEIGHT)
          buffer.filter = 'blur(' + blur + 'px)'
          buffer.drawImage(render(asset,pose,true),0,0)
          lastShadow = key
        }
      } else {
        const key = shadow ? [model,pose.yaw,blur,'shadow'].join(':') : [model,pose.yaw,pose.distance,pose.turned].join(':')
        image = parked.get(key)
        if (!image) {
          image = document.createElement('canvas')
          image.width = WIDTH
          image.height = HEIGHT
          const buffer = image.getContext('2d')
          if (shadow) buffer.filter = 'blur(' + blur + 'px)'
          buffer.drawImage(render(asset,pose,shadow),0,0)
          parked.set(key,image)
          if (parked.size > 64) parked.delete(parked.keys().next().value)
        }
      }
      const ratio = scale / SCALE
      ctx.drawImage(image,x-ANCHOR_X*ratio,y-ANCHOR_Y*ratio,WIDTH*ratio,HEIGHT*ratio)
      return true
    },
  }
}

let renderer
export function vehicleRenderer() {
  if (renderer !== undefined) return renderer
  try {
    renderer = initializeRenderer()
  } catch (error) {
    console.warn('Vehicle rendering:',error.message)
    renderer = null
  }
  return renderer
}
