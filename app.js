// Virtual Dress Try-On by Sreejith L. Browser-only live fitting.
import {extract} from './extract.js';
import {cutout} from './ai.js';
import {transparent,refine,computeAnchors} from './garment.js';
import {makeWarp} from './warp.js';
import {edit} from './editor.js';
// ---------------------------------------------------------------
// DOM references
// ---------------------------------------------------------------
const video = document.getElementById('camera-video');
const canvas = document.getElementById('camera-canvas');
const ctx = canvas.getContext('2d');

const stageSpinner = document.getElementById('stage-spinner');
const stageSpinnerLabel = document.getElementById('stage-spinner-label');


const cameraErrorBanner = document.getElementById('camera-error-banner');
const uploadErrorBanner = document.getElementById('upload-error-banner');
const poseWarningBanner = document.getElementById('pose-warning-banner');

const dropzone = document.getElementById('dropzone');
const dropzoneDefault = document.getElementById('dropzone-default');
const uploadSpinner = document.getElementById('upload-spinner');
const fileInput = document.getElementById('file-input');
const garmentStrip = document.getElementById('garment-strip');

const sizeSlider = document.getElementById('size-slider');
const flipCheckbox = document.getElementById('flip-checkbox');
const resetBtn = document.getElementById('reset-btn');
const snapshotBtn = document.getElementById('snapshot-btn');

// ---------------------------------------------------------------
// App state (the plain-JS equivalent of the React version's useState)
// ---------------------------------------------------------------
const state = {
  isCameraReady: false,
  isPoseLoading: true,
  garments: [], // { id, name, canvas, anchors, thumbnailUrl }
  activeGarmentId: null,
  manualOffset: { x: 0, y: 0 },
  manualScale: 1,
  isFlipped: false
};

let nextGarmentId = 1;
let smoothed = null; // exponentially-smoothed anchor triangle, for jitter-free tracking
let dragState = null;

function activeGarment() {
  return state.garments.find((g) => g.id === state.activeGarmentId) || null;
}

function lerpPoint(a, b, t) {
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
}

// ---------------------------------------------------------------
// Affine transform: solves rotation + scale + translation + shear in
// one matrix from three point correspondences. This is what lets the
// garment scale, rotate, and move as a single operation driven by
// where three body landmarks currently are.
//
// Canvas2D's ctx.transform(a, b, c, d, e, f) applies:
//   x' = a*x + c*y + e
//   y' = b*x + d*y + f
// so given three (x, y) -> (x', y') pairs, we solve two independent
// 3x3 linear systems (one for a/c/e, one for b/d/f).
// ---------------------------------------------------------------
function solve3x3(rows, b) {
  const m = rows.map((row, i) => [...row, b[i]]);
  for (let col = 0; col < 3; col++) {
    let pivot = col;
    for (let r = col + 1; r < 3; r++) {
      if (Math.abs(m[r][col]) > Math.abs(m[pivot][col])) pivot = r;
    }
    [m[col], m[pivot]] = [m[pivot], m[col]];
    if (Math.abs(m[col][col]) < 1e-9) return null; // degenerate/collinear points
    for (let r = 0; r < 3; r++) {
      if (r === col) continue;
      const factor = m[r][col] / m[col][col];
      for (let c = col; c <= 3; c++) m[r][c] -= factor * m[col][c];
    }
  }
  return [m[0][3] / m[0][0], m[1][3] / m[1][1], m[2][3] / m[2][2]];
}

function computeAffineMatrix(src, dst) {
  const rows = src.map((p) => [p.x, p.y, 1]);
  const solX = solve3x3(rows, dst.map((p) => p.x));
  const solY = solve3x3(rows, dst.map((p) => p.y));
  if (!solX || !solY) return null;
  const [a, c, e] = solX;
  const [b, d, f] = solY;
  return { a, b, c, d, e, f };
}

// ---------------------------------------------------------------
// Shared prep: decode the uploaded file and draw it onto a
// size-capped canvas before either cutout method touches it. This is
// the fix for the crash you hit - a modern phone photo can be 12-48
// megapixels, which explodes into 100+ MB of raw pixel data once
// decoded, multiplied by several copies during ML inference. Capping
// the working size keeps memory use trivial on any device, and
// doesn't meaningfully hurt quality since the garment is displayed at
// torso-size in the live view either way.
// ---------------------------------------------------------------
const MAX_DIMENSION = 1440;

