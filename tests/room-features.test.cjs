const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const C=require('../room_core.js');
const concave=[{x:10,y:10},{x:30,y:10},{x:30,y:20},{x:20,y:20},{x:20,y:30},{x:10,y:30}];
const second=[{x:40,y:10},{x:45,y:10},{x:45,y:15},{x:40,y:15}];
const check=(status='Pending',note='')=>({id:'c1',text:'ตรวจ Sleeve',status,assignee:'MEP',dueDate:'2026-12-05',note,evidence:''});
function editorContext(setup) {
  const context=vm.createContext({console,URLSearchParams,URL,Set,Map,Blob,Date,JSON,Number,Math,Promise,
    document:{addEventListener(){},querySelector(){return null;}},window:{location:{search:'',href:'http://localhost/'}},
    location:{search:''},localStorage:{getItem(){return null;}},sessionStorage:{getItem(){return null;}}});
  if(typeof setup==='function')setup(context);
  const html=fs.readFileSync('index.html','utf8');
  for(const m of html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi))if(m[1].trim())vm.runInContext(m[1],context);
  return context;
}
test('concave and multipart geometry retain actual outline and shared bounding box',()=>{
  assert.deepEqual(C.polygons([concave,second]),[concave,second]);
  assert.deepEqual(C.bounds([concave,second]),{x:10,y:10,w:35,h:20});
  assert.equal(C.parts({x:1,y:2,w:3,h:4}).length,1);
});
test('invalid geometry is rejected, including bow-ties, duplicate points and off-page coordinates',()=>{
  for(const p of [[],[{x:0,y:0},{x:10,y:10},{x:0,y:10},{x:10,y:0}],
    [{x:0,y:0},{x:0,y:0},{x:10,y:10}], [{x:-1,y:0},{x:10,y:0},{x:10,y:10}],
    [{x:0,y:0},{x:10,y:0},{x:20,y:0}]])assert.throws(()=>C.ring(p));
});
test('move and resize transform every part while preserving the notch',()=>{
  const moved=C.transform([concave,second],C.bounds([concave,second]),{x:20,y:20,w:70,h:40});
  assert.deepEqual(moved[0][3],{x:40,y:40});assert.deepEqual(C.bounds(moved),{x:20,y:20,w:70,h:40});
  assert.throws(()=>C.transform([concave],C.bounds([concave]),{x:90,y:90,w:30,h:30}));
});
test('legacy empty feature columns and populated Sheets JSON round-trip',()=>{
  assert.deepEqual(C.unpack([]),C.extras({}));
  const e=C.extras({polygons:[concave,second],checkItems:[check('Passed','ตรวจโมเดลรอบ 2 แล้ว')],review:{source:'ai',status:'verified',leaderPoint:{x:15,y:15}},schedule:{assignee:'บี (MEP)',startDate:'2026-12-01',dueDate:'2026-12-05',progress:60,discipline:'MEP'}});
  assert.deepEqual(C.unpack(Array(21).fill('').concat(C.pack(e))),e);
  assert.throws(()=>C.unpack(Array(21).fill('').concat(['broken'])));
});
test('inspection completion requires evidence and verified AI geometry',()=>{
  assert.equal(C.canClear(C.extras({})),false);
  assert.throws(()=>C.items([check('Passed')]));assert.throws(()=>C.items([check('NA')]));
  assert.throws(()=>C.items([{...check(),dueDate:'2026-02-30'}]));
  const e=C.extras({checkItems:[check('Passed','ตรวจแล้ว')],review:{source:'ai',status:'unreviewed'}});
  assert.equal(C.canClear(e),false);e.review.status='verified';assert.equal(C.status(e),'Cleared');
  e.checkItems[0].status='Issue';assert.equal(C.status(e),'Hold');
  assert.equal(C.safeUrl('javascript:alert(1)'), '');assert.equal(C.safeUrl('https://example.com/evidence'),'https://example.com/evidence');
});
test('oversized spreadsheet cells fail before persistence',()=>{
  assert.throws(()=>C.pack({checkItems:Array.from({length:30},(_,i)=>({...check(),id:String(i),note:'ก'.repeat(4000)}))}));
});
test('legacy normalization retains notes and status; polygon normalization derives its bounds',()=>{
  const ctx=editorContext();
  const result=vm.runInContext(`normalizeFloors([{id:'f',rooms:[{id:'r',name:'เดิม',status:'Cleared',checklist:'บันทึกเดิม',x:1,y:2,w:3,h:4}]}])`,ctx);
  assert.equal(result[0].rooms[0].status,'Cleared');assert.equal(result[0].rooms[0].checklist,'บันทึกเดิม');
  ctx.testPolygon=concave;
  assert.equal(vm.runInContext(`normalizeFloors([{rooms:[{polygons:[testPolygon]}]}])[0].rooms[0].w`,ctx),20);
});
test('AI parser accepts old JSON, rejects missing bounds and cannot fabricate inspection evidence',()=>{
  const ctx=editorContext();ctx.aiInput=JSON.stringify({rooms:[{name:'ห้อง',x:10,y:10,w:20,h:20,status:'Cleared',checkItems:[check('Passed','AI claimed success')],review:{source:'ai',status:'verified'}}]});
  const r=vm.runInContext('parseRoomsFromAiText(aiInput)[0]',ctx);
  assert.equal(r.status,'Pending');assert.equal(r.review.status,'unreviewed');assert.equal(r.checkItems[0].status,'Pending');assert.equal(r.checkItems[0].note,'');
  assert.throws(()=>vm.runInContext(`parseRoomsFromAiText('{"rooms":[{"name":"ไม่มีพิกัด"}]}')`,ctx));
});
test('AI cancellation and selective acceptance preserve existing rooms and floor identity',()=>{
  const ctx=editorContext();const fake={classList:{add(){},remove(){}},style:{},checked:true,textContent:'',focus(){},isConnected:false};
  ctx.document.getElementById=()=>fake;
  vm.runInContext(`renderAll=()=>{};scheduleAutoSave=()=>{};showToast=()=>{};
    floors=[{id:'f',rooms:[{id:'old'}]}];activeFloorId='f';activeProjectId='p';activeBuildingId='b';
    aiReviewState={floorId:'f',projectId:'p',buildingId:'b',snapshot:JSON.stringify(floors[0].rooms),image:'data:image/png;base64,x',replaceMode:false,included:new Set([0]),rooms:[{id:'accept',review:{status:'verified'}},{id:'skip',review:{status:'unreviewed'}}]};`,ctx);
  vm.runInContext('commitAiReview()',ctx);
  assert.equal(vm.runInContext("floors[0].rooms.map(r=>r.id).join(',')",ctx),'old,accept');
  vm.runInContext(`aiReviewState={};closeAiReview()`,ctx);
  assert.equal(vm.runInContext('floors[0].rooms.length',ctx),2);
});
test('AI import rejects changed targets and unacknowledged replacements',()=>{
  const ctx=editorContext();const fake={classList:{add(){},remove(){}},style:{},checked:false,textContent:''};ctx.document.getElementById=()=>fake;
  vm.runInContext(`floors=[{id:'f',rooms:[{id:'old'}]}];activeProjectId='p';activeBuildingId='b';
    aiReviewState={floorId:'f',projectId:'p',buildingId:'b',snapshot:'[]',image:'img',replaceMode:true,included:new Set([0]),rooms:[{id:'new',review:{status:'verified'}}]};commitAiReview();`,ctx);
  assert.match(fake.textContent,/ข้อมูลชั้นเปลี่ยน/);
  vm.runInContext('aiReviewState.snapshot=JSON.stringify(floors[0].rooms);commitAiReview()',ctx);
  assert.match(fake.textContent,/รับทราบ/);assert.equal(vm.runInContext('floors[0].rooms[0].id',ctx),'old');
});
test('boundary edits reopen inspection checks and invalidate AI verification without discarding evidence',()=>{
  const ctx=editorContext();ctx.boundaryRoom={status:'Cleared',review:{source:'ai',status:'verified'},checkItems:[check('Passed','ตรวจแล้ว')]};
  vm.runInContext('invalidateRoomReview(boundaryRoom)',ctx);
  assert.equal(ctx.boundaryRoom.status,'Pending');assert.equal(ctx.boundaryRoom.review.status,'unreviewed');
  assert.equal(ctx.boundaryRoom.checkItems[0].status,'Pending');assert.equal(ctx.boundaryRoom.checkItems[0].note,'ตรวจแล้ว');
});

