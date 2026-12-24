// The walkable areas are sampled from the ground floor at 2 cm intervals.
// Only the render buffers and this binary footprint are needed in the viewer.
const width = 600, height = 700;
const meshVS = `#version 300 es
layout(location=0) in vec3 position;
layout(location=1) in vec3 normal;
layout(location=2) in vec2 lightUV;
layout(location=3) in vec4 dusk;
layout(location=4) in vec4 noon;
uniform mat3 axes;
uniform vec3 eye;
uniform vec2 lens;
out vec3 world,axis;
out vec2 UV2;
out vec4 evening,midday;
void main(){
    vec3 cam=(position-eye)*axes;
    gl_Position=vec4(cam.xy/lens,1.00066689*cam.z-.08002668,cam.z);
    world=position;
    axis=normal;
    UV2=lightUV;
    evening=dusk;
    midday=noon;
}`;
const screenVS=`#version 300 es
out vec2 uv;
void main(){
    vec2 p=vec2(float((gl_VertexID<<1)&2),float(gl_VertexID&2));
    uv=p;
    gl_Position=vec4(2.*p-1.,0.,1.);
}`;
const finishFS=`#version 300 es
precision highp float;
precision highp sampler2D;
in vec2 uv;
uniform sampler2D shaded,depthTex;
uniform mat3 axes;
uniform vec2 lens;
uniform vec2 pixel;
uniform bool fine;
out vec4 result;
float rangeAt(vec2 tc) {
    return .04001334/(1.000333445-texture(depthTex,tc).r);
}
float contact(vec2 tc, float z, vec2 offset){
    float delta=z-rangeAt(tc+offset);
    return smoothstep(.005,.055,delta)*(1.-smoothstep(.055,.37,delta));
}
void main() {
    float z=rangeAt(uv);
    vec3 ray=normalize(axes*vec3((uv*2.-1.)*lens,1.));
    vec3 rgb=texture(shaded,uv).rgb;
    if(z>110.) rgb=mix(vec3(.92,.94,.96),vec3(.39,.66,.85),sqrt(max(0.,ray.y)));
    else if(fine){
        // Symmetric depth samples avoid darkening flat, sloping surfaces.
        vec2 radius=.052/lens/max(.6,z);
        float occlusion=0.;
        for(int i=0;i<6;i++) {
            float a=float(i)*2.399963;
            vec2 dir=vec2(cos(a),sin(a))*radius*(.29+float(i)*.23);
            occlusion+=max(0.,contact(uv,z,dir)+contact(uv,z,-dir)-.79);
        }
        rgb*=1.-min(.24,occlusion*.061);
        vec3 neighbours=texture(shaded,uv+vec2(pixel.x,0)).rgb+texture(shaded,uv-vec2(pixel.x,0)).rgb+
                        texture(shaded,uv+vec2(0,pixel.y)).rgb+texture(shaded,uv-vec2(0,pixel.y)).rgb;
        float edge=length(neighbours*.25-rgb);
        rgb=mix(rgb,neighbours*.25,smoothstep(.15,.43,edge)*.45);
    }
    vec2 p=uv-.5;
    rgb*=1.025-.22*dot(p,p);
    result=vec4(rgb,1.);
}`;

