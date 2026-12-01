const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const C=require('../room_core.js');
const concave=[{x:10,y:10},{x:30,y:10},{x:30,y:20},{x:20,y:20},{x:20,y:30},{x:10,y:30}];
const second=[{x:40,y:10},{x:45,y:10},{x:45,y:15},{x:40,y:15}];
const check=(status='Pending',note='')=>({id:'c1',text:'ตรวจ Sleeve',status,assignee:'MEP',dueDate:'2026-12-05',note,evidence:''});
function editorContext() {
  const context=vm.createContext({console,URLSearchParams,URL,Set,Map,Blob,Date,JSON,Number,Math,Promise,
    document:{addEventListener(){},querySelector(){return null;}},window:{location:{search:'',href:'http://localhost/'}},
    location:{search:''},localStorage:{getItem(){return null;}},sessionStorage:{getItem(){return null;}}});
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
  assert.equal(vm.runInContext('saveBuildingWorkspace(payload).ok',ctx),true);
  assert.equal(ctx.sheets.roomsSheet.rows[1][0],'other-room');
  const loaded=vm.runInContext("loadBuildingWorkspace('p','b').floors[0].rooms[0]",ctx);
  assert.equal(loaded.polygons.length,2);assert.equal(loaded.checkItems[0].assignee,'MEP');assert.equal(loaded.checklist,'เดิม');
  const exported=vm.runInContext("exportProjectRooms('p').rows.find(r=>r.code==='R1')",ctx);assert.equal(exported.checkItems[0].status,'Issue');assert.equal(exported.polygons.length,2);
  const saved=JSON.stringify(ctx.sheets.floorsSheet.rows);ctx.payload.floors[0].rooms[0].polygons=[[{x:-1,y:0},{x:0,y:1},{x:2,y:2}]];
  assert.throws(()=>vm.runInContext('saveBuildingWorkspace(payload)',ctx));assert.equal(JSON.stringify(ctx.sheets.floorsSheet.rows),saved);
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
test('schedule normalization clamps dueDate >= startDate, validates ISO dates, and packs 4 feature columns',()=>{
  const norm=C.schedule({assignee:' เอ ',startDate:'2026-12-10',dueDate:'2026-12-03',progress:150,discipline:' CORE '});
  assert.deepEqual(norm,{assignee:'เอ',startDate:'2026-12-10',dueDate:'2026-12-10',progress:100,discipline:'CORE'});
  assert.throws(()=>C.schedule({startDate:'2026-02-30'}));
  assert.equal(C.pack({schedule:norm}).length,4);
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