class Sheet {
  constructor(rows){this.rows=rows;this.cols=Math.max(...rows.map(r=>r.length));}
  getLastRow(){return this.rows.length;}getMaxColumns(){return this.cols;}
  insertColumnsAfter(n,count){this.cols+=count;return this;}
  getRange(row,col,n=1,m=1){const self=this;return {
    getValue(){return self.rows[row-1]?.[col-1] || '';},
    getValues(){return Array.from({length:n},(_,i)=>Array.from({length:m},(_,j)=>self.rows[row+i-1]?.[col+j-1] ?? ''));},
    setValues(values){assert.ok(values.every(r=>r.length===m));values.forEach((r,i)=>{self.rows[row+i-1] ||= [];r.forEach((v,j)=>self.rows[row+i-1][col+j-1]=v);});return this;},
    setValue(v){self.rows[row-1] ||= [];self.rows[row-1][col-1]=v;return this;},
    clearContent(){for(let i=0;i<n;i++)for(let j=0;j<m;j++)if(self.rows[row+i-1])self.rows[row+i-1][col+j-1]='';return this;},
    setFontWeight(){return this;},setBackground(){return this;},setFontColor(){return this;}
  };}
}
function backendContext(){
  const ctx=vm.createContext({console,RoomCore:C,SpreadsheetApp:{flush(){}},LockService:{getScriptLock(){return {tryLock(){return true;},releaseLock(){}};}}});
  vm.runInContext(fs.readFileSync('รหัส.js','utf8'),ctx);return ctx;
}
test('schema append preserves the existing Zone and room cells, and rejects conflicting headers',()=>{
  const ctx=backendContext();ctx.sheet=new Sheet([Array.from({length:21},(_,i)=>i===0?'RoomID':i===20?'Zone':''),['r','unchanged']]);
  vm.runInContext('ensureRoomsZoneColumn_(sheet);ensureRoomFeatureColumns_(sheet)',ctx);
  assert.equal(ctx.sheet.rows[0][20],'Zone');assert.equal(ctx.sheet.rows[1][1],'unchanged');assert.equal(ctx.sheet.rows[0][23],'ReviewJSON');assert.equal(ctx.sheet.rows[0][24],'ScheduleJSON');
  ctx.sheet.rows[0][22]='UserColumn';assert.throws(()=>vm.runInContext('ensureRoomFeatureColumns_(sheet)',ctx));
});
test('actual backend save/load/export preserves polygons, checks and other buildings',()=>{
  const ctx=backendContext();
  const headers=vm.runInContext('({p:HEADERS_PROJECTS,b:HEADERS_BUILDINGS,f:HEADERS_FLOORS,r:HEADERS_ROOMS})',ctx);
  const old=Array(24).fill('');old[0]='other-room';old[1]='p';old[2]='other-building';old[21]=JSON.stringify([second]);
  ctx.sheets={projectsSheet:new Sheet([headers.p,['p','P','Project','','Active','','','','',1]]),buildingsSheet:new Sheet([headers.b,['b','p','B','Building',1,'','','',1]]),floorsSheet:new Sheet([headers.f]),roomsSheet:new Sheet([headers.r,old])};
  vm.runInContext(`getTargetSpreadsheet_=()=>({getUrl:()=>''});getTargetDriveFolder_=()=>({getUrl:()=>''});ensureDatabaseSheets_=()=>sheets;assertEditorAccess_=()=>{};getSafeUserEmail_=()=>'';isEditorAuthConfigured_=()=>false;`,ctx);
  ctx.payload={projectId:'p',buildingId:'b',floors:[{id:'f',name:'ชั้น 2',rooms:[{id:'r',code:'R1',name:'ห้อง',x:10,y:10,w:35,h:20,polygons:[concave,second],checkItems:[check('Issue','แก้ Sleeve')],review:{source:'ai',status:'verified'},status:'Hold',checklist:'เดิม'}]}]};
  ctx.payload.floors[0].scale = C.floorScale({widthM:40,aspect:2,p1:{x:0,y:0},p2:{x:25,y:0},refMeters:10,ortho:true});
  ctx.payload.floors[0].rooms[0].area = {manualSqm:12.34};
  assert.equal(vm.runInContext('saveBuildingWorkspace(payload).ok',ctx),true);
  assert.equal(ctx.sheets.roomsSheet.rows[1][0],'other-room');
  const loaded=vm.runInContext("loadBuildingWorkspace('p','b').floors[0].rooms[0]",ctx);
  assert.equal(loaded.polygons.length,2);assert.equal(loaded.checkItems[0].assignee,'MEP');assert.equal(loaded.checklist,'เดิม');
  const exported=vm.runInContext("exportProjectRooms('p').rows.find(r=>r.code==='R1')",ctx);assert.equal(exported.checkItems[0].status,'Issue');assert.equal(exported.polygons.length,2);
  assert.deepEqual(loaded.area,{manualSqm:12.34});
  assert.deepEqual(exported.area,loaded.area);
  assert.deepEqual(exported.scale,ctx.payload.floors[0].scale);
  assert.deepEqual(vm.runInContext("loadBuildingWorkspace('p','b').floors[0].scale",ctx),exported.scale);
  delete ctx.payload.floors[0].scale;
  delete ctx.payload.floors[0].rooms[0].area;
  assert.equal(vm.runInContext('saveBuildingWorkspace(payload).ok',ctx),true);
  assert.equal(JSON.parse(ctx.sheets.roomsSheet.rows[2][25]).manualSqm,12.34);
  assert.equal(JSON.parse(ctx.sheets.floorsSheet.rows[1][9]).widthM,40);
  ctx.payload.floors[0].scale='';
  ctx.payload.floors[0].rooms[0].area={};
  assert.equal(vm.runInContext('saveBuildingWorkspace(payload).ok',ctx),true);
  const reset=vm.runInContext("loadBuildingWorkspace('p','b').floors[0]",ctx);
  assert.equal(reset.scale,null);
  assert.equal(reset.rooms[0].area.manualSqm,null);
  const saved=JSON.stringify(ctx.sheets.floorsSheet.rows);ctx.payload.floors[0].rooms[0].polygons=[[{x:-1,y:0},{x:0,y:1},{x:2,y:2}]];
  assert.throws(()=>vm.runInContext('saveBuildingWorkspace(payload)',ctx));assert.equal(JSON.stringify(ctx.sheets.floorsSheet.rows),saved);
});
test('calibration uses the original image aspect on both axes and rejects invalid references',()=>{
  const p={x:0,y:0};
  for(const [q,ref] of [[{x:30,y:0},12],[{x:0,y:80},16],[{x:30,y:80},20]]) {
    assert.equal(C.computeScaleFromPoints(p,q,ref,2),40);
  }
  assert.equal(C.floorScale(''),null);
  for(const v of [NaN,Infinity,0,-1]) {
    assert.throws(()=>C.computeScaleFromPoints(p,{x:1,y:1},v,2));
    assert.throws(()=>C.floorScale({widthM:1,aspect:v}));
  }
  assert.throws(()=>C.computeScaleFromPoints(p,p,3,2));
  assert.throws(()=>C.floorScale({widthM:1,aspect:1,p1:p,p2:{x:101,y:0},refMeters:1}));
});
test('floor column migration is idempotent and refuses to overwrite foreign headers',()=>{
  const ctx=backendContext(), data=['f','p','b','F1','Floor',1,'drive','date','by'];
  ctx.sheet=new Sheet([Array(9).fill('header'),data.slice()]);
  for(let i=0;i<2;i++)vm.runInContext('ensureFloorScaleColumn_(sheet)',ctx);
  assert.equal(ctx.sheet.rows[0][9],'ScaleJSON');
  assert.deepEqual(ctx.sheet.rows[1],data);
  ctx.sheet.rows[0][9]='Survey';
  assert.throws(()=>vm.runInContext('ensureFloorScaleColumn_(sheet)',ctx));
  ctx.sheet=new Sheet([Array(25).fill(''),['r','preserved']]);
  vm.runInContext('ensureRoomFeatureColumns_(sheet)',ctx);
  assert.equal(ctx.sheet.rows[0][25],'AreaJSON');
  ctx.sheet.rows[0][25]='Custom';
  assert.throws(()=>vm.runInContext('ensureRoomFeatureColumns_(sheet)',ctx));
  for(let n=21;n<=25;n++)assert.deepEqual(C.unpack(Array(n).fill('')).area,{manualSqm:null});
});
test('real units, manual override, missing scales and malformed boundaries',()=>{
  const room={x:15,y:25,w:20,h:30}, scale={widthM:40,aspect:2};
  assert.deepEqual(C.roomMetrics(room,scale),{calcAreaSqm:48,areaSqm:48,perimeterM:28,widthM:8,heightM:6,isManual:false});
  room.area={manualSqm:15.678};
  assert.equal(C.roomMetrics(room,scale).areaSqm,15.68);
  assert.equal(C.roomMetrics(room,scale).calcAreaSqm,48);
  assert.equal(C.roomMetrics(room,null).areaSqm,15.68);
  assert.equal(C.roomMetrics(room,null).perimeterM,null);
  for(const bad of [[],[{}],[{x:1,y:1},{x:NaN,y:2},{x:3,y:3}]]) {
    assert.equal(C.roomMetrics({polygons:[bad]},scale).areaSqm,null);
  }
  for(const v of [NaN,Infinity,-1,0])assert.equal(C.areaMeta({manualSqm:v}).manualSqm,null);
  assert.equal(C.roomMetrics({polygons:[concave]},{widthM:100,aspect:1}).areaSqm,300);
  const circle=C.roomMetrics({polygons:[C.makeEllipseRing(50,50,10,10,24)]},{widthM:100,aspect:1});
  assert.ok(Math.abs(circle.calcAreaSqm-1200*Math.sin(Math.PI/12))<0.03);
  assert.ok(Math.abs(circle.perimeterM-480*Math.sin(Math.PI/24))<0.02);
});
test('multipart union measures exposed exterior once for overlap, contact, duplicate, containment and enclosed void',()=>{
  const rect=(x,y,w,h)=>C.parts({x,y,w,h})[0];
  function measure(polygons,area,perimeter) {
    const m=C.roomMetrics({polygons},{widthM:100,aspect:1});
    assert.ok(Math.abs(m.calcAreaSqm-area)<1e-7);
    assert.ok(Math.abs(m.perimeterM-perimeter)<1e-7);
  }
  const a=rect(0,0,10,10);
  measure([a,rect(5,0,10,10)],150,50);
  measure([a,rect(10,0,10,10)],200,60);
  measure([a,rect(20,0,10,10)],200,80);
  measure([a,a.slice().reverse(),rect(2,2,3,3)],100,40);
  measure([a,rect(10,10,4,4)],116,56);
  measure([rect(0,0,10,2),rect(0,8,10,2),rect(0,2,2,6),rect(8,2,2,6)],64,40);
  const tri=[{x:0,y:0},{x:10,y:0},{x:0,y:10}];
  // Walk (0,0) → (10,0) → (8,2) → (8,8) → (2,8) → (0,10) → (0,0).
  measure([tri,rect(2,2,6,6)],68,10+6+6+10+2*Math.hypot(2,2));
});
test('ortho snapping locks horizontal or vertical based on canvas aspect ratio',()=>{
  assert.deepEqual(C.snapOrtho({x:20,y:20},{x:35,y:23},1.5),{x:35,y:20});
  assert.deepEqual(C.snapOrtho({x:20,y:20},{x:22,y:35},1.5),{x:20,y:35});
  assert.throws(()=>C.snapOrtho({x:20,y:20},{x:105,y:20},1));
});
test('vertex insertion and removal update polygons while guarding minimum 3 vertices',()=>{
  const rect=[[{x:10,y:10},{x:30,y:10},{x:30,y:30},{x:10,y:30}]];
  const added=C.insertVertex(rect,0,0,{x:20,y:8});
  assert.equal(added[0].length,5);
  assert.deepEqual(added[0][1],{x:20,y:8});
  const trimmed=C.removeVertex(added,0,1);
  assert.equal(trimmed[0].length,4);
  const tri=[[{x:10,y:10},{x:30,y:10},{x:20,y:30}]];
  assert.throws(()=>C.removeVertex(tri,0,0),/3/);
});
test('circle and ellipse generator creates valid non-intersecting closed polygon ring',()=>{
  const ring=C.makeEllipseRing(50,50,10,8,24);
  assert.equal(ring.length,24);
  const b=C.bounds([ring]);
  assert.equal(b.x,40);assert.equal(b.y,42);assert.equal(b.w,20);assert.equal(b.h,16);
  assert.throws(()=>C.makeEllipseRing(50,50,0.1,0.1,24));
});
test('schedule normalization clamps dueDate >= startDate, validates ISO dates, and preserves the four original feature columns before AreaJSON',()=>{
  const norm=C.schedule({assignee:' เอ ',startDate:'2026-12-10',dueDate:'2026-12-03',progress:150,discipline:' CORE '});
  assert.deepEqual(norm,{assignee:'เอ',startDate:'2026-12-10',dueDate:'2026-12-10',progress:100,discipline:'CORE'});
  assert.throws(()=>C.schedule({startDate:'2026-02-30'}));
  const packed=C.pack({schedule:norm});
  assert.deepEqual(JSON.parse(packed[3]),norm);
  assert.deepEqual(JSON.parse(packed[4]),{manualSqm:null});
  assert.equal(packed.length,5);
  assert.deepEqual(C.unpack(Array(24).fill('')).schedule,{assignee:'',startDate:'',dueDate:'',progress:null,discipline:''});
});
test('saveBuildingSchedule updates ScheduleJSON & status safely without altering geometry or other buildings',()=>{
  const ctx=backendContext();
  const headers=vm.runInContext('({p:HEADERS_PROJECTS,b:HEADERS_BUILDINGS,f:HEADERS_FLOORS,r:HEADERS_ROOMS})',ctx);
  const otherRow=Array(25).fill('');otherRow[0]='other-room';otherRow[1]='p';otherRow[2]='other-building';otherRow[21]=JSON.stringify([second]);
  const targetRow=Array(25).fill('');targetRow[0]='r1';targetRow[1]='p';targetRow[2]='b';targetRow[3]='f';targetRow[7]='R1';targetRow[16]='Pending';targetRow[21]=JSON.stringify([concave]);targetRow[22]=JSON.stringify([check('Pending','')]);
  ctx.sheets={projectsSheet:new Sheet([headers.p,['p','P','Project','','Active','','','','',1]]),buildingsSheet:new Sheet([headers.b,['b','p','B','Building',1,'','2026-12-01T00:00:00Z','',1]]),floorsSheet:new Sheet([headers.f]),roomsSheet:new Sheet([headers.r,otherRow,targetRow])};
  vm.runInContext(`getTargetSpreadsheet_=()=>({getUrl:()=>''});getTargetDriveFolder_=()=>({getUrl:()=>''});ensureDatabaseSheets_=()=>sheets;assertEditorAccess_=(code)=>{if(code==='bad')throw new Error('AUTH_REQUIRED');};getSafeUserEmail_=()=>'bim@test';`,ctx);
  assert.throws(()=>vm.runInContext("saveBuildingSchedule({projectId:'p',buildingId:'b',editorPasscode:'bad',updates:[]})",ctx),/AUTH_REQUIRED/);
  assert.throws(()=>vm.runInContext("saveBuildingSchedule({projectId:'p',buildingId:'b',updates:[{roomId:'r1',status:'Cleared',schedule:{startDate:'2026-12-01',dueDate:'2026-12-05'}}]})",ctx),/รายการตรวจ/);
  const conflictRes=vm.runInContext("saveBuildingSchedule({projectId:'p',buildingId:'b',expectedUpdatedAt:'stale-ts',updates:[{roomId:'r1',status:'In Progress',schedule:{assignee:'บี (MEP)',startDate:'2026-12-02',dueDate:'2026-12-06',progress:50}}]})",ctx);
  assert.equal(conflictRes.conflict,true);
  const okRes=vm.runInContext("saveBuildingSchedule({projectId:'p',buildingId:'b',expectedUpdatedAt:'2026-12-01T00:00:00Z',updates:[{roomId:'r1',status:'In Progress',schedule:{assignee:'บี (MEP)',startDate:'2026-12-02',dueDate:'2026-12-06',progress:50}}]})",ctx);
  assert.equal(okRes.ok,true);
  assert.equal(okRes.updatedCount,1);
  assert.equal(ctx.sheets.roomsSheet.rows[1][0],'other-room');
  assert.equal(ctx.sheets.roomsSheet.rows[1][24],'');
  assert.equal(ctx.sheets.roomsSheet.rows[2][16],'In Progress');
  assert.equal(ctx.sheets.roomsSheet.rows[2][21],JSON.stringify([concave]));
  assert.deepEqual(JSON.parse(ctx.sheets.roomsSheet.rows[2][24]),{assignee:'บี (MEP)',startDate:'2026-12-02',dueDate:'2026-12-06',progress:50,discipline:''});
});
test('bindAiReviewListScroll supports left-click drag-to-scroll, click suppression after drag, and wheel scrolling',()=>{
  const ctx=editorContext();
  const winListeners={};const listListeners={};const classes=new Set();
  const list={scrollLeft:0,scrollWidth:800,clientWidth:300,dataset:{},
    classList:{add:(c)=>classes.add(c),remove:(c)=>classes.delete(c)},
    addEventListener:(ev,fn)=>{listListeners[ev]=fn;}};
  ctx.window.addEventListener=(ev,fn)=>{winListeners[ev]=fn;};
  ctx.bindAiReviewListScroll(list);
  assert.equal(list.dataset.dragScrollBound,'1');
  listListeners.pointerdown({button:0,pointerType:'mouse',clientX:200});
  winListeners.pointermove({clientX:140,preventDefault(){}});
  assert.equal(list.scrollLeft,60);
  assert.equal(classes.has('is-dragging'),true);
  winListeners.pointerup({});
  assert.equal(classes.has('is-dragging'),false);
  let clickStopped=false;
  listListeners.click({preventDefault(){},stopPropagation(){clickStopped=true;}});
  assert.equal(clickStopped,true);
  listListeners.wheel({deltaY:45,deltaX:0,preventDefault(){}});
  assert.equal(list.scrollLeft,105);
});
test('findNextAiReviewIndex advances to next unreviewed room, wraps around, and applies verified/unclear chip styles',()=>{
  const ctx=editorContext();
  const s={selected:0,included:new Set([0]),rooms:[
    {code:'R1',name:'ไฟฟ้า',review:{status:'verified'}},
    {code:'R2',name:'ปั๊ม',review:{status:'unreviewed'}},
    {code:'R3',name:'ชิลเลอร์',review:{status:'unreviewed'}}
  ]};
  ctx.testState=s;
  assert.equal(vm.runInContext('findNextAiReviewIndex(testState,0)',ctx),1);
  s.included.add(1);s.rooms[1].review.status='verified';
  assert.equal(vm.runInContext('findNextAiReviewIndex(testState,0)',ctx),2);
  s.selected=2;s.included.add(2);s.rooms[2].review.status='verified';
  s.included.delete(0);s.rooms[0].review.status='unreviewed';
  assert.equal(vm.runInContext('findNextAiReviewIndex(testState,2)',ctx),0);
  const chip={className:'',textContent:''};ctx.testChip=chip;
  s.included=new Set([0]);s.rooms[0].review.status='verified';s.selected=1;
  vm.runInContext('applyAiReviewChipStyle(testChip,testState.rooms[0],0,testState)',ctx);
  assert.match(chip.className,/is-verified/);assert.match(chip.textContent,/^✓ R1/);
});
test('bindScaleTool respects Space/Pan mode and resetScalePoints allows re-picking endpoints cleanly',()=>{
  const ctx=editorContext();
  const canvasListeners={};const winListeners={};const fakeEls={};
  const mkEl=()=>({style:{},value:'',textContent:'',hidden:false,disabled:false,classList:{toggle(){}},setAttribute(){},focus(){}});
  ctx.document.getElementById=id=>(fakeEls[id] ||= mkEl());
  ctx.window.addEventListener=(ev,fn)=>{winListeners[ev]=fn;};
  const canvas={dataset:{},getBoundingClientRect:()=>({left:0,top:0,width:100,height:100}),addEventListener:(ev,fn)=>{canvasListeners[ev]=fn;}};
  vm.runInContext(`floors=[{id:'fl1',rooms:[],scale:{widthM:40,aspect:1,p1:{x:10,y:10},p2:{x:30,y:10},refMeters:8,ortho:true}}];activeFloorId='fl1';isViewerMode=false;canvasPanTool=false;canvasSpaceHeld=false;`,ctx);
  ctx.bindScaleTool(canvas);
  vm.runInContext('scaleDraft={floor:floors[0],aspect:1,ortho:true,shift:false,first:null,cursor:null,second:null}',ctx);
  let prevented=false;
  vm.runInContext('canvasSpaceHeld=true',ctx);
  canvasListeners.pointerdown({button:0,isPrimary:true,clientX:10,clientY:20,preventDefault(){prevented=true;},stopImmediatePropagation(){}});
  assert.equal(prevented,false);
  assert.equal(vm.runInContext('scaleDraft.first',ctx),null);
  vm.runInContext('canvasSpaceHeld=false',ctx);
  canvasListeners.pointerdown({button:0,isPrimary:true,clientX:10,clientY:20,preventDefault(){prevented=true;},stopImmediatePropagation(){}});
  assert.equal(prevented,true);
  assert.deepEqual({x:vm.runInContext('scaleDraft.first.x',ctx),y:vm.runInContext('scaleDraft.first.y',ctx)},{x:10,y:20});
  winListeners.pointermove({clientX:40,clientY:22,shiftKey:false});
  canvasListeners.pointerdown({button:0,isPrimary:true,clientX:40,clientY:22,shiftKey:false,preventDefault(){},stopImmediatePropagation(){}});
  assert.deepEqual({x:vm.runInContext('scaleDraft.second.x',ctx),y:vm.runInContext('scaleDraft.second.y',ctx)},{x:40,y:20});
  vm.runInContext('resetScalePoints()',ctx);
  assert.equal(vm.runInContext('scaleDraft.first',ctx),null);
  assert.equal(vm.runInContext('scaleDraft.second',ctx),null);
});

