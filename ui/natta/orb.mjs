// A glass ball with light flowing inside it. It breathes on its own and answers the voice.
const VERTEX = 'attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}'
const FRAGMENT = `precision highp float;
uniform vec2 size;uniform float time,level,wake;
float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
 return mix(mix(hash(i),hash(i+vec2(1.,0.)),f.x),mix(hash(i+vec2(0.,1.)),hash(i+vec2(1.,1.)),f.x),f.y);}
float flow(vec2 p){float v=0.,a=.5;mat2 m=mat2(1.6,1.2,-1.2,1.6);for(int i=0;i<5;i++){v+=a*noise(p);p=m*p;a*=.5;}return v;}
void main(){
 vec2 uv=(gl_FragCoord.xy*2.-size)/min(size.x,size.y)*1.36;
 float angle=atan(uv.y,uv.x),r=length(uv);
 float wave=(noise(vec2(cos(angle),sin(angle))*1.7+time*.55)-.5)*(.07+level*.34);
 float edge=.80+level*.10+.012*sin(time*1.3)+wave;
 float inside=smoothstep(edge+.012,edge-.012,r);
 float k=clamp(r/edge,0.,1.),z=sqrt(max(0.,1.-k*k));
 vec2 q=uv/(.62+z*.85);
 float t=time*(.16+level*.5);
 vec2 w=vec2(flow(q*1.5+vec2(t,-t*.7)),flow(q*1.5+vec2(-t*.8,t*.6)+4.7));
 float f=flow(q*1.25+w*2.1+t*.4);
 vec3 deep=vec3(.035,.105,.330),blue=vec3(.16,.47,1.),sky=vec3(.52,.86,1.),violet=vec3(.52,.42,1.);
 vec3 c=mix(deep,blue,smoothstep(.20,.58,f));
 c=mix(c,violet,smoothstep(.42,.86,w.x)*.62);
 c=mix(c,sky,smoothstep(.47,.86,f+w.y*.26)*(.84+wake*.16));
 c+=vec3(.85,.96,1.)*pow(smoothstep(.60,.98,f*w.y*2.05),2.)*.75;
 float rim=pow(1.-z,2.6);
 c=mix(c,vec3(.66,.88,1.),rim*.62);
 c+=vec3(1.)*pow(max(0.,1.-length((uv-vec2(-.27,.43)*edge)*vec2(1.,1.7))/.36),3.)*.62;
 c+=vec3(.72,.88,1.)*pow(max(0.,1.-length((uv-vec2(.30,-.47)*edge)*vec2(1.,2.1))/.30),3.)*.24;
 c*=.94+level*.5;
 float halo=exp(-max(0.,r-edge)*(5.6-level*2.4))*(.30+level*.55+wake*.22)*(1.-inside);
 vec3 glow=mix(blue,sky,.45+.3*sin(angle*2.+time*.6));
 halo*=smoothstep(1.36,.98,r);
 gl_FragColor=vec4(c*inside+glow*halo,inside+halo*.72);
}`

export function mountOrb(canvas) {
  const gl = canvas.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: false, powerPreference: 'low-power' })
  let level = 0
  let shownLevel = 0
  let wake = 0
  let shownWake = 0
  let frame = 0
  let visible = false
  if (!gl) return { level() {}, wake() {}, run() {}, works: false }
  const shader = (type, source) => {
    const it = gl.createShader(type)
    gl.shaderSource(it, source)
    gl.compileShader(it)
    return it
  }
  const program = gl.createProgram()
  gl.attachShader(program, shader(gl.VERTEX_SHADER, VERTEX))
  gl.attachShader(program, shader(gl.FRAGMENT_SHADER, FRAGMENT))
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return { level() {}, wake() {}, run() {}, works: false }
  gl.useProgram(program)
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
  gl.enableVertexAttribArray(0)
  gl.bindAttribLocation(program, 0, 'p')
  gl.vertexAttribPointer(gl.getAttribLocation(program, 'p'), 2, gl.FLOAT, false, 0, 0)
  const at = Object.fromEntries(['size', 'time', 'level', 'wake'].map((name) => [name, gl.getUniformLocation(program, name)]))
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches

  function draw(time) {
    frame = 0
    const ratio = Math.min(2, devicePixelRatio || 1)
    const width = Math.round(canvas.clientWidth * ratio)
    const height = Math.round(canvas.clientHeight * ratio)
    if (canvas.width !== width || canvas.height !== height) Object.assign(canvas, { width, height })
    gl.viewport(0, 0, width, height)
    shownLevel += (level - shownLevel) * (level > shownLevel ? 0.3 : 0.08)
    shownWake += (wake - shownWake) * 0.08
    level *= 0.94
    gl.uniform2f(at.size, width, height)
    gl.uniform1f(at.time, still ? 4 : (time / 1000) % 1000)
    gl.uniform1f(at.level, shownLevel)
    gl.uniform1f(at.wake, shownWake)
    gl.clearColor(0, 0, 0, 0)
    gl.clear(gl.COLOR_BUFFER_BIT)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
    if (visible && !still) frame = requestAnimationFrame(draw)
  }
  return {
    works: true,
    level(value) {
      level = Math.max(level, Math.min(1, value))
    },
    wake(on) {
      wake = on ? 1 : 0
    },
    /** Draws only while somebody can see it. */
    run(on) {
      visible = on
      if (on && !frame) frame = requestAnimationFrame(draw)
    },
  }
}