async function loadDownscaledCanvas(file, maxDimension = MAX_DIMENSION) {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxDimension / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));

  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  c.getContext('2d', { willReadFrequently: true }).drawImage(bitmap, 0, 0, width, height);
  bitmap.close?.();
  return c;
}

// ---------------------------------------------------------------
const byId=id=>document.getElementById(id);
const posture=byId('posture');
const lengthSlider=byId('length'), widthSlider=byId('width');
const toggle=byId('camera-toggle'), manual=byId('manual');
const status=text=>{if(byId('live-state').textContent!==text)byId('live-state').textContent=text};
let session=0,starting=false,paused=false,lastSeen=0,missing=false;
let warp;
try{warp=makeWarp()}catch(error){console.warn('Using Canvas fitting',error)}

function stopCamera(){
  document.body.classList.remove('live');
  outline=1;ankleDistance=0;pendingJump=null;
  originalView=false;byId('compare').hidden=true;
  session++; starting=false;byId('start-button').disabled=false; state.isCameraReady=false;
  video.srcObject?.getTracks().forEach(t=>t.stop());
  video.srcObject=null;
  ctx.clearRect(0,0,canvas.width,canvas.height);
  stageSpinner.hidden=true;
  byId('start-live').hidden=false;
  smoothed=null;lastSeen=0;paused=false;missing=false;
  manual.textContent='Pause tracking';
  toggle.hidden=true;
  status('Camera off');
  updateControlsEnabled();
}
async function initCamera(){
  if(starting||state.isCameraReady)return;
  if(!poseLandmarker&&!posePending)posePending=initPose().finally(()=>posePending=null);
  const id=++session;
  starting=true;byId('start-button').disabled=true;toggle.hidden=false;toggle.textContent='Cancel';
  byId('start-live').hidden=true;
  stageSpinner.hidden=false;status('Waiting for camera permission…');
  hideBanner(cameraErrorBanner);
  try{
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } },
      audio: false
    });

    if(id!==session){stream.getTracks().forEach(t=>t.stop());return}
    video.srcObject=stream;
    stream.getVideoTracks()[0].onended=()=>{
      if(id===session){stopCamera();status('Camera disconnected. Start again to reconnect.')}
    };
    await video.play();
    if(id!==session)return;
    starting=false;state.isCameraReady=true;document.body.classList.add('live');
    if(innerWidth<=800)canvas.scrollIntoView({block:'center'});
    toggle.textContent='Stop camera';stageSpinner.hidden=true;
    updateControlsEnabled();
    startRenderLoop(id);
  }catch(error){
    if(id!==session)return;
    stopCamera();
    showBanner(cameraErrorBanner,error.name==='NotAllowedError'
      ?'Camera access is blocked. Allow camera access in this site’s settings and click Start camera.'
      :'No camera available. Check the connection and close any other app using the camera.');
  }
}
toggle.onclick=()=>starting||state.isCameraReady?stopCamera():initCamera();
byId('start-button').onclick=initCamera;
window.addEventListener('pagehide',stopCamera);
manual.onclick=()=>{
  paused=!paused;
  manual.textContent=paused?'Resume tracking':'Pause tracking';
  if(!paused)lastSeen=0;
};
const MEDIAPIPE_CDN_URL = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.0.1/+esm';
const WASM_URL = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.0.1/wasm';
const MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task';

let poseLandmarker = null;

let posePending;
async function initPose() {
  state.isPoseLoading=true;hideBanner(poseWarningBanner);
  try {
    const { PoseLandmarker, FilesetResolver } = await import(MEDIAPIPE_CDN_URL);
    const vision = await FilesetResolver.forVisionTasks(WASM_URL);

    async function create(delegate) {
      return PoseLandmarker.createFromOptions(vision, {
        baseOptions: { modelAssetPath: MODEL_URL, delegate },
        runningMode: 'VIDEO',
        numPoses: 1, outputSegmentationMasks:true
      });
    }

    try {
      poseLandmarker = await create('GPU');
    } catch {
      // Some devices/browsers don't support the WebGL delegate - fall
      // back to the CPU delegate rather than failing outright.
      poseLandmarker = await create('CPU');
    }

    state.isPoseLoading = false;

    updateControlsEnabled();
  } catch (err) {
    console.error(err);
    state.isPoseLoading = false;

    showBanner(poseWarningBanner, null, true);
  }
}