test('undo/redo tracks per-floor polygon, vertex, scale, area, draft, drag, and field edits with Ctrl+Z/Ctrl+Y',()=>{
  const docListeners={};
  const winListeners={};
  const fakeEls={};
  const mkEl=()=>({style:{},innerHTML:'',value:'',textContent:'',checked:false,hidden:false,disabled:false,dataset:{},
    classList:{add(){},remove(){},toggle(){}},setAttribute(){},focus(){},appendChild(){},after(){},before(){},remove(){},
    addEventListener(){},removeEventListener(){},
    getBoundingClientRect:()=>({left:0,top:0,width:100,height:100}),
    querySelector(){return mkEl();},querySelectorAll(){return [];}});
  const ctx=editorContext(c=>{
    c.document.addEventListener=(ev,fn)=>{docListeners[ev]=fn;};
    c.document.querySelector=()=>null;
    c.document.getElementById=id=>(fakeEls[id] ||= mkEl());
    c.document.createElement=()=>mkEl();
    c.window.addEventListener=(ev,fn)=>{winListeners[ev]=fn;};
    c.window.removeEventListener=(ev)=>{delete winListeners[ev];};
    c.setTimeout=()=>{return 1;};
    c.clearTimeout=()=>{};
  });
  // Silence heavy full-DOM renders cleanly while preserving state mutations
  vm.runInContext(`
    renderOverlayBoxes = function(){};
    renderInspector = function(){};
    renderTable = function(){};
    renderTreeDrawer = function(){};
    renderFloorTabs = function(){};
    renderZoneSummaryAndFilters = function(){};
    refreshZoneDatalist = function(){};
    renderPlanImage = function(){};
    renderBreadcrumbs = function(){};
    scheduleAutoSave = function(){};
    setInspectorDrawerOpen = function(){};
    floors=[
      {id:'fl1',rooms:[{id:'r1',code:'R1',name:'Lobby',zone:'',x:10,y:10,w:20,h:20,polygons:[],reviews:{}}],scale:null},
      {id:'fl2',rooms:[{id:'r2',code:'R1',name:'Upper',zone:'',x:5,y:5,w:10,h:10,polygons:[],reviews:{}}],scale:null}
    ];
    activeFloorId='fl1'; selectedRoomId='r1'; isViewerMode=false; currentMainView='workspace';
    activeProjectId='p1'; activeBuildingId='b1';
  `,ctx);
  ctx.updateUndoRedoButtons();
  assert.equal(fakeEls.btnUndoFloor.disabled,true);
  assert.equal(fakeEls.btnRedoFloor.disabled,true);

  ctx.convertRectToPolygon();
  assert.equal(vm.runInContext('floors[0].rooms[0].polygons[0].length',ctx),4);
  assert.equal(fakeEls.btnUndoFloor.disabled,false);

  ctx.deletePolygonVertex('r1',0,3);
  assert.equal(vm.runInContext('floors[0].rooms[0].polygons[0].length',ctx),3);

  ctx.document.getElementById('manualArea').value='48.5';
  ctx.setManualArea(false);
  assert.equal(vm.runInContext('floors[0].rooms[0].area.manualSqm',ctx),48.5);

  vm.runInContext(`scaleDraft={floor:floors[0],aspect:1,ortho:true,shift:false,first:null,cursor:null,second:null};`,ctx);
  ctx.commitPlanScale({widthM:50,aspect:1});
  assert.equal(vm.runInContext('floors[0].scale.widthM',ctx),50);

  // Per-floor isolation: fl2 should still have empty undo stack
  vm.runInContext(`activeFloorId='fl2'; selectedRoomId='r2';`,ctx);
  ctx.updateUndoRedoButtons();
  assert.equal(fakeEls.btnUndoFloor.disabled,true);

  // Back to fl1 & test Ctrl+Z ignores INPUT targets
  vm.runInContext(`activeFloorId='fl1'; selectedRoomId='r1';`,ctx);
  ctx.updateUndoRedoButtons();
  let inputPrevented=false;
  docListeners.keydown({ctrlKey:true,key:'z',target:{tagName:'INPUT'},preventDefault(){inputPrevented=true;},stopImmediatePropagation(){}});
  assert.equal(inputPrevented,false);
  assert.equal(vm.runInContext('floors[0].scale.widthM',ctx),50);

  // Ctrl+Z outside inputs undoes scale edit -> then undo area -> undo vertex delete -> undo polygon convert
  docListeners.keydown({ctrlKey:true,key:'z',target:{tagName:'DIV'},preventDefault(){},stopImmediatePropagation(){}});
  assert.equal(vm.runInContext('floors[0].scale',ctx),null);
  assert.equal(ctx.undoFloorChange(),true);
  assert.equal(vm.runInContext('floors[0].rooms[0].area?.manualSqm',ctx),undefined);
  assert.equal(ctx.undoFloorChange(),true);
  assert.equal(vm.runInContext('floors[0].rooms[0].polygons[0].length',ctx),4);
  assert.equal(ctx.undoFloorChange(),true);
  assert.equal(vm.runInContext('floors[0].rooms[0].polygons.length',ctx),0);
  assert.equal(fakeEls.btnUndoFloor.disabled,true);
  assert.equal(fakeEls.btnRedoFloor.disabled,false);

  // Ctrl+Y & Ctrl+Shift+Z redo, and new edit clears redo stack
  docListeners.keydown({ctrlKey:true,key:'y',target:{tagName:'DIV'},preventDefault(){},stopImmediatePropagation(){}});
  assert.equal(vm.runInContext('floors[0].rooms[0].polygons[0].length',ctx),4);
  docListeners.keydown({ctrlKey:true,shiftKey:true,key:'Z',target:{tagName:'DIV'},preventDefault(){},stopImmediatePropagation(){}});
  assert.equal(vm.runInContext('floors[0].rooms[0].polygons[0].length',ctx),3);
  ctx.document.getElementById('manualArea').value='22.25';
  ctx.setManualArea(false);
  assert.equal(fakeEls.btnRedoFloor.disabled,true);

  // commitDraftToRoom reshape + undo/redo
  vm.runInContext(`polygonDraft={floorId:'fl1',roomId:'r1',mode:'rect',points:[]};`,ctx);
  ctx.commitDraftToRoom(null,{x:15,y:15,w:25,h:25});
  assert.equal(vm.runInContext('floors[0].rooms[0].x',ctx),15);
  assert.equal(vm.runInContext('floors[0].rooms[0].polygons.length',ctx),0);
  assert.equal(ctx.undoFloorChange(),true);
  assert.equal(vm.runInContext('floors[0].rooms[0].polygons[0].length',ctx),3);

  // startDrag -> onDragMove -> onDragEnd move & undo/redo
  const beforeDragX=vm.runInContext('floors[0].rooms[0].x',ctx);
  ctx.startDrag({button:0,isPrimary:true,clientX:10,clientY:10,preventDefault(){},stopPropagation(){}},'r1','move');
  ctx.onDragMove({clientX:25,clientY:10,pointerType:'mouse',buttons:1,shiftKey:false});
  ctx.onDragEnd({type:'pointerup'});
  assert.notEqual(vm.runInContext('floors[0].rooms[0].x',ctx),beforeDragX);
  assert.equal(ctx.undoFloorChange(),true);
  assert.equal(vm.runInContext('floors[0].rooms[0].x',ctx),beforeDragX);
  assert.equal(ctx.redoFloorChange(),true);
  assert.notEqual(vm.runInContext('floors[0].rooms[0].x',ctx),beforeDragX);
});

