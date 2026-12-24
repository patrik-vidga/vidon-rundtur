const rooms = [
  {id:'mat',name:'Matsalen',at:[9.27,1.58,-16.26],look:[7.33,1.38,-12.82],links:[['kok',10.25,1.24,-14.58],['salong',10.17,1.32,-17.07]]},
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
      vec3 rgb=textureCube(panorama,ray).rgb;
      float shade=1.-.065*dot(uv,uv);
      gl_FragColor=vec4((rgb*1.04-.008)*shade,1.);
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

const world = element('world');
const pad = element('pad');
const controls = element('hud');
const picker = element('picker');
const motionOff = matchMedia('(prefers-reduced-motion: reduce)');
const touchMode = matchMedia('(any-pointer: coarse)');
const guide = element('guide');
const keys = new Set();
const contacts = new Map();
const axesHeld = {x:0, y:0};
const inputCodes = ['KeyW','KeyS','KeyA','KeyD','ArrowLeft','ArrowRight','ArrowUp','ArrowDown'];
const portraits = {salong:'lounge'};
const canWalk = Boolean(gl && window.WebGL2RenderingContext && window.DecompressionStream && window.createImageBitmap);
const mouseLook = Boolean(world.requestPointerLock && matchMedia('(any-pointer:fine)').matches);
const delay = ms => new Promise(resolve=>setTimeout(resolve,ms));
const clamp = (x,min,max) => Math.max(min,Math.min(max,x));
const dot = (a,b) => a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
let walk,walkTask,mode='home',position,day=false;
let lastFrame=0, hintTimer, detailTimer, padContact, previousPinch=0;
let angularSpeed=0, riseSpeed=0, forwardSpeed=0, sideSpeed=0;
let targetFov=1, activeStep=false, movingQuality=1;
let draggingDistance=0, busy=false, lookChanged=false, frames=0, frameTime=0;
let shownRoom;
const frameRequest = () => {
  if(scheduled)return;
  scheduled=true;
  requestAnimationFrame(tick);
};
const verticalFov=()=>clamp(2*Math.atan(1.19*viewer.clientHeight/viewer.clientWidth),.83,1.30);
const horizontal = () => viewer.clientWidth/viewer.clientHeight;
function viewBasis(){
  const {sin,cos}=Math;
  const forward=[sin(yaw)*cos(pitch),sin(pitch),-cos(yaw)*cos(pitch)];
  const right=[cos(yaw),0,sin(yaw)];
  const up=[-sin(yaw)*sin(pitch),cos(pitch),cos(yaw)*sin(pitch)];
  return [right,up,forward];
}
function setPointLocations([right,up,front],lens,aspect){
  const occupied=[];
  const w=viewer.clientWidth,h=viewer.clientHeight;
  for(const point of points.children){
    const vector=point.location.map((v,i)=>v-current.at[i]);
    const depth=dot(front,vector);
    const x=(.5+.5*dot(right,vector)/(lens*aspect*depth))*w;
    const y=(.5-.5*dot(up,vector)/(lens*depth))*h;
    point.hidden=depth<.15||x<68||x>w-68||y<85||y>h-148||
      occupied.some(([a,b])=>Math.abs(a-x)<115&&Math.abs(b-y)<86);
    if(!point.hidden){
      point.style.left=x+'px';
      point.style.top=y+'px';
      occupied.push([x,y]);
    }
  }
}
function draw(moving=false){
  if(mode==='home'||mode==='still')return;
  const axes=viewBasis(),lens=Math.tan(fov*.5),aspect=horizontal();
  const w=viewer.clientWidth,h=viewer.clientHeight;
  if(mode==='walking'){
    // Keep detail on ultrawide displays by budgeting pixels across both axes.
    const limit=moving?2600:touchMode.matches?1700:4096;
    const motionPixels=aspect>2.3?1170000:1440000;
    const budget=moving?motionPixels*movingQuality*movingQuality:touchMode.matches?1900000:4800000;
    const dpr=Math.max(devicePixelRatio||1,moving||touchMode.matches?1:1.35);
    const scale=Math.min(dpr,2,limit/Math.max(w,h),Math.sqrt(budget/(w*h)));
    walk.render(position,axes,[lens*aspect,lens],Math.round(w*scale),Math.round(h*scale),!moving);
    showLocation(nearestRoom());
    return;
  }
  if(!activeCube||!program)return;
  const scale=Math.min(devicePixelRatio||1,2.1,4096/Math.max(w,h),Math.sqrt(5100000/(w*h)));
  const dw=Math.round(w*scale),dh=Math.round(h*scale);
  if(canvas.width!==dw||canvas.height!==dh){canvas.width=dw; canvas.height=dh;}
  gl.viewport(0,0,dw,dh);
  gl.bindTexture(gl.TEXTURE_CUBE_MAP,activeCube);
  gl.uniformMatrix3fv(basis,false,axes.flat());
  gl.uniform1f(ratio,aspect);
  gl.uniform1f(zoom,lens);
  gl.drawArrays(gl.TRIANGLES,0,3);
  setPointLocations(axes,lens,aspect);
}
function tick(time){
  scheduled=false;
  if(mode==='home'||mode==='still')return;
  const elapsed=time-lastFrame;
  const dt=clamp(elapsed/1000,.002,.06);
  lastFrame=time;
  const damping=motionOff.matches?1:1-Math.exp(-dt*18);
  const held=code=>keys.has(code)?1:0;
  targetFov=clamp(targetFov,.51,1.40);
  if(Math.abs(targetFov-fov)<.001)fov=targetFov;
  else fov+=(targetFov-fov)*damping;
  const turn=held('ArrowRight')-held('ArrowLeft');
  const rise=held('ArrowUp')-held('ArrowDown');
  yaw+=turn*dt*1.6;
  pitch+=rise*dt*1.25;
  if(!contacts.size){
    const drag=motionOff.matches?0:Math.exp(-dt*10);
    angularSpeed*=drag;riseSpeed*=drag;
    yaw+=angularSpeed*dt;
    pitch+=riseSpeed*dt;
  }
  pitch=clamp(pitch,-1.47,1.47);
  if(mode==='walking'){
    const f=held('KeyW')-held('KeyS')-axesHeld.y;
    const s=held('KeyD')-held('KeyA')+axesHeld.x;
    const speed=1.48/Math.max(1,Math.hypot(f,s));
    forwardSpeed+=(speed*f-forwardSpeed)*damping;
    sideSpeed+=(speed*s-sideSpeed)*damping;
    walk.move(position,(Math.sin(yaw)*forwardSpeed+Math.cos(yaw)*sideSpeed)*dt,
      (-Math.cos(yaw)*forwardSpeed+Math.sin(yaw)*sideSpeed)*dt);
  }
  const moving=keys.size||axesHeld.x||axesHeld.y||Math.hypot(forwardSpeed,sideSpeed)>.006||
    (!contacts.size&&Math.hypot(angularSpeed,riseSpeed)>.009)||targetFov!==fov;
  const interactive=moving||contacts.size||lookChanged;
  lookChanged=false;
  // Use sustained frame times, avoiding a framebuffer allocation on every frame.
  if(mode==='walking'&&activeStep&&interactive&&elapsed<220){
    frameTime+=elapsed;
    if(++frames>=28){
      if(frameTime/frames>23)movingQuality=Math.max(.55,movingQuality-.15);
      else if(frameTime/frames<15)movingQuality=Math.min(1,movingQuality+.075);
      frames=frameTime=0;
    }
  }
  const settling=mode==='walking'&&activeStep&&!interactive;
  activeStep=!!interactive;
  draw(!!interactive||settling);
  if(moving)frameRequest();
  clearTimeout(detailTimer);
  if(mode==='walking'&&(interactive||settling)&&!moving)detailTimer=setTimeout(()=>draw(false),190);
}
function reset(){
  if(!current)return;
  stopInput();
  position=[...current.at];
  const [x,y,z]=current.look.map((v,i)=>v-current.at[i]);
  yaw=Math.atan2(x,-z);
  pitch=Math.atan2(y,Math.hypot(x,z));
  fov=targetFov=verticalFov();
  frameRequest();
}
function nearestRoom(){
  const [x,,z]=position;
  if(x>14.94)return fromId('hall');
  if(x<10.02)return fromId('mat');
  if(z< -15.89)return fromId('salong');
  if(x>12.22&&z< -11.88&&z> -14.37)return fromId('eld');
  return fromId('kok');
}
function showLocation(room){
  if(shownRoom===room)return;
  shownRoom=room;
  if(mode==='walking'&&!busy)linkTo(room.id,true);
  element('room-name').textContent=room.name;
  for(const card of nav.children)card.setAttribute('aria-current',String(card.dataset.id===room.id));
}
function hint(copy){
  clearTimeout(hintTimer);
  element('hint').textContent=copy;
  hintTimer=setTimeout(()=>element('hint').textContent='',5200);
}
function setPicker(open){
  stopInput();
  picker.hidden=!open;
  viewer.classList.toggle('picking',open&&mode!=='home');
  element('open-rooms').setAttribute('aria-expanded',String(open));
}
function stopInput(){
  keys.clear();contacts.clear();
  clearTimeout(detailTimer);lookChanged=activeStep=false;
  angularSpeed=riseSpeed=forwardSpeed=sideSpeed=0;
  padContact=null;
  axesHeld.x=axesHeld.y=0;
  pad.firstElementChild.style.transform='';
}
function setLoading(value,message=''){
  busy=value;
  viewer.setAttribute('aria-busy',String(value));
  element('load-text').textContent=message;
  element('loading').hidden=!value;
}
function enterMode(name){
  mode=name;
  viewer.className=name;
  const home=name==='home', walking=name==='walking';
  element('game').hidden=!(walking&&mouseLook);
  if(document.pointerLockElement===world){
    if(walking)viewer.classList.add('quiet');
    else document.exitPointerLock();
  }
  element('intro').hidden=!home;
  controls.hidden=home;
  canvas.tabIndex=name==='panorama'?0:-1;
  world.tabIndex=walking?0:-1;
  element('mode').hidden=!canWalk||current?.id==='altan';
  element('mode').querySelector('span').textContent=walking?'360°':'Gå fritt i 3D';
  element('mode').querySelector('use').setAttribute('href',walking?'#i-pan':'#i-walk');
  element('light').hidden=!walking;
  element('reset').hidden=name==='still';
  pad.hidden=!(walking&&touchMode.matches);
  points.replaceChildren();
  setPicker(home);
  shownRoom=null;
  for(const card of nav.children)card.removeAttribute('aria-current');
  if(home)return;
  element('counter').textContent=walking?'Fri gång · 3D':name==='still'?'Stillbild':'Rundtur · 360°';
  showLocation(current);
}
function linkTo(id,walking){
  const target='#'+id+(walking?'/3d':'');
  if(location.hash!==target)history.replaceState(null,'',target);
}
function cancelLoading(){
  ++change;
  setLoading(false);
  element('fade').classList.remove('cover');
}
function home(){
  cancelLoading();
  current=null;
  if(activeCube){gl.deleteTexture(activeCube);activeCube=null;}
  poster.alt='';
  poster.src='media/home.webp';
  enterMode('home');
  history.replaceState(null,'',location.pathname+location.search);
}
async function loadWalk(){
  if(!walkTask){
    walkTask=import('./walk.js?v=3').then(module=>module.makeWalk(world,message=>{
      if(busy&&element('load-text').textContent.includes('3D'))element('load-text').textContent=message;
    })).catch(error=>{
      walkTask=null;throw error;
    });
  }
  return walkTask;
}
async function visit(id,walking=false,keepAngle=false){
  const room=fromId(id);
  if(!room)return;
  if(room.id==='altan'||!canWalk)walking=false;
  const token=++change;
  const oldMode=mode;
  const angle=[yaw,pitch,fov];
  stopInput();
  if(mode!=='home')setPicker(false);
  setLoading(true,walking&&!walk?'Laddar entréplanet i 3D …':'Öppnar '+room.name.toLowerCase()+' …');
  const timer=setTimeout(()=>{if(change===token&&busy)element('loading').hidden=false;},240);
  element('loading').hidden=true;
  let nextCube;
  try{
    if(walking)walk=await loadWalk();
    else{
      if(program&&!gl.isContextLost()&&gl.getParameter(gl.MAX_CUBE_MAP_TEXTURE_SIZE)>=1536){
        try{nextCube=await loadCube(id);}
        catch{if(token===change)notify('Panoramat kunde inte laddas. Visar en stillbild.');}
      }
      if(!nextCube)await loadImage('media/'+id+'.webp');
    }
    if(token!==change)return;
    const curtain=element('fade');
    curtain.classList.add('cover');
    if(!motionOff.matches)await delay(155);
    if(token!==change)return;
    current=room;
    if(activeCube)gl.deleteTexture(activeCube);
    activeCube=nextCube;
    nextCube=null;
    enterMode(walking?'walking':activeCube?'panorama':'still');
    reset();
    if(keepAngle){[yaw,pitch,fov]=angle;targetFov=fov;}
    if(mode==='panorama'){
      for(const [target,x,y,z] of room.links){
        const button=document.createElement('button');
        button.type='button';
        button.className='point';button.location=[x,y,z];
        button.innerHTML='<svg><use href="#i-back"/></svg><span></span>';
        button.querySelector('span').textContent=fromId(target).name;
        button.onclick=()=>visit(target);
        points.append(button);
      }
    }
    if(mode==='still'){poster.src='media/'+id+'.webp';poster.alt=room.name;}
    if(mode!==oldMode){
      hint(walking?(touchMode.matches?'Dra för att titta · använd styrspaken för att gå':'Gå med W A S D · dra för att titta'):
        mode==='still'?'Välj nästa vy med pilarna':'Dra för att se dig omkring');
    }
    linkTo(id,walking);
    if(mode==='walking')world.focus({preventScroll:true});
    else if(mode==='panorama')canvas.focus({preventScroll:true});
    setLoading(false);
    requestAnimationFrame(()=>{if(token===change)curtain.classList.remove('cover');});
  }catch(error){
    if(token!==change)return;
    console.error(error);
    cancelLoading();
    if(walking){
      notify('Fri gång kunde inte starta. Öppnar 360°-vyn.');
      await visit(id,false);
    }else{
      notify('Vyn kunde inte laddas. Försök igen.');
      if(mode==='home')home();
    }
  }finally{
    clearTimeout(timer);
    if(nextCube)gl.deleteTexture(nextCube);
  }
}
function cycle(direction){
  const index=rooms.indexOf(shownRoom??current);
  visit(rooms[(index+direction+rooms.length)%rooms.length].id,mode==='walking');
}
rooms.forEach((room,i)=>{
  const button=document.createElement('button');
  button.type='button';button.className='room';button.dataset.id=room.id;
  const img=document.createElement('img');
  img.addEventListener('error',()=>setTimeout(()=>{img.src=img.src+'?retry=1';},650),{once:true});
  img.src='media/'+(portraits[room.id]||room.id)+'.webp';img.alt='';
  const label=document.createElement('strong');label.textContent=room.name;
  button.append(img,label);
  button.onclick=()=>visit(room.id,mode==='walking');
  nav.append(button);
});
element('open-rooms').onclick=()=>setPicker(true);
element('close-picker').onclick=()=>setPicker(false);
element('prev').onclick=()=>cycle(-1);
element('next').onclick=()=>cycle(1);
element('start-walk').hidden=!canWalk;
element('start-walk').onclick=()=>visit('mat',true);
start.onclick=()=>visit('mat');
element('mode').onclick=()=>visit(shownRoom.id,mode!=='walking',mode==='panorama');
element('cancel').onclick=cancelLoading;
element('reset').onclick=()=>{current=shownRoom;reset();};
element('light').onclick=async()=>{
  element('light').disabled=true;
  try{
    await walk.lighting(!day);day=!day;
    notify(day?'Dagsljus':'Låg sol');frameRequest();
  }catch{notify('Ljuset kunde inte laddas.');}
  finally{element('light').disabled=false;}
};
function pinch(){
  const [a,b]=contacts.values();
  return Math.hypot(a.x-b.x,a.y-b.y);
}
function bindCamera(surface){
  surface.addEventListener('pointerdown',event=>{
    if(event.button!==0||document.pointerLockElement===world)return;
    if(viewer.classList.contains('picking')){setPicker(false);return;}
    angularSpeed=riseSpeed=draggingDistance=0;
    contacts.set(event.pointerId,{x:event.clientX,y:event.clientY,time:event.timeStamp});
    if(contacts.size===2)previousPinch=pinch();
    surface.setPointerCapture(event.pointerId);
  });
  surface.addEventListener('pointermove',event=>{
    const point=contacts.get(event.pointerId);
    if(!point)return;
    const dx=event.clientX-point.x,dy=event.clientY-point.y;
    const dt=Math.max(.009,(event.timeStamp-point.time)/1000);
    draggingDistance+=Math.hypot(dx,dy);
    point.x=event.clientX;point.y=event.clientY;point.time=event.timeStamp;
    if(contacts.size===2){
      const size=pinch();
      if(previousPinch>5&&size>5)targetFov=clamp(targetFov*previousPinch/size,.51,1.4);
      previousPinch=size;
    }else{
      const k=1.12*fov/viewer.clientHeight;
      yaw-=dx*k;
      pitch=clamp(pitch+dy*k,-1.47,1.47);
      angularSpeed=clamp(-dx*k/dt,-2.5,2.5);
      riseSpeed=clamp(dy*k/dt,-1.8,1.8);
    }
    hint('');frameRequest();
  });
  function release(event){
    const point=contacts.get(event.pointerId);
    if(!point)return;
    if(event.timeStamp-point.time>70||event.type!=='pointerup')angularSpeed=riseSpeed=0;
    contacts.delete(event.pointerId);
    if(draggingDistance<6)viewer.classList.remove('quiet');
    frameRequest();
  }
  for(const action of ['pointerup','pointercancel','lostpointercapture'])surface.addEventListener(action,release);
  surface.addEventListener('wheel',event=>{
    if(event.ctrlKey)return;
    event.preventDefault();
    targetFov=clamp(targetFov+event.deltaY*(event.deltaMode===1?.028:.0008),.51,1.4);
    frameRequest();
  },{passive:false});
}
bindCamera(canvas);
bindCamera(world);
function exitGame(){
  if(document.pointerLockElement===world)document.exitPointerLock();
  viewer.classList.remove('quiet');
  stopInput();frameRequest();
}
element('game').onclick=async()=>{
  if(mode!=='walking'||!mouseLook)return;
  if(document.pointerLockElement===world){exitGame();return;}
  setPicker(false);
  try{await world.requestPointerLock();}
  catch{notify('Musstyrning är spärrad. Dra för att se dig omkring.');}
};
document.addEventListener('pointerlockchange',()=>{
  if(document.pointerLockElement===world&&mode==='walking'){
    viewer.classList.add('quiet');
    hint('');notify('W A S D för att gå · Esc för att lämna spelläget');
  }else{exitGame();notify('');}
});
document.addEventListener('mousemove',event=>{
  if(document.pointerLockElement!==world||mode!=='walking'||busy)return;
  const speed=.00165*fov;
  yaw+=event.movementX*speed;
  pitch=clamp(pitch-event.movementY*speed,-1.47,1.47);
  lookChanged=true;frameRequest();
});
function steer(event){
  if(event.pointerId!==padContact)return;
  const box=pad.getBoundingClientRect();
  const x=event.clientX-box.left-box.width/2,y=event.clientY-box.top-box.height/2;
  const length=Math.max(box.width*.34,Math.hypot(x,y));
  axesHeld.x=x/length;axesHeld.y=y/length;
  pad.firstElementChild.style.transform='translate('+axesHeld.x*box.width*.3+'px,'+axesHeld.y*box.height*.3+'px)';
  hint('');frameRequest();
}
pad.onpointerdown=event=>{
  padContact=event.pointerId;pad.setPointerCapture(padContact);steer(event);
};
pad.onpointermove=steer;
pad.onlostpointercapture=event=>{
  if(padContact===event.pointerId){
    padContact=null;axesHeld.x=axesHeld.y=0;pad.firstElementChild.style.transform='';frameRequest();
  }
};
addEventListener('keydown',event=>{
  if(event.ctrlKey||event.metaKey||event.altKey||guide.open)return;
  const code=event.code;
  if(code==='KeyM'&&!busy&&!event.repeat&&mode==='walking'){element('game').click();return;}
  if(document.pointerLockElement===world&&(code==='Escape'||code==='KeyH')){exitGame();return;}
  if(code==='Escape'){
    if(busy)cancelLoading();
    else if(!picker.hidden&&mode!=='home')setPicker(false);
    else if(viewer.classList.contains('quiet'))viewer.classList.remove('quiet');
    else if(mode!=='home')home();
    return;
  }
  if(busy)return;
  if(/^Digit[1-6]$/.test(code)){visit(rooms[Number(code[5])-1].id,mode==='walking');return;}
  if(mode==='home')return;
  if(code==='KeyH'&&!event.repeat){setPicker(false);viewer.classList.toggle('quiet');return;}
  if(code==='KeyR'){element('reset').click();return;}
  if(!inputCodes.includes(code)||!picker.hidden)return;
  event.preventDefault();
  if(code.startsWith('Key')&&mode!=='walking'){
    if(current.id!=='altan'&&canWalk&&!event.repeat)visit(current.id,true,true);
    return;
  }
  keys.add(code);hint('');frameRequest();
});
addEventListener('keyup',event=>keys.delete(event.code));
addEventListener('blur',stopInput);
document.addEventListener('visibilitychange',stopInput);
element('help').onclick=()=>{stopInput();guide.showModal();};
element('close-guide').onclick=element('understood').onclick=()=>guide.close();
element('full').hidden=!document.fullscreenEnabled;
element('full').onclick=async()=>{
  try{
    if(document.fullscreenElement)await document.exitFullscreen();
    else await viewer.requestFullscreen();
  }catch{notify('Helskärm är inte tillgänglig.');}
};
document.addEventListener('fullscreenchange',()=>{
  const full=Boolean(document.fullscreenElement);
  const button=element('full');
  button.querySelector('use').setAttribute('href',full?'#i-contract':'#i-expand');
  button.title=full?'Lämna helskärm':'Helskärm';button.setAttribute('aria-label',button.title);
});
element('share').onclick=async()=>{
  const url=new URL(location.href);
  if(mode==='walking')url.hash=shownRoom.id+'/3d';
  try{
    if(navigator.share){await navigator.share({title:'Hemma på Vidön',url:url.href});return;}
    await navigator.clipboard.writeText(url.href);
    notify('Länken är kopierad.');
  }catch(error){if(error.name!=='AbortError')notify('Kopiera länken från adressfältet.');}
};
document.querySelector('.brand').onclick=event=>{event.preventDefault();home();};
function navigate(){
  const [id,type]=location.hash.slice(1).split('/');
  if(fromId(id))visit(id,type==='3d');
  else home();
}
new ResizeObserver(()=>{
  if(!current)return;
  fov=targetFov=verticalFov();
  frameRequest();
}).observe(viewer);
world.addEventListener('webglcontextlost',event=>{
  event.preventDefault();walk=null;walkTask=null;day=false;
  delete world.dataset.ready;
  if(mode==='walking')visit(shownRoom.id);
});
canvas.addEventListener('webglcontextlost',event=>{
  event.preventDefault();
  if(mode==='panorama')visit(current.id);
});
canvas.addEventListener('webglcontextrestored',()=>{
  activeCube=null;prepare();
  if(mode==='still')visit(current.id);
});
addEventListener('hashchange',navigate);
navigate();

