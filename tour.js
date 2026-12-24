const rooms = [
  {id:'mat',name:'Matsalen',at:[9.27,1.58,-16.26],look:[7.33,1.38,-12.82],links:[['kok',10.3,1.35,-14.5],['salong',10.17,1.32,-17.07]]},
  {id:'kok',name:'Köket',at:[11.68,1.61,-14.46],look:[12.41,1.32,-10.77],links:[['mat',9.67,1.35,-14.55],['eld',13.37,1.3,-13.9],['hall',14.64,1.35,-12.38]]},
  {id:'salong',name:'Vardagsrummet',at:[12.92,1.53,-16.70],look:[12.75,1.16,-20.71],links:[['mat',10.45,1.35,-16.45],['eld',12.15,1.35,-15.86]]},
  {id:'eld',name:'Braskaminen',at:[12.29,1.56,-12.1],look:[13.75,1.18,-13.65],links:[['kok',11.52,1.45,-11.05],['salong',11.97,1.37,-15.27]]},
  {id:'hall',name:'Hallen',at:[15.34,1.57,-10.65],look:[14.9,1.12,-13.82],links:[['kok',14.48,1.35,-12.34]]},
  {id:'altan',name:'Takterrassen',at:[7.46,4.52,-13.91],look:[-1,1,-10],links:[]},
];
const element = id => document.getElementById(id);
const viewer = element('viewer');
const canvas = element('pano');
const poster = element('poster');
const start = element('start');
const nav = element('rooms');
const points = element('points');
const gl = canvas.getContext('webgl', {alpha:false, antialias:false});
let program, basis, ratio, zoom, current, activeCube, yaw = 0, pitch = 0, fov = 1.06, change = 0, scheduled = false;
let noticeTimer;
function notify(copy, clear = true) {
  clearTimeout(noticeTimer);
  element('status').textContent = copy;
  if (clear) noticeTimer = setTimeout(()=>element('status').textContent='',3200);
}
function shader(type, source) {
  const sh = gl.createShader(type);
  gl.shaderSource(sh,source);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh,gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(sh));
  return sh;
}
function prepare() {
  if (!gl) return;
  program = gl.createProgram();
  gl.attachShader(program,shader(gl.VERTEX_SHADER,`
    attribute vec2 position;
    varying vec2 uv;
    void main(){uv=position;gl_Position=vec4(position,0.,1.);}
  `));
  gl.attachShader(program,shader(gl.FRAGMENT_SHADER,`
    precision highp float;
    varying vec2 uv;
    uniform mat3 viewAxes;
    uniform float aspect, lens;
    uniform samplerCube panorama;
    void main(){
      vec3 ray = viewAxes * vec3(uv.x*aspect*lens,uv.y*lens,1.);
      gl_FragColor=textureCube(panorama,ray);
    }
  `));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program,gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
  gl.useProgram(program);
  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
  gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1, 3,-1, -1,3]),gl.STATIC_DRAW);
  const pos = gl.getAttribLocation(program,'position');
  gl.enableVertexAttribArray(pos);
  gl.vertexAttribPointer(pos,2,gl.FLOAT,false,0,0);
  basis = gl.getUniformLocation(program,'viewAxes');
  ratio = gl.getUniformLocation(program,'aspect');
  zoom = gl.getUniformLocation(program,'lens');
}
try {prepare();} catch (error) {program = null; console.warn(error);}
function draw() {
  scheduled = false;
  if (!activeCube || !program) return;
  const w = canvas.clientWidth, h = canvas.clientHeight;
  const scale = Math.min(devicePixelRatio || 1, 1.8, 2400 / Math.max(w,h));
  const dw = Math.round(w*scale), dh = Math.round(h*scale);
  if(canvas.width!==dw||canvas.height!==dh){canvas.width=dw; canvas.height=dh;}
  const cos=Math.cos, sin=Math.sin;
  const forward=[sin(yaw)*cos(pitch),sin(pitch),-cos(yaw)*cos(pitch)];
  const right=[cos(yaw),0,sin(yaw)];
  const up=[-sin(yaw)*sin(pitch),cos(pitch),cos(yaw)*sin(pitch)];
  const lens=Math.tan(fov/2), aspect=w/h;
  gl.viewport(0,0,dw,dh);
  gl.bindTexture(gl.TEXTURE_CUBE_MAP,activeCube);
  gl.uniformMatrix3fv(basis,false,[...right,...up,...forward]);
  gl.uniform1f(ratio,aspect);
  gl.uniform1f(zoom,lens);
  gl.drawArrays(gl.TRIANGLES,0,3);
  const dot=(a,b)=>a.reduce((v,x,i)=>v+x*b[i],0);
  for (const point of points.children) {
    const ray=point.location.map((x,i)=>x-current.at[i]);
    const depth=dot(ray,forward);
    const x=dot(ray,right)/(depth*lens*aspect), y=dot(ray,up)/(depth*lens);
    point.hidden=depth<.3||Math.abs(x)>.83||Math.abs(y)>.74;
    if(!point.hidden){point.style.left=(50+x*50)+'%';point.style.top=(50-y*50)+'%';}
  }
}
function refresh(){if (!scheduled){scheduled=true;requestAnimationFrame(draw);}}
function reset() {
  if (!current) return;
  const [x,y,z]=current.look.map((v,i)=>v-current.at[i]);
  yaw=Math.atan2(x,-z);
  pitch=Math.atan2(y,Math.hypot(x,z));
  fov=canvas.clientWidth<600 ? 1.21 : 1.04;
  refresh();
}
function loadImage(url){
  return new Promise((ok,fail)=>{
    const image=new Image();
    image.onload=()=>ok(image);image.onerror=fail;
    image.src=url;
  });
}
async function loadCube(id) {
  const faces=await Promise.all(Array.from({length:6},(_,i)=>loadImage('media/'+id+'-'+i+'.webp')));
  const cube=gl.createTexture();
  gl.bindTexture(gl.TEXTURE_CUBE_MAP,cube);
  faces.forEach((face,i)=>gl.texImage2D(gl.TEXTURE_CUBE_MAP_POSITIVE_X+i,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,face));
  gl.texParameteri(gl.TEXTURE_CUBE_MAP,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_CUBE_MAP,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_CUBE_MAP,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_CUBE_MAP,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
  return cube;
}
function fromId(id) { return rooms.find(room=>room.id===id); }
async function openRoom(id, scroll=false){
  const room=fromId(id);
  if (!room) return;
  const key=++change;
  const photo='media/'+room.id+'.webp';
  start.disabled=true;
  viewer.setAttribute('aria-busy','true');
  poster.src=photo;
  viewer.classList.remove('live');
  viewer.classList.add('exploring');
  element('intro').hidden=true;
  element('scene-ui').hidden=false;
  element('room-name').textContent=room.name;
  element('counter').textContent=String(rooms.indexOf(room)+1).padStart(2,'0')+' / '+String(rooms.length).padStart(2,'0');
  if (scroll) viewer.scrollIntoView({block:'start'});
  history.replaceState(null,'','#'+id);
  for (const card of nav.children) card.setAttribute('aria-current',String(card.dataset.id===id));
  points.replaceChildren();
  current=room;
  reset();
  let cube;
  try {
    if(program){notify('Öppnar '+room.name.toLowerCase()+' …',false);cube=await loadCube(id);}
    if (key!==change) {if(cube)gl.deleteTexture(cube);return;}
    if(activeCube)gl.deleteTexture(activeCube);
    activeCube=cube;
    if(cube) {
      room.links.forEach(([target,x,y,z])=>{
        const button=document.createElement('button');
        button.type='button';button.className='point';button.location=[x,y,z];
        const arrow=document.createElement('b');arrow.textContent='↗';arrow.setAttribute('aria-hidden','true');
        button.append(arrow,fromId(target).name);button.onclick=()=>openRoom(target);
        points.append(button);
      });
      draw();
      viewer.classList.add('live');
      element('hint').textContent='Dra för att se dig omkring · välj en pil för att gå vidare';
      canvas.tabIndex=0;
    } else element('hint').textContent='Stillbild · välj ett annat rum i rumsväljaren';
    notify('');
  } catch {
    if(key===change){
      element('hint').textContent='Stillbild · välj rummet igen för att ladda 360°-vyn';
      notify('360°-vyn kunde inte laddas.');
    }
  } finally {
    if(key===change){start.disabled=false;viewer.removeAttribute('aria-busy');}
  }
}
rooms.forEach((room,i)=>{
  const button=document.createElement('button');button.type='button';button.className='room';button.dataset.id=room.id;
  const img=document.createElement('img');img.src='media/'+room.id+'.webp';img.alt='';img.loading='lazy';
  const number=document.createElement('small');number.textContent=String(i+1).padStart(2,'0');
  const label=document.createElement('strong');label.textContent=room.name;
  button.append(img,number,label);button.onclick=()=>openRoom(room.id,true);nav.append(button);
});
start.onclick=()=>openRoom('mat');
let pointer = null;
canvas.addEventListener('pointerdown',event=>{
  if(pointer) return;
  pointer={id:event.pointerId,x:event.clientX,y:event.clientY};
  canvas.setPointerCapture(event.pointerId);
});
function tilt(amount){pitch=Math.max(-1.43,Math.min(1.43,pitch+amount));}
canvas.addEventListener('pointermove',event=>{
  if(pointer?.id!==event.pointerId)return;
  const sensitivity=fov/canvas.clientHeight;
  yaw-=(event.clientX-pointer.x)*sensitivity;
  tilt((event.clientY-pointer.y)*sensitivity);
  pointer.x=event.clientX;pointer.y=event.clientY;
  refresh();
});
for(const type of ['pointerup','pointercancel','lostpointercapture'])canvas.addEventListener(type,()=>pointer=null);
canvas.addEventListener('keydown',event=>{
  if(event.key==='ArrowRight')yaw+=.13;
  else if(event.key==='ArrowLeft')yaw-=.13;
  else if(event.key==='ArrowUp')tilt(.13);
  else if(event.key==='ArrowDown')tilt(-.13);
  else return;
  event.preventDefault();refresh();
});
canvas.addEventListener('wheel',event=>{
  if(!event.ctrlKey && !document.fullscreenElement)return;
  event.preventDefault();fov=Math.max(.56,Math.min(1.45,fov+event.deltaY*.001));refresh();
},{passive:false});
element('reset').onclick=reset;
element('full').hidden=!viewer.requestFullscreen;
element('full').onclick=async()=>{
  try{
    if(document.fullscreenElement)await document.exitFullscreen();
    else await viewer.requestFullscreen();
  }catch{notify('Helskärm är inte tillgänglig i den här webbläsaren.');}
};
element('share').onclick=async()=>{
  try{
    if(navigator.share){await navigator.share({title:'Vidön — Hemma hos oss',url:location.href});return;}
    await navigator.clipboard.writeText(location.href);
    notify('Länken är kopierad.');
  }catch(error){if(error.name!=='AbortError')notify('Kopiera länken från adressfältet.');}
};
new ResizeObserver(refresh).observe(viewer);
if(fromId(location.hash.slice(1)))openRoom(location.hash.slice(1));

addEventListener('hashchange',()=>{
  const id=location.hash.slice(1);
  if(fromId(id)&&id!==current?.id)openRoom(id);
});