test('tools menu removes sort buttons, table headers support sorting without mutating rooms, and dark hover tokens sync cleanly',()=>{
  const indexHtml=fs.readFileSync('index.html','utf8');
  assert.equal(indexHtml.includes('btnAutoSortRooms'),false);
  assert.equal(indexHtml.includes('btnAutoSortByZone'),false);
  const toolsStart=indexHtml.indexOf('id="menuToolsDropdown"');
  const toolsEnd=indexHtml.indexOf('id="btnToggleInspector"');
  const toolsMenuSlice=indexHtml.slice(toolsStart,toolsEnd);
  for(const id of ['btnPlanScale','scaleStatus','showRoomArea']){
    assert.equal(toolsMenuSlice.includes('id="'+id+'"'),true,id+' must live inside menuToolsDropdown');
    assert.equal(indexHtml.split('id="'+id+'"').length-1,1,id+' must exist exactly once in index.html');
  }
  assert.equal(indexHtml.includes('id="roomTableHead"'),true);
  for(const key of ['zone','code','name','area','grid','phase','status']){
    assert.equal(indexHtml.includes('data-sort-key="'+key+'"'),true);
  }

  const themeCss=fs.readFileSync('tools/ui-theme.css','utf8');
  for(const token of ['--su-hover','--su-hover-accent','--su-hover-accent-text','.su-sort-th']){
    assert.equal(themeCss.includes(token),true);
  }
  for(const page of ['page_hub.html','index.html','page_viewer.html','page_report.html','page_schedule.html']){
    const html=fs.readFileSync(page,'utf8');
    assert.equal(html.includes('--su-hover-accent: rgba(91, 151, 255, 0.18)'),true);
    assert.equal(html.includes('th.su-sort-th:hover'),true);
  }

  for(const page of ['page_viewer.html','page_report.html']){
    const html=fs.readFileSync(page,'utf8');
    for(const m of html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)){
      assert.equal(m[1].includes('`'),false,page+' must not contain backticks inside <script>');
    }
  }
  const sortSlice=indexHtml.slice(indexHtml.indexOf('let tableSortState'),indexHtml.indexOf('function renderTable()'));
  assert.equal(sortSlice.includes('`'),false,'new table sorting helper in index.html must not contain backticks');

  const ctx=editorContext();
  ctx.sampleRooms=[
    {id:'a',code:'R10',name:'Pump Room',zone:'MEP',grid:'B1',phase:'P2',status:'Hold',x:0,y:0,w:10,h:10,area:{manualSqm:42.5}},
    {id:'b',code:'R2',name:'Lobby',zone:'',grid:'A1',phase:'P1',status:'Cleared',x:0,y:0,w:10,h:10,area:{manualSqm:12}},
    {id:'c',code:'R1',name:'Chiller',zone:'CORE',grid:'A2',phase:'P1',status:'Pending',x:0,y:0,w:10,h:10}
  ];
  const beforeOrder=ctx.sampleRooms.map(r=>r.id);

  const byCodeAsc=vm.runInContext(`sortRoomListForTable(sampleRooms,{key:'code',dir:'asc'},null).map(r=>r.code)`,ctx);
  assert.deepEqual(Array.from(byCodeAsc),['R1','R2','R10']);

  const byZoneAsc=vm.runInContext(`sortRoomListForTable(sampleRooms,{key:'zone',dir:'asc'},null).map(r=>r.id)`,ctx);
  assert.deepEqual(Array.from(byZoneAsc),['c','a','b']);
  const byZoneDesc=vm.runInContext(`sortRoomListForTable(sampleRooms,{key:'zone',dir:'desc'},null).map(r=>r.id)`,ctx);
  assert.deepEqual(Array.from(byZoneDesc),['a','c','b']);

  const byAreaAsc=vm.runInContext(`sortRoomListForTable(sampleRooms,{key:'area',dir:'asc'},null).map(r=>r.id)`,ctx);
  assert.deepEqual(Array.from(byAreaAsc),['b','a','c']);
  const byAreaDesc=vm.runInContext(`sortRoomListForTable(sampleRooms,{key:'area',dir:'desc'},null).map(r=>r.id)`,ctx);
  assert.deepEqual(Array.from(byAreaDesc),['a','b','c']);

  const byStatusAsc=vm.runInContext(`sortRoomListForTable(sampleRooms,{key:'status',dir:'asc'},null).map(r=>r.status)`,ctx);
  assert.deepEqual(Array.from(byStatusAsc),['Pending','Cleared','Hold']);

  assert.deepEqual(ctx.sampleRooms.map(r=>r.id),beforeOrder);
});