const bound=(x,min,max)=>Math.max(min,Math.min(max,x));
let outline=1, ankleDistance=0, pendingJump=null;
// Sample connected foreground runs across the upper body, ignoring detached arms.
function measureOutline(mask,a,b,w,h,span){
  if(!mask)return 1;
  const data=mask.getAsFloat32Array(),mw=mask.width,mh=mask.height;
  const center=Math.round((1-(a.x+b.x)/(2*w))*mw);
  const widths=[];
  for(const offset of [.03,.11,.2,.32]){
    const row=Math.round(((a.y+b.y)/2+offset*span)*mh/h)*mw;
    if(!(data[row+center]>.55))continue;
    let l=center,r=center;
    while(l>0&&data[row+l-1]>.55)l--;
    while(r<mw-1&&data[row+r+1]>.55)r++;
    const width=(r-l)*w/mw/span;
    if(l>0&&r<mw-1&&width>.78&&width<1.72)widths.push(width);
  }
  if(!widths.length)return 1;
  widths.sort((x,y)=>x-y);
  return bound(widths[Math.floor((widths.length-1)/2)]*.84,.89,1.13);
}
function track(points,now,w,h,mask){
  const raw=[11,12,23,24].map(i=>points?.[i]);
  if(raw.some(p=>!p||!Number.isFinite(p.x+p.y)||(p.visibility??1)<.48))return false;
  let [a,b,c,d]=raw.map(p=>({x:(1-p.x)*w,y:p.y*h}));
  if(a.x>b.x){[a,b]=[b,a];[c,d]=[d,c]}
  const span=Math.hypot(b.x-a.x,b.y-a.y);
  const height=(c.y+d.y-a.y-b.y)/2;
  if(span<.055*w||b.x-a.x<span*.65||d.x<=c.x||height<span*.5||height>span*3.2)return false;
  const target=[a,b,c,d];
  const dt=now-lastSeen;
  const fresh=!smoothed||!lastSeen||dt>400;
  if(!fresh){
    const old=Math.hypot(smoothed[1].x-smoothed[0].x,smoothed[1].y-smoothed[0].y);
    if((span>old*1.27||span<old*.76)&&(!pendingJump||Math.abs(span-pendingJump)>span*.1)){
      pendingJump=span;
      return false;
    }
  }
  pendingJump=null;
  const measured=measureOutline(mask,a,b,w,h,span);
  outline=fresh?measured:outline+.18*(measured-outline);
  const ankles=[points[27],points[28]].filter(p=>p&&p.visibility>.65&&p.y<1);
  const distance=ankles.length?Math.max(...ankles.map(p=>p.y*h))-(a.y+b.y)/2:0;
  ankleDistance=distance>height*1.75?distance:0;
  if(fresh)smoothed=target;
  else{
    const motion=Math.max(...target.map((p,i)=>Math.hypot(p.x-smoothed[i].x,p.y-smoothed[i].y)))/span;
    const blend=1-Math.exp(-dt/bound(100-motion*500,25,100));
    smoothed=target.map((p,i)=>lerpPoint(smoothed[i],p,blend));
  }
  lastSeen=now;return true;
}