async function request(path) {
  const response = await fetch('walk/'+path);
  if (!response.ok) throw Error(path+' '+response.status);
  return response;
}
async function unpack(report) {
  const response = await request('villa.gz');
  const size=Number(response.headers.get('Content-Length'));
  let bytes;
  if(response.body&&size>0){
    const stream=response.body.getReader(),pieces=[];
    let loaded=0,previous=-1;
    for(;;){
      const {done,value}=await stream.read();
      if(done)break;
      pieces.push(value);loaded+=value.length;
      const percent=Math.min(100,Math.floor(loaded*100/size));
      if(percent!==previous)report('Laddar 3D-modellen · '+percent+' %');
      previous=percent;
    }
    bytes=new Uint8Array(await new Blob(pieces).arrayBuffer());
  }else bytes=new Uint8Array(await response.arrayBuffer());
  report('Förbereder 3D-vyn …');
  const file = bytes[0]===31 && bytes[1]===139
    ? await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
    : bytes.buffer;
  const length = new DataView(file).getUint32(0,true);
  const manifest = JSON.parse(new TextDecoder().decode(new Uint8Array(file,4,length)));
  const start = length + 4, end = file.byteLength-width*height/8;
  function interleave(offset,size,stride,delta){
    const planes = new Uint8Array(file,offset,size);
    const data = new Uint8Array(size);
    let at = 0;
    for(let i=0;i<stride;i++){
      let last=0;
      for(let j=i;j<size;j+=stride){
        last=delta?(last+planes[at++])&255:planes[at++];
        data[j]=last;
      }
    }
    return data;
  }
  return {
    vertices:interleave(start,manifest.bytes,28,false),
    indices:interleave(start+manifest.bytes,end-start-manifest.bytes,4,true),
    batches:manifest.meshes, grid:new Uint8Array(file,end).slice()
  };
}
// Decode off the UI thread, then transfer ownership of the GPU buffers.
if(typeof WorkerGlobalScope!=='undefined'&&self instanceof WorkerGlobalScope){
  self.onmessage=async()=>{
    try{
      const data=await unpack(progress=>postMessage({progress}));
      postMessage(data,[data.vertices.buffer,data.indices.buffer,data.grid.buffer]);
    }catch(error){postMessage({error:String(error)});}
  };
}
async function loadModel(report){
  if(!globalThis.Worker)return unpack(report);
  let decoder;
  try{decoder=new Worker(import.meta.url,{type:'module'});}
  catch{return unpack(report);}
  return new Promise((resolve,reject)=>{
    decoder.onmessage=({data})=>{
      if(data.progress){report(data.progress);return;}
      decoder.terminate();
      if(data.error)reject(Error(data.error));
      else resolve(data);
    };
    decoder.onerror=()=>{decoder.terminate();resolve(unpack(report));};
    decoder.postMessage('decode');
  });
}
function createProgram(gl,vertex,fragment) {
  const program=gl.createProgram();
  for(const [type,source] of [[gl.VERTEX_SHADER,vertex],[gl.FRAGMENT_SHADER,fragment]]){
    const s=gl.createShader(type);
    gl.shaderSource(s,source);
    gl.compileShader(s);
    if(!gl.getShaderParameter(s,gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(s));
    gl.attachShader(program,s);
    gl.deleteShader(s);
  }
  gl.linkProgram(program);
  if(!gl.getProgramParameter(program,gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
  const uni={};
  for(let i=0;i<gl.getProgramParameter(program,gl.ACTIVE_UNIFORMS);i++){
    const name=gl.getActiveUniform(program,i).name;
    uni[name]=gl.getUniformLocation(program,name);
  }
  return {program,uni};
}

const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
function frustum(axes,eye,sx,sy){
  const [right,up,front]=axes;
  return [[right,sx],[up,sy]].flatMap(([v,slope])=>[-1,1].map(side=>{
    const plane=front.map((d,i)=>d*slope+v[i]*side);
    return {plane,absolute:plane.map(Math.abs),limit:dot(plane,eye)};
  }));
}
function asLinear(hex){
  return [0,2,4].map(i=>Math.pow(parseInt(hex.slice(i,i+2),16)/255,2.2));
}
function makeWalkGrid(bits){
  function free(x,z){
    const col=Math.round((x-5)*50),row=Math.round((-z-9)*50);
    if(row<0||row>=height||col<0||col>=width)return false;
    const index=row*width+col;
    return Boolean(bits[index>>3]&(128>>(index&7)));
  }
  // Slide along surfaces, including at a low frame rate.
  function move(pos,dx,dz){
    const steps=Math.max(1,Math.ceil(Math.hypot(dx,dz)/.014));
    for(let i=0;i<steps;i++){
      if(free(pos[0]+dx/steps,pos[2]))pos[0]+=dx/steps;
      if(free(pos[0],pos[2]+dz/steps))pos[2]+=dz/steps;
    }
  }
  return {free,move};
}
export async function makeWalk(canvas,report=()=>{}){
  const gl=canvas.getContext('webgl2',{alpha:false,antialias:false,powerPreference:'high-performance'});
  if(!gl||gl.getParameter(gl.MAX_TEXTURE_SIZE)<4096)throw Error('WebGL 2');
  const textures=new Map();
  async function loadTexture(name,lighting=false) {
    if(textures.has(name))return textures.get(name);
    const image=name?await createImageBitmap(await (await request(name+'.webp')).blob(),{colorSpaceConversion:'none'}):null;
    const texture=gl.createTexture();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D,texture);
    if(image){
      const mono=lighting&&name.endsWith('-sun');
      gl.texImage2D(gl.TEXTURE_2D,0,mono?gl.R8:lighting?gl.RGBA8:gl.SRGB8_ALPHA8,mono?gl.RED:gl.RGBA,gl.UNSIGNED_BYTE,image);
      image.close();
    }else{
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array([255,255,255,255]));
    }
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,lighting?gl.LINEAR:gl.LINEAR_MIPMAP_LINEAR);
    if(lighting){
      for(const wrap of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(gl.TEXTURE_2D,wrap,gl.CLAMP_TO_EDGE);
    }else{
      gl.generateMipmap(gl.TEXTURE_2D);
      const aniso=gl.getExtension('EXT_texture_filter_anisotropic');
      if(aniso)gl.texParameterf(gl.TEXTURE_2D,aniso.TEXTURE_MAX_ANISOTROPY_EXT,4);
    }
    textures.set(name,texture);
    return texture;
  }
  async function lightmaps(name){
    return Promise.all(['light','sun'].map(plane=>loadTexture(name+'-'+plane,true)));
  }
  const [{vertices,indices,batches,grid},maps,mesh,finish]=await Promise.all([
    loadModel(report),lightmaps('bake'),
    request('room.frag').then(file=>file.text()).then(source=>createProgram(gl,meshVS,source)),
    createProgram(gl,screenVS,finishFS)
  ]);
  report('Sätter ljus och material i 3D-vyn …');
  const names=new Set(batches.map(batch=>batch[3][0]));
  await Promise.all(Array.from(names,key=>loadTexture(key)));
  let light=maps, day=false;
  async function lighting(early){
    light=early?await lightmaps('noon'):maps;
    day=early;
  }
  const vao=gl.createVertexArray();
  gl.bindVertexArray(vao);
  for(const [type,data] of [[gl.ARRAY_BUFFER,vertices],[gl.ELEMENT_ARRAY_BUFFER,indices]]){
    gl.bindBuffer(type,gl.createBuffer());
    gl.bufferData(type,data,gl.STATIC_DRAW);
  }
  const attributes=[[3,gl.FLOAT,0],[3,gl.BYTE,12],[2,gl.UNSIGNED_SHORT,16],[4,gl.UNSIGNED_BYTE,20],[4,gl.UNSIGNED_BYTE,24]];
  attributes.forEach(([size,type,offset],index)=>{
    gl.enableVertexAttribArray(index);
    gl.vertexAttribPointer(index,size,type,index!==0,28,offset);
  });
  gl.bindVertexArray(null);
  const draws=batches.filter(batch=>batch[0]!=='halo').map(([tag,offset,count,spec,center,radius])=>{
    const [image,hex,repeat,sheen,style=0,gain=1,metal=0]=spec;
    return {tag,offset:offset*4,count,center,radius,image:textures.get(image),tint:asLinear(hex),repeat:1/repeat,
      sheen,style,gain,metal,transparent:style>=50&&style<60};
  });
  const target=gl.createFramebuffer();
  const color=gl.createTexture(),depth=gl.createTexture();
  function allocate(width,height){
    canvas.width=width; canvas.height=height;
    gl.bindFramebuffer(gl.FRAMEBUFFER,target);
    for(const [tex,attachment,format,type] of [[color,gl.COLOR_ATTACHMENT0,gl.RGBA8,gl.UNSIGNED_BYTE],[depth,gl.DEPTH_ATTACHMENT,gl.DEPTH_COMPONENT24,gl.UNSIGNED_INT]]){
      gl.bindTexture(gl.TEXTURE_2D,tex);
      gl.texImage2D(gl.TEXTURE_2D,0,format,width,height,0,tex===color?gl.RGBA:gl.DEPTH_COMPONENT,type,null);
      for(const wrap of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(gl.TEXTURE_2D,wrap,gl.CLAMP_TO_EDGE);
      for(const filter of [gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER])gl.texParameteri(gl.TEXTURE_2D,filter,gl.NEAREST);
      gl.framebufferTexture2D(gl.FRAMEBUFFER,attachment,gl.TEXTURE_2D,tex,0);
    }
    if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE)throw Error('Render target');
  }
  function bind(unit,texture){
    gl.activeTexture(gl.TEXTURE0+unit);
    gl.bindTexture(gl.TEXTURE_2D,texture);
  }
  function render(eye,axes,lens,w,h,fine){
    if(w!==canvas.width||h!==canvas.height||!canvas.dataset.ready){
      allocate(w,h);canvas.dataset.ready='true';
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER,target);
    gl.viewport(0,0,w,h);
    gl.enable(gl.DEPTH_TEST);
    gl.clearColor(.82,.88,.94,1);
    gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
    gl.useProgram(mesh.program);
    gl.bindVertexArray(vao);
    const u=mesh.uni;
    gl.uniformMatrix3fv(u.axes,false,axes.flat());
    gl.uniform2fv(u.lens,lens);
    gl.uniform3fv(u.eye,eye);
    gl.uniform1i(u.early,day);
    gl.uniform1i(u.finish,0);gl.uniform1i(u.irradiance,1);gl.uniform1i(u.sunMask,2);
    bind(1,light[0]);bind(2,light[1]);
    const planes=frustum(axes,eye,lens[0],lens[1]);
    let previous='',blending=false;
    for(const batch of draws){
      if(planes.some(p=>dot(p.plane,batch.center)+dot(p.absolute,batch.radius)<p.limit))continue;
      if(batch.transparent&&!blending){
        gl.enable(gl.BLEND);gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);
        gl.depthMask(false);blending=true;
      }
      if(batch.tag!==previous){
        bind(0,batch.image);
        gl.uniform3fv(u.tint,batch.tint);
        gl.uniform3f(u.gain,batch.gain,batch.gain,batch.gain);
        gl.uniform1f(u.repeats,batch.repeat);
        gl.uniform1f(u.sheen,batch.sheen);
        gl.uniform1i(u.style,batch.style);
        gl.uniform1f(u.metal,batch.metal);
        previous=batch.tag;
      }
      gl.drawElements(gl.TRIANGLES,batch.count,gl.UNSIGNED_INT,batch.offset);
    }
    gl.bindVertexArray(null);
    gl.disable(gl.BLEND);
    gl.depthMask(true);
    gl.disable(gl.DEPTH_TEST);
    gl.bindFramebuffer(gl.FRAMEBUFFER,null);
    gl.useProgram(finish.program);
    const f=finish.uni;
    bind(0,color);bind(1,depth);
    gl.uniform1i(f.shaded,0);
    gl.uniform1i(f.depthTex,1);
    gl.uniform1i(f.fine,fine);
    gl.uniformMatrix3fv(f.axes,false,axes.flat());
    gl.uniform2fv(f.lens,lens);
    gl.uniform2f(f.pixel,1/w,1/h);
    gl.drawArrays(gl.TRIANGLES,0,3);
  }
  return {render,lighting,...makeWalkGrid(grid)};
}