test('deselectRoom clears selectedRoomId and Escape handlers unselect rooms in workspace and viewer',()=>{
  const ctx=editorContext(c=>{
    c.document={
      addEventListener(){},
      querySelector(){return null;},
      querySelectorAll(){return [];},
      getElementById(){return null;}
    };
  });
  vm.runInContext(`
    floors=[{id:'fl1',name:'F1',rooms:[{id:'r1',code:'R1',name:'Room 1',x:10,y:10,w:10,h:10}]}];
    activeFloorId='fl1';
    selectedRoomId='r1';
    renderOverlayBoxes=function(){};
    renderInspector=function(){};
    renderTable=function(){};
  `,ctx);
  assert.equal(ctx.getSelectedRoom().id,'r1');
  assert.equal(ctx.deselectRoom(),true);
  assert.equal(vm.runInContext('selectedRoomId',ctx),null);
  assert.equal(ctx.getSelectedRoom(),null);
  assert.equal(ctx.deselectRoom(),false);

  const indexHtml=fs.readFileSync('index.html','utf8');
  assert.equal(indexHtml.includes('if (selectedRoomId != null && selectedRoomId !== \'\') deselectRoom();'),true);
  const viewerHtml=fs.readFileSync('page_viewer.html','utf8');
  assert.equal(viewerHtml.includes('if (selectedRoomId) deselectRoom();'),true);
  for(const m of viewerHtml.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)){
    assert.equal(m[1].includes('`'),false,'page_viewer.html must not contain backticks');
  }
});