function startRenderLoop(id){
  let previous=-1,detected=-Infinity;
  function frame(now){
    if(id!==session)return;
    requestAnimationFrame(frame);
    if(document.hidden||video.readyState<2)return;
    const w=video.videoWidth,h=video.videoHeight;
    if(!w||!h)return;
    const rect=canvas.parentElement.getBoundingClientRect();
    const ratio=rect.width/rect.height;
    const cw=Math.round(Math.min(w,h*ratio)),ch=Math.round(Math.min(h,w/ratio));
    if(!cw||!ch)return;
    if(canvas.width!==cw||canvas.height!==ch){
      canvas.width=cw;canvas.height=ch;
      ctx.imageSmoothingQuality='high';
    }
    if(!paused&&poseLandmarker&&video.currentTime!==previous&&now-detected>=32){
      previous=video.currentTime;detected=now;
      try{
        const result=poseLandmarker.detectForVideo(video,now);
        try{missing=!track(result.landmarks[0],now,w,h,result.segmentationMasks?.[0])}
        finally{result.segmentationMasks?.forEach(mask=>mask.close())}
      }catch(e){
        console.warn(e);poseLandmarker.close();poseLandmarker=null;
        showBanner(poseWarningBanner,null,true);updateControlsEnabled();
      }
    }
    const ox=(cw-w)/2,oy=(ch-h)/2;
    ctx.save();ctx.translate(cw,0);ctx.scale(-1,1);
    ctx.drawImage(video,ox,oy,w,h);ctx.restore();
    const lost=poseLandmarker&&!paused&&missing&&(!lastSeen||now-lastSeen>280);
    status(paused?'Tracking paused · drag to adjust':state.isPoseLoading?'Live · loading pose tracking…':
      !poseLandmarker?'Live · manual fit':lost?'Show both shoulders and hips':smoothed?'Live · tracking':'Live · looking for shoulders');
    const garment=activeGarment();
    if(garment){
      const body=smoothed?.map(p=>({x:p.x+ox,y:p.y+oy}))||
        [[.33,.26],[.67,.26],[.38,.65],[.62,.65]].map(([x,y])=>({x:x*cw,y:y*ch}));
      // Never leave a floating dress on an empty live feed.
      const visible=paused||(!state.isPoseLoading&&(!poseLandmarker||(!lost&&smoothed)));
      if(visible&&!originalView)drawGarment(body,garment);
      snapshotBtn.disabled=!visible||originalView;
    }
  }
  requestAnimationFrame(frame);
}

function drawGarment([a,b,c,d],garment){
  const s=garment.anchors;
  const span=Math.hypot(b.x-a.x,b.y-a.y);
  const angle=Math.atan2(b.y-a.y,b.x-a.x)+Number(posture.value)*Math.PI/180;
  const ux=Math.cos(angle),uy=Math.sin(angle);
  const dx=(c.x+d.x-a.x-b.x)/2,dy=(c.y+d.y-a.y-b.y)/2;
  const height=bound(dy*ux-dx*uy,.7*span,2.1*span);
  const scale=state.manualScale;
  const x=(a.x+b.x)/2+state.manualOffset.x*canvas.width+uy*span*(garment.pose?0:.085);
  const y=(a.y+b.y)/2+state.manualOffset.y*canvas.height-ux*span*(garment.pose?0:.085);
  const hipX=bound(dx*ux+dy*uy,-span*.58,span*.58)*scale;
  const hipY=(height+span*(garment.pose?0:.085))*scale;
  const fitWidth=Math.min(span*(garment.pose?1.01:1.055)*outline/s.shoulderWidth,span*(garment.pose?2.1:1.29)/s.torso);
  const fitLength=Math.min(hipY/scale/(s.hipY-s.y),fitWidth*1.2,
    (ankleDistance||height*2.95)/Math.max(1,s.hem-s.y));
  const sx=fitWidth*scale*Number(widthSlider.value)*(state.isFlipped?-1:1);
  const sy=fitLength*scale*Number(lengthSlider.value);
  const taper=bound(Math.hypot(d.x-c.x,d.y-c.y)/span/.74,.79,1.21);
  const params={origin:[x,y],axis:[ux,uy],scale:[sx,sy],hip:[hipX,hipY],seam:[s.center,s.y],taper};
  if(warp){
    try{if(warp(ctx,garment.canvas,params))return}catch(error){console.warn(error)}
    warp=null;
  }
  // Original three-point affine solver for devices without WebGL2.
  const src=[{x:s.center,y:s.y},{x:s.center+1,y:s.y},{x:s.center,y:s.y+hipY/sy}];
  const dst=[{x,y},{x:x+ux*sx,y:y+uy*sx},{x:x+ux*hipX-uy*hipY,y:y+uy*hipX+ux*hipY}];
  const m=computeAffineMatrix(src,dst);
  if(!m)return;
  ctx.save();ctx.setTransform(m.a,m.b,m.c,m.d,m.e,m.f);
  ctx.drawImage(garment.canvas,0,0);ctx.restore();
}
function toCanvasPoint(clientX, clientY) {
  const rect = canvas.getBoundingClientRect();
  const scaleX = canvas.width / rect.width;
  const scaleY = canvas.height / rect.height;
  return { x: (clientX - rect.left) * scaleX, y: (clientY - rect.top) * scaleY };
}