test('page_schedule uses full-width edge-to-edge split layout, equal panel heights, dark gantt rows, and plan zoom controls',()=>{
  const schHtml=fs.readFileSync('page_schedule.html','utf8');
  assert.equal(schHtml.includes('max-w-[1640px]'),false);
  assert.equal(schHtml.includes('items-stretch'),true);
  assert.equal(schHtml.includes('xl:grid-cols-[minmax(0,1.38fr)_minmax(380px,1fr)]'),true);
  for(const token of ['id="ganttPanel"','id="planViewport"','id="planFooterBar"','id="btnSchPlanFit"','[data-theme="dark"] .gantt-row-room']){
    assert.equal(schHtml.includes(token),true,'missing '+token);
  }
  for(const m of schHtml.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)){
    assert.equal(m[1].includes('`'),false,'page_schedule.html must not contain backticks inside <script>');
  }
});

test('multi-filter zone supports selecting multiple zones across Workspace, Viewer, Schedule, and Report with synced dark styles',()=>{
  const ctx=editorContext(c=>{
    c.document={
      addEventListener(){},
      querySelector(){return null;},
      querySelectorAll(){return [];},
      getElementById(){return null;}
    };
  });
  vm.runInContext(`
    floors=[{id:'fl1',name:'F1',rooms:[
      {id:'r1',code:'R1',name:'Chiller',zone:'MEP - ห้องเครื่อง',x:10,y:10,w:10,h:10},
      {id:'r2',code:'R2',name:'Toilet',zone:'WET - พื้นที่เปียก',x:20,y:10,w:10,h:10},
      {id:'r3',code:'R3',name:'Office',zone:'OFF - สำนักงาน',x:30,y:10,w:10,h:10},
      {id:'r4',code:'R4',name:'Unassigned',zone:'',x:40,y:10,w:10,h:10}
    ]}];
    activeFloorId='fl1';
    renderZoneSummaryAndFilters=function(){};
    renderOverlayBoxes=function(){};
    renderTable=function(){};
  `,ctx);

  assert.equal(ctx.roomMatchesZoneFilter({zone:'MEP - ห้องเครื่อง'}),true);
  ctx.toggleZoneFilter('MEP - ห้องเครื่อง');
  assert.equal(ctx.roomMatchesZoneFilter({zone:'MEP - ห้องเครื่อง'}),true);
  assert.equal(ctx.roomMatchesZoneFilter({zone:'WET - พื้นที่เปียก'}),false);

  ctx.toggleZoneFilter('WET - พื้นที่เปียก');
  assert.equal(ctx.roomMatchesZoneFilter({zone:'MEP - ห้องเครื่อง'}),true);
  assert.equal(ctx.roomMatchesZoneFilter({zone:'WET - พื้นที่เปียก'}),true);
  assert.equal(ctx.roomMatchesZoneFilter({zone:'OFF - สำนักงาน'}),false);

  ctx.toggleZoneFilter('__UNASSIGNED__');
  assert.equal(ctx.roomMatchesZoneFilter({zone:''}),true);
  assert.equal(ctx.roomMatchesZoneFilter({zone:'OFF - สำนักงาน'}),false);

  ctx.toggleZoneFilter('MEP - ห้องเครื่อง');
  assert.equal(ctx.roomMatchesZoneFilter({zone:'MEP - ห้องเครื่อง'}),false);
  assert.equal(ctx.roomMatchesZoneFilter({zone:'WET - พื้นที่เปียก'}),true);

  ctx.clearZoneFilter(null,true);
  assert.equal(vm.runInContext('selectedZoneFilters.length',ctx),0);
  assert.equal(ctx.roomMatchesZoneFilter({zone:'OFF - สำนักงาน'}),true);

  for(const page of ['page_hub.html','index.html','page_viewer.html','page_report.html','page_schedule.html']){
    const html=fs.readFileSync(page,'utf8');
    assert.equal(html.includes('.su-zone-card-active'),true,page+' must include synced .su-zone-card-active CSS');
  }
  const viewerHtml=fs.readFileSync('page_viewer.html','utf8');
  const schHtml=fs.readFileSync('page_schedule.html','utf8');
  const repHtml=fs.readFileSync('page_report.html','utf8');
  assert.equal(viewerHtml.includes('toggleViewerZone'),true);
  assert.equal(schHtml.includes('zoneKeys: []'),true);
  assert.equal(repHtml.includes('activeZoneFilters'),true);

  for(const [name,html] of [['page_viewer.html',viewerHtml],['page_schedule.html',schHtml],['page_report.html',repHtml]]){
    for(const m of html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)){
      assert.equal(m[1].includes('`'),false,name+' must not contain backticks inside <script>');
    }
  }
});

test('default 12-zone combobox lists all 12 standard zones, searches Thai descriptions, applies discipline color (Option B), and undoes in 1 step',()=>{
  const indexHtml=fs.readFileSync('index.html','utf8');
  assert.equal(indexHtml.includes('value="Zone A"'),false,'stale Zone A static option must be removed');
  assert.equal(indexHtml.includes('id="zonePickerWrap"'),true);
  assert.equal(indexHtml.includes('id="zonePickerMenu"'),true);
  assert.equal(indexHtml.includes('id="btnZonePickerToggle"'),true);
  assert.equal(indexHtml.includes('.su-zone-picker-menu'),true);

  const pickerSlice=indexHtml.slice(indexHtml.indexOf('const DEFAULT_STANDARD_ZONES'),indexHtml.indexOf('function renderZoneSummaryAndFilters()'));
  assert.equal(pickerSlice.includes('`'),false,'new zone picker helper slice must not contain backticks');

  const ctx=editorContext(c=>{
    c.document={
      addEventListener(){},
      querySelector(){return null;},
      querySelectorAll(){return [];},
      getElementById(){return null;}
    };
  });

  const codes=Array.from(vm.runInContext(`DEFAULT_STANDARD_ZONES.map(z=>z.code)`,ctx));
  assert.deepEqual(codes,['CORE','CIRC','MEP','WET','SVC','PROD','LAB','STOR','OFF','PARK','ROOF','EXT']);

  assert.equal(vm.runInContext(`getFilteredZonePickerOptions('ชิลเลอร์').std.map(z=>z.code).join(',')`,ctx),'MEP');
  assert.equal(vm.runInContext(`getFilteredZonePickerOptions('ห้องน้ำ').std.map(z=>z.code).join(',')`,ctx),'WET');
  assert.equal(vm.runInContext(`getFilteredZonePickerOptions('Loading Dock').std.map(z=>z.code).join(',')`,ctx),'STOR');
  assert.equal(vm.runInContext(`getFilteredZonePickerOptions('EV').std.map(z=>z.code).join(',')`,ctx),'PARK');
  assert.equal(vm.runInContext(`getFilteredZonePickerOptions('คลีนรูม').std.map(z=>z.code).join(',')`,ctx),'LAB');

  vm.runInContext(`
    floors=[{id:'fl1',name:'F1',rooms:[{id:'r1',code:'R1',name:'Room 1',zone:'',color:'#999999',x:10,y:10,w:10,h:10}]}];
    activeFloorId='fl1';
    selectedRoomId='r1';
    renderZoneSummaryAndFilters=function(){};
    renderOverlayBoxes=function(){};
    renderTable=function(){};
    renderInspector=function(){};
    renderAll=function(){};
    scheduleAutoSave=function(){};
    showToast=function(){};
  `,ctx);

  ctx.selectZonePickerOption('MEP - ห้องเครื่องและระบบหลัก');
  assert.equal(vm.runInContext(`floors[0].rooms[0].zone`,ctx),'MEP - ห้องเครื่องและระบบหลัก');
  assert.equal(vm.runInContext(`floors[0].rooms[0].color`,ctx),'#2563eb');

  assert.equal(ctx.undoFloorChange(),true);
  assert.equal(vm.runInContext(`floors[0].rooms[0].zone`,ctx),'');
  assert.equal(vm.runInContext(`floors[0].rooms[0].color`,ctx),'#999999');
});

test('Option 1 meter dimension resize supports calibrated rect, center anchor, edge clamping, polygon transform + undo, unscaled fallback, and zero backticks',()=>{
  const rfHtml=fs.readFileSync('room_features.html','utf8');
  for(const m of rfHtml.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)){
    assert.equal(m[1].includes('`'),false,'room_features.html must not contain backticks inside <script>');
  }

  const ctx=editorContext(c=>{
    c.document={
      addEventListener(){},
      querySelector(){return null;},
      querySelectorAll(){return [];},
      getElementById(){return null;}
    };
  });

  vm.runInContext(`
    var scaleObj = { widthM: 210.28, aspect: 210.28 / 148.56 };
    floors = [{
      id: 'fl1',
      name: 'F1',
      scale: scaleObj,
      rooms: [
        { id: 'r1', code: 'R1', name: 'Rect Room', zone: '', x: 21.7, y: 7.1, w: 2.7, h: 1.8, polygons: [], review: { status: 'verified' }, status: 'Cleared', checkItems: [{ id: 'c1', text: 'Check', status: 'Passed', note: 'ok', evidence: '' }] },
        { id: 'r2', code: 'R2', name: 'Edge Room', zone: '', x: 98, y: 98, w: 1.5, h: 1.5, polygons: [], review: {} },
        { id: 'r3', code: 'R3', name: 'Poly Room', zone: '', x: 10, y: 10, w: 20, h: 20, polygons: [concaveInit = [{x:10,y:10},{x:30,y:10},{x:30,y:20},{x:20,y:20},{x:20,y:30},{x:10,y:30}]], review: {} }
      ]
    }];
    activeFloorId = 'fl1';
    selectedRoomId = 'r1';
    isViewerMode = false;
    renderOverlayBoxes = function(){};
    renderTable = function(){};
    renderInspector = function(){};
    renderAll = function(){};
    renderZoneSummaryAndFilters = function(){};
    scheduleAutoSave = function(){};
    showToast = function(){};
  `, ctx);

  // 1. Calibrated rect resize (top-left anchor)
  assert.equal(ctx.applySelectedRoomDimensionsM(6, 4), true);
  const m1 = vm.runInContext(`RoomCore.roomMetrics(floors[0].rooms[0], floors[0].scale)`, ctx);
  assert.ok(Math.abs(m1.widthM - 6) < 0.02, 'widthM should be ~6.00, got ' + m1.widthM);
  assert.ok(Math.abs(m1.heightM - 4) < 0.02, 'heightM should be ~4.00, got ' + m1.heightM);
  assert.ok(Math.abs(m1.areaSqm - 24) < 0.1, 'areaSqm should be ~24.00, got ' + m1.areaSqm);
  assert.equal(vm.runInContext(`floors[0].rooms[0].x`, ctx), 21.7);
  assert.equal(vm.runInContext(`floors[0].rooms[0].y`, ctx), 7.1);
  assert.equal(vm.runInContext(`floors[0].rooms[0].review.status`, ctx), 'unreviewed');
  assert.equal(vm.runInContext(`floors[0].rooms[0].status`, ctx), 'Pending');

  // Undo restores original dimensions + verified state
  assert.equal(ctx.undoFloorChange(), true);
  assert.equal(vm.runInContext(`floors[0].rooms[0].w`, ctx), 2.7);
  assert.equal(vm.runInContext(`floors[0].rooms[0].review.status`, ctx), 'verified');

  // 2. Center anchor mode preserves room center
  const cxBefore = vm.runInContext(`floors[0].rooms[0].x + floors[0].rooms[0].w / 2`, ctx);
  const cyBefore = vm.runInContext(`floors[0].rooms[0].y + floors[0].rooms[0].h / 2`, ctx);
  ctx.toggleRoomDimAnchorMode();
  assert.equal(vm.runInContext(`roomDimAnchorMode`, ctx), 'center');
  assert.equal(ctx.applySelectedRoomDimensionsM(10, 8), true);
  const cxAfter = vm.runInContext(`floors[0].rooms[0].x + floors[0].rooms[0].w / 2`, ctx);
  const cyAfter = vm.runInContext(`floors[0].rooms[0].y + floors[0].rooms[0].h / 2`, ctx);
  assert.ok(Math.abs(cxAfter - cxBefore) < 0.01, 'center X must stay preserved');
  assert.ok(Math.abs(cyAfter - cyBefore) < 0.01, 'center Y must stay preserved');
  ctx.toggleRoomDimAnchorMode(); // back to top-left

  // 3. Clamping near right/bottom floor edge shifts x, y inward within 0..100%
  vm.runInContext(`selectedRoomId = 'r2';`, ctx);
  assert.equal(ctx.applySelectedRoomDimensionsM(10, 10), true);
  const r2 = vm.runInContext(`floors[0].rooms[1]`, ctx);
  assert.ok(r2.x + r2.w <= 100, 'x + w must not exceed 100');
  assert.ok(r2.y + r2.h <= 100, 'y + h must not exceed 100');
  assert.ok(r2.x < 98, 'x should shift inward');
  assert.ok(r2.y < 98, 'y should shift inward');

  // 4. Polygon room resize transforms vertices proportionally & undo restores exact polygon
  vm.runInContext(`selectedRoomId = 'r3';`, ctx);
  const polyBefore = JSON.stringify(vm.runInContext(`floors[0].rooms[2].polygons`, ctx));
  assert.equal(ctx.applySelectedRoomDimensionsM(10, 8), true);
  const m3 = vm.runInContext(`RoomCore.roomMetrics(floors[0].rooms[2], floors[0].scale)`, ctx);
  assert.ok(Math.abs(m3.widthM - 10) < 0.03, 'poly widthM should be ~10.00, got ' + m3.widthM);
  assert.ok(Math.abs(m3.heightM - 8) < 0.03, 'poly heightM should be ~8.00, got ' + m3.heightM);
  // L-shape notch has 75% area of bounding box -> 10 * 8 * 0.75 = 60 sqm
  assert.ok(Math.abs(m3.areaSqm - 60) < 0.3, 'poly areaSqm should be ~60.00, got ' + m3.areaSqm);
  assert.equal(ctx.undoFloorChange(), true);
  assert.equal(JSON.stringify(vm.runInContext(`floors[0].rooms[2].polygons`, ctx)), polyBefore);

  // 5. Unscaled floor refuses meter resize cleanly without mutating room
  vm.runInContext(`floors[0].scale = null; selectedRoomId = 'r1';`, ctx);
  const wBeforeUnscaled = vm.runInContext(`floors[0].rooms[0].w`, ctx);
  assert.equal(ctx.applySelectedRoomDimensionsM(6, 4), false);
  assert.equal(vm.runInContext(`floors[0].rooms[0].w`, ctx), wBeforeUnscaled);
});