canvas.addEventListener('pointerdown', (e) => {
  if (!activeGarment() || !paused) return;
  canvas.setPointerCapture(e.pointerId);
  dragState = { start: toCanvasPoint(e.clientX, e.clientY), offset: { ...state.manualOffset } };
});
canvas.addEventListener('pointermove', (e) => {
  if (!dragState) return;
  const p = toCanvasPoint(e.clientX, e.clientY);
  state.manualOffset = {
    x: dragState.offset.x + (p.x - dragState.start.x)/canvas.width,
    y: dragState.offset.y + (p.y - dragState.start.y)/canvas.height
  };
});
function endDrag() {
  dragState = null;
}
canvas.addEventListener('pointerup', endDrag);
canvas.addEventListener('pointercancel', endDrag);

let uploads=Promise.resolve();
function installCutout(file,result,existing,original){
  const anchors=computeAnchors(result);
  if(file.pose)Object.assign(anchors,file.pose);
  const thumb=document.createElement('canvas');
  const factor=300/Math.max(result.width,result.height);
  thumb.width=Math.max(1,Math.round(result.width*factor));
  thumb.height=Math.max(1,Math.round(result.height*factor));
  thumb.getContext('2d').drawImage(result,0,0,thumb.width,thumb.height);
  const garment=existing||{id:nextGarmentId++,name:file.name};
  if(original)garment.original=original;
  Object.assign(garment,{pose:file.pose,canvas:result,anchors,thumbnailUrl:thumb.toDataURL()});
  if(!existing){
    state.garments.push(garment);
    setActiveGarment(garment.id);
  }else {renderGarmentStrip();updateControlsEnabled()}
  return garment;
}

async function photoAnchors(source){
  let detector;
  try{
    const {PoseLandmarker,FilesetResolver}=await import(MEDIAPIPE_CDN_URL);
    detector=await PoseLandmarker.createFromOptions(await FilesetResolver.forVisionTasks(WASM_URL),{
      baseOptions:{modelAssetPath:MODEL_URL,delegate:'CPU'},runningMode:'IMAGE',numPoses:1
    });
    const pts=detector.detect(source).landmarks[0];
    if(!pts)return;
    const [a,b,c,d]=[11,12,23,24].map(i=>pts[i]);
    const w=source.width,h=source.height;
    const span=Math.abs(b.x-a.x)*w,y=(a.y+b.y)*h/2,hipY=(c.y+d.y)*h/2;
    if(Math.min(a.visibility,b.visibility,c.visibility,d.visibility)<.48||span<w*.085||hipY-y<span*.7||hipY-y>span*2.3)return;
    const angle=Math.atan2((b.y-a.y)*h*Math.sign(b.x-a.x),span);
    if(Math.abs(angle)>.45)return;
    return {center:(a.x+b.x)*w/2,y,shoulderWidth:Math.hypot(span,(b.y-a.y)*h),hipY,angle};
  }catch(e){console.warn('Using cutout anchors',e)}
  finally{detector?.close()}
}

// Normalize the source shoulder line before applying the live shoulder angle.
function levelPhoto(image,pose){
  const out=document.createElement('canvas');
  out.width=image.width;out.height=image.height;
  const ctx=out.getContext('2d');
  ctx.translate(pose.center,pose.y);ctx.rotate(-pose.angle);
  ctx.drawImage(image,-pose.center,-pose.y);
  return out;
}
function handleFiles(files,sample=false){
  const batch=Array.from(files);
  const mode=sample?'worn':byId('mode').value;
  uploads=uploads.then(async()=>{
    const warnings=[];
    hideBanner(uploadErrorBanner);
    const progress=text=>uploadSpinner.querySelector('.spinner__label').textContent=text;
    for(const file of batch){
      setUploading(true);
      try{
        if(!['image/jpeg','image/png','image/jpg','image/webp'].includes(file.type))throw Error('Choose JPG, PNG or WebP.');
        if(file.size>16e6)throw Error('File exceeds 16 MB.');
        if(state.garments.length>=8)throw Error('Remove an item to make space.');
        let source=await loadDownscaledCanvas(file);
        let result,pose;
        if(mode!=='flat'){
          const parsed=await extract(source,progress);
          result=parsed.canvas;
          if(!result&&(mode==='worn'||parsed.wearer||(!transparent(source)&&await photoAnchors(source))))throw Error('No clear dress or top found. Try a front-facing photo with arms apart.');
          if(result&&(mode==='worn'||parsed.wearer)){
            progress('Finding shoulder seams…');
            pose=await photoAnchors(source);
            if(pose){
              result=levelPhoto(result,pose);
              source=levelPhoto(source,pose);
            }
          }
        }
        if(!result){
          if(transparent(source))result=source;
          else{
            progress('Removing the background…');
            result=refine(await cutout(source),source);
            if(!transparent(result))throw Error('Try a clearer garment photo.');
          }
        }
        installCutout({name:file.name,pose},result,null,source);
      }catch(e){warnings.push(file.name+' — '+e.message)}
    }
    setUploading(false);
    if(!warnings.length&&state.isCameraReady&&innerWidth<=800)byId('camera-canvas').scrollIntoView({block:'center'});
    if(warnings.length)showBanner(uploadErrorBanner,warnings.join(' '));
  });
  return uploads;
}