test('RoomCore.snapPoint and Option 1 polygon/vertex smart snap handle vertex, X/Y guides, dual-axis intersection, edge snap, ortho combo, and Alt bypass',()=>{
  assert.equal(fs.readFileSync('room_core.js','utf8').includes('`'),false,'room_core.js must not contain backticks');
  const rfHtml=fs.readFileSync('room_features.html','utf8');
  for(const m of rfHtml.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)){
    assert.equal(m[1].includes('`'),false,'room_features.html must not contain backticks inside <script>');
  }

  // 1. Direct vertex snap
  const vSnap = C.snapPoint({x:20.4,y:30.3},{
    stageW:1000, stageH:1000, radiusPx:10,
    vertices:[{x:20,y:30,label:'มุม R8'}]
  });
  assert.equal(vSnap.kind,'vertex');
  assert.equal(vSnap.x,20);
  assert.equal(vSnap.y,30);

  // 2. Single-axis X alignment
  const xSnap = C.snapPoint({x:20.5,y:65},{
    stageW:1000, stageH:1000, radiusPx:10,
    vertices:[{x:20,y:10,label:'จุดที่ 1'}]
  });
  assert.equal(xSnap.kind,'align-x');
  assert.equal(xSnap.x,20);
  assert.equal(xSnap.y,65);

  // 3. Single-axis Y alignment
  const ySnap = C.snapPoint({x:65,y:10.6},{
    stageW:1000, stageH:1000, radiusPx:10,
    vertices:[{x:20,y:10,label:'จุดที่ 1'}]
  });
  assert.equal(ySnap.kind,'align-y');
  assert.equal(ySnap.x,65);
  assert.equal(ySnap.y,10);

  // 4. Dual-axis X + Y intersection
  const xySnap = C.snapPoint({x:20.4,y:40.4},{
    stageW:1000, stageH:1000, radiusPx:10,
    vertices:[{x:20,y:10,label:'จุดที่ 1'},{x:55,y:40,label:'มุม R9'}]
  });
  assert.equal(xySnap.kind,'both-xy');
  assert.equal(xySnap.x,20);
  assert.equal(xySnap.y,40);

  // 5. Wall/edge snap when away from corners
  const edgeSnap = C.snapPoint({x:35,y:10.5},{
    stageW:1000, stageH:1000, radiusPx:10,
    vertices:[{x:10,y:10,label:'A'},{x:60,y:10,label:'B'}],
    edges:[{a:{x:10,y:10},b:{x:60,y:10},label:'R8'}],
    snapAlignXY:false
  });
  assert.equal(edgeSnap.kind,'edge');
  assert.equal(edgeSnap.x,35);
  assert.equal(edgeSnap.y,10);

  // 6. 90-deg ortho + alignment combo: locks horizontally to anchor Y=50, snaps X=20 to Point 0
  const orthoCombo = C.snapPoint({x:20.4,y:53},{
    stageW:1000, stageH:1000, radiusPx:10,
    anchor:{x:45,y:50}, ortho:true,
    vertices:[{x:20,y:10,label:'จุดที่ 1'},{x:45,y:50,label:'จุดที่ 3',skipDirect:true}]
  });
  assert.equal(orthoCombo.x,20);
  assert.equal(orthoCombo.y,50);
  assert.equal(orthoCombo.kind,'align-x');

  // 7. Aspect-ratio-scaled pixel tolerance check (narrow stageW = 500 -> 10px = 2%)
  const aspectMiss = C.snapPoint({x:21.5,y:50},{
    stageW:500, stageH:500, radiusPx:5, // 5px on 500px = 1% max tolerance -> 1.5% should NOT snap
    vertices:[{x:20,y:10,label:'P0'}]
  });
  assert.equal(aspectMiss.kind,'free');

  // 8. enabled: false bypasses all snaps
  const disabledSnap = C.snapPoint({x:20.4,y:30.3},{
    stageW:1000, stageH:1000, radiusPx:10, enabled:false,
    vertices:[{x:20,y:30,label:'มุม R8'}]
  });
  assert.equal(disabledSnap.kind,'free');
  assert.equal(disabledSnap.x,20.4);

  // 9. Integration with room_features.html helpers in editorContext
  const ctx=editorContext(c=>{
    c.document={
      addEventListener(){},
      querySelector(){return null;},
      querySelectorAll(){return [];},
      getElementById(){return null;}
    };
  });
  vm.runInContext(`
    floors=[{
      id:'fl1', name:'F1', scale:null,
      rooms:[
        {id:'r8',code:'R8',name:'พิมพ์',x:10,y:10,w:20,h:20,polygons:[]},
        {id:'r9',code:'R9',name:'คลัง',x:40,y:10,w:15,h:15,polygons:[[{x:40,y:10},{x:55,y:10},{x:55,y:25},{x:40,y:25}]]}
      ]
    }];
    activeFloorId='fl1'; selectedRoomId='r9'; isViewerMode=false;
    renderPolygonDraft=function(){}; showToast=function(){};
  `, ctx);

  // Draft polygon snapping to existing R8 corner (30,30) & draft Point 0 alignment
  vm.runInContext(`polygonDraft={mode:'polygon',floorId:'fl1',roomId:null,append:false,points:[{x:30,y:30},{x:30,y:50},{x:55,y:50}],cursor:{x:55.3,y:30.2},ortho:false,shiftHeld:false,altHeld:false};`, ctx);
  const dSnap = vm.runInContext(`getDraftPolygonSnap(polygonDraft, {getBoundingClientRect:()=>({width:1000,height:1000})})`, ctx);
  assert.equal(dSnap.x,55);
  assert.equal(dSnap.y,30);
  assert.equal(dSnap.kind,'both-xy');

  // Toggle Snap off disables snapping
  ctx.toggleDraftSnap();
  assert.equal(vm.runInContext(`polygonSnapConfig.enabled`, ctx),false);
  const dSnapOff = vm.runInContext(`getDraftPolygonSnap(polygonDraft, {getBoundingClientRect:()=>({width:1000,height:1000})})`, ctx);
  assert.equal(dSnapOff.kind,'free');
  ctx.toggleDraftSnap(); // back on

  // collectFloorSnapTargets excludes dragged vertex & incident edges of r9[0][2] (55,25), keeping sibling (40,25) & neighbor R8
  const targets = vm.runInContext(`collectFloorSnapTargets({excludeVertex:{roomId:'r9',partIndex:0,vertexIndex:2}})`, ctx);
  assert.equal(targets.vertices.some(v=>v.x===55 && v.y===25),false);
  assert.equal(targets.vertices.some(v=>v.x===40 && v.y===25),true);
  assert.equal(targets.edges.length, 4 + 2); // 4 edges from r8 + 2 non-incident edges from r9

  // resolveVertexDragSnap snaps dragged r9[0][2] toward R8 corner (30,30) Y-align & r9[0][1] X=55
  const vDragSnap = vm.runInContext(`resolveVertexDragSnap(floors[0].rooms[1], {stageW:1000,stageH:1000,vertex:{partIndex:0,vertexIndex:2}}, {x:55.2,y:30.3}, {shiftKey:false,altKey:false})`, ctx);
  assert.equal(vDragSnap.x,55);
  assert.equal(vDragSnap.y,30);
  assert.equal(vDragSnap.kind,'both-xy');
});