function setActiveGarment(id){
  originalView=false;
  byId('compare').textContent='Show original';
  const old=activeGarment();
  if(old)old.fit={offset:state.manualOffset,size:state.manualScale,width:widthSlider.value,length:lengthSlider.value,posture:posture.value,flip:state.isFlipped};
  state.activeGarmentId=id;
  const fit=activeGarment()?.fit;
  state.manualScale=fit?.size??1;sizeSlider.value=state.manualScale;
  state.manualOffset=fit?.offset??{x:0,y:0};
  posture.value=fit?.posture??0;
  lengthSlider.value=fit?.length??1;widthSlider.value=fit?.width??1;
  state.isFlipped=flipCheckbox.checked=fit?.flip??false;
  renderGarmentStrip();updateControlsEnabled();
}
byId('remove').onclick=()=>{
  state.garments=state.garments.filter(o=>o!==activeGarment());
  setActiveGarment(state.garments.at(-1)?.id??null);
};
function renderGarmentStrip() {
  const n=state.garments.length;byId('closet').hidden=!n;
  byId('count').textContent=n+(n===1?' item':' items');
  byId('tip').hidden=!!n;
  byId('selected').hidden=!n;
  byId('item-name').textContent=activeGarment()?.name||'';
  garmentStrip.innerHTML = '';
  for (const g of state.garments) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'garment-thumb' + (g.id === state.activeGarmentId ? ' garment-thumb--active' : '');
    btn.title = g.name;
    btn.addEventListener('click', () => setActiveGarment(g.id));
    const img = document.createElement('img');
    img.src = g.thumbnailUrl;
    img.alt = g.name;
    btn.appendChild(img);
    garmentStrip.appendChild(btn);
  }
}

dropzone.addEventListener('click', () => fileInput.click());
dropzone.addEventListener('keydown', (e) => {
  if (e.key === 'Enter'||e.key===' ') {e.preventDefault(); fileInput.click();}
});
dropzone.addEventListener('dragover', (e) => {
  e.preventDefault();
  dropzone.classList.add('dropzone--active');
});
dropzone.addEventListener('dragleave', () => dropzone.classList.remove('dropzone--active'));
document.addEventListener('dragover',e=>e.preventDefault());
document.addEventListener('drop', (e) => {
  e.preventDefault();
  dropzone.classList.remove('dropzone--active');
  if (e.dataTransfer.files?.length) handleFiles(e.dataTransfer.files);
});
fileInput.addEventListener('change', (e) => {
  if (e.target.files?.length) handleFiles(e.target.files);
  fileInput.value = '';
});

// ---------------------------------------------------------------
// Fit controls
// ---------------------------------------------------------------
sizeSlider.addEventListener('input', (e) => {
  state.manualScale = parseFloat(e.target.value);
});
flipCheckbox.addEventListener('change', (e) => {
  state.isFlipped = e.target.checked;
});
resetBtn.addEventListener('click', () => {
  state.manualOffset = { x: 0, y: 0 };
  state.manualScale = 1;
  sizeSlider.value=widthSlider.value=lengthSlider.value='1';posture.value=0;
  state.isFlipped=flipCheckbox.checked=false;
  percentages();
});

snapshotBtn.onclick=()=>canvas.toBlob(blob=>{
  if(!blob)return;
  const link=document.createElement('a');
  link.download='try-on-'+Date.now()+'.png';
  link.href=URL.createObjectURL(blob);link.click();
  setTimeout(()=>URL.revokeObjectURL(link.href),10000);
});
function updateControlsEnabled() {
  const has = !!activeGarment();
  byId('setting-hint').hidden=has;byId('edit').disabled=!has||!!activeGarment()?.refining;
  byId('refit').disabled=!has;
  byId('compare').hidden=!has||!state.isCameraReady;
  for(const b of byId('arrows').children)b.disabled=!has;
  percentages();
  sizeSlider.disabled = !has;
  flipCheckbox.disabled = !has;
  resetBtn.disabled = !has;
  posture.disabled=lengthSlider.disabled=widthSlider.disabled=byId('remove').disabled=!has;
  manual.disabled=!has||!state.isCameraReady||!poseLandmarker;
  snapshotBtn.disabled=!has||!state.isCameraReady;
}

// ---------------------------------------------------------------
// Small UI helpers
// ---------------------------------------------------------------
function showBanner(el, message, keepDefaultText = false) {
  if (!keepDefaultText) el.textContent = message;
  el.hidden = false;
}
function hideBanner(el) {
  el.hidden = true;
}
function setUploading(isUploading, isFirstModelLoad = false) {
  dropzoneDefault.hidden = isUploading;
  uploadSpinner.hidden = !isUploading;
  const label = uploadSpinner.querySelector('.spinner__label');
  if (label && isUploading) {
    label.textContent = isFirstModelLoad
      ? 'Downloading segmentation model (one-time)…'
      : 'Analyzing image…';
  }
}

let originalView=false;
posture.oninput=percentages;
function percentages(){
  posture.nextElementSibling.textContent=posture.value+'°';
  for(const s of [sizeSlider,lengthSlider,widthSlider]){
    s.nextElementSibling.textContent=Math.round(s.value*100)+'%';
  }
}
for(const s of [sizeSlider,lengthSlider,widthSlider])s.addEventListener('input',percentages);
byId('edit').onclick=()=>{
  const item=activeGarment();
  byId("settings").close();edit(item,out=>installCutout(item,out,item));
};
byId('compare').onclick=()=>{
  originalView=!originalView;
  byId('compare').textContent=originalView?'Show garment':'Show original';
};
byId('refit').onclick=()=>{
  resetBtn.click();paused=false;lastSeen=0;smoothed=null;
  manual.textContent='Pause tracking';
  originalView=false;byId('compare').textContent='Show original';
};
for(const [dir,label,x,y] of [['←','left',-1,0],['↑','up',0,-1],['↓','down',0,1],['→','right',1,0]]){
  const b=document.createElement('button');
  b.textContent=dir;b.setAttribute('aria-label','Move '+label);b.disabled=true;
  b.onclick=()=>{state.manualOffset.x+=x*.005;state.manualOffset.y+=y*.005};
  byId('arrows').append(b);
}
const looks=[['scarlet','Scarlet poplin'],['polo','Midnight knit'],['linen','Butter linen']];
let slide=0;
function showLook(i){
  slide=(i+looks.length)%looks.length;
  const [file,name]=looks[slide];
  byId('cover').src=file+'.webp';byId('cover').alt=name;
  byId('look').textContent=name;byId('look-number').textContent='Look 0'+(slide+1)+' / 03';
}
byId('next').onclick=()=>showLook(slide+1);
byId('prev').onclick=()=>showLook(slide-1);
for(const b of document.querySelectorAll('[data-look]'))b.onclick=async()=>{
  showLook(Number(b.dataset.look));
  const [file,name]=looks[slide];
  const cached=state.garments.find(g=>g.name===name);
  if(cached){setActiveGarment(cached.id);return}
  b.disabled=true;
  try{
    const res=await fetch(file+'.webp');
    if(!res.ok)throw Error('Sample unavailable.');
    await handleFiles([new File([await res.blob()],name,{type:'image/webp'})],true);
  }catch(e){showBanner(uploadErrorBanner,e.message)}
  finally{b.disabled=false}
};
byId('preferences').onclick=()=>byId('settings').showModal();
byId('done').onclick=()=>byId('settings').close();
byId('help').onclick=()=>byId('guide').showModal();
stopCamera();
renderGarmentStrip();

