/* Requires: npm install --prefix tmp/browser-tests --ignore-scripts playwright */
const {chromium}=require('../tmp/browser-tests/node_modules/playwright');
const fs=require('node:fs');
const assert=require('node:assert/strict');
const image='data:image/svg+xml;base64,'+Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="800"><rect width="1200" height="800" fill="white"/><path d="M144 96H480V200H300V360H144Z M600 96H720V200H600Z" fill="none" stroke="#334155" stroke-width="5"/><text x="150" y="70" font-size="24">BIM room geometry test</text></svg>').toString('base64');
const concave=[{x:12,y:12},{x:40,y:12},{x:40,y:25},{x:25,y:25},{x:25,y:45},{x:12,y:45}];
const fixture={floors:[{id:'floor-test',code:'TEST',name:'ชั้นทดสอบ',imageData:image,rooms:[{id:'legacy',code:'OLD',name:'ห้องเดิม',zone:'Zone A',x:70,y:10,w:10,h:10,status:'Pending',checklist:'บันทึกเดิม'}]}]};
const ai={rooms:[{code:'AI1',name:'ห้องจาก AI',zone:'Zone A',polygons:[concave],checklist:'ตรวจ Sleeve',review:{evidence:'ป้ายอยู่ด้านเหนือ Leader ลงมาภายในห้อง',labelPoint:{x:15,y:8},leaderPoint:{x:20,y:20}}},{code:'AI2',name:'ห้องที่ยังไม่ยืนยัน',x:60,y:50,w:10,h:10}]};
async function run(){
 const browser=await chromium.launch({executablePath:process.env.BIM_BROWSER || 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',headless:true});
 try {
 const context=await browser.newContext({viewport:{width:1440,height:1000},ignoreHTTPSErrors:true});
 const page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto('http://127.0.0.1:8138/index.html');
 await page.getByRole('button',{name:'เปิด Workspace →',exact:true}).click();
 await page.waitForFunction(()=>hasLoadedWorkspace && mainView==='workspace');
 await page.locator('#importJsonInput').setInputFiles({name:'fixture.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(fixture))});
 await page.waitForFunction(()=>getActiveFloor().rooms.length===1 && getActiveFloor().rooms[0].code==='OLD').catch(async e=>{console.log('IMPORT DEBUG',errors,await page.locator('#toast').innerText(),await page.evaluate(()=>({floor:getActiveFloor(),view:mainView})));await page.screenshot({path:'tmp/import-failure.png',fullPage:false});throw e;});
 await page.locator('#btnDrawPolygon').click();
 const stage=await page.locator('#planStage').boundingBox();
 for(const p of concave)await page.mouse.click(stage.x+stage.width*p.x/100,stage.y+stage.height*p.y/100);
 await page.getByRole('button',{name:'จบขอบเขต',exact:true}).click();
 assert.equal(await page.evaluate(()=>getSelectedRoom().polygons[0].length),6);
 const roomId=await page.evaluate(()=>getSelectedRoom().id);
 await page.getByRole('button',{name:'+ เพิ่มส่วนของห้องนี้',exact:true}).click();
 const stage2=await page.locator('#planStage').boundingBox();
 for(const p of [{x:50,y:12},{x:60,y:12},{x:60,y:25},{x:50,y:25}])await page.mouse.click(stage2.x+stage2.width*p.x/100,stage2.y+stage2.height*p.y/100);
 await page.getByRole('button',{name:'จบขอบเขต',exact:true}).click();
 assert.equal(await page.evaluate(()=>getSelectedRoom().polygons.length),2);assert.equal(await page.evaluate(()=>getSelectedRoom().id),roomId);
 const vertex=await page.locator('.vertex-handle').first().boundingBox();
 await page.mouse.move(vertex.x+vertex.width/2,vertex.y+vertex.height/2);await page.mouse.down();await page.mouse.move(vertex.x+vertex.width/2+8,vertex.y+vertex.height/2+5,{steps:4});await page.mouse.up();
 await page.getByRole('button',{name:'+ เพิ่มข้อ',exact:true}).click();
 await page.locator('#roomCheckItems').getByLabel('รายการตรวจ',{exact:true}).fill('ตรวจ Sleeve กับคาน');
 await page.locator('#roomCheckItems').getByLabel('ผู้รับผิดชอบ',{exact:true}).fill('MEP Coordinator');
 await page.locator('#roomCheckItems').getByLabel('ครบกำหนด',{exact:true}).fill('2026-12-05');
 await page.locator('#roomCheckItems').getByLabel('ผลตรวจ / รายละเอียดปัญหา',{exact:true}).fill('ตรวจโมเดลรอบ 2 แล้ว');
 await page.locator('#roomCheckItems').getByLabel('หลักฐาน (ลิงก์หรือเลขอ้างอิง)',{exact:true}).fill('https://example.com/issue-123');
 await page.locator('#roomCheckItems select').selectOption('Passed');
 assert.equal(await page.evaluate(()=>getSelectedRoom().status),'Cleared');
 await page.screenshot({path:'tmp/features-desktop.png',fullPage:false});
 console.log('PASS: canvas polygon drawing, multipart append, vertex editing and checklist completion');
 await page.evaluate(()=>persistWorkspaceNow());
 const before=await page.evaluate(()=>JSON.parse(JSON.stringify(floors)));
 await page.locator('#btnExportMenu').click();
 const downloadPromise=page.waitForEvent('download');await page.locator('#btnExportJson').click();const download=await downloadPromise;const json=JSON.parse(fs.readFileSync(await download.path(),'utf8'));
 assert.equal(json.floors[0].rooms.find(r=>r.id===roomId).polygons.length,2);assert.equal(json.floors[0].rooms.find(r=>r.id===roomId).checkItems[0].assignee,'MEP Coordinator');
 assert.equal(json.floors[0].rooms.find(r=>r.id===roomId).checkItems[0].evidence,'https://example.com/issue-123');
 const ids=await page.evaluate(()=>({p:activeProjectId,b:activeBuildingId}));
 await page.reload();await page.getByRole('button',{name:'เปิด Workspace →',exact:true}).click();
 await page.waitForFunction(()=>hasLoadedWorkspace && mainView==='workspace');
 assert.equal(await page.evaluate(id=>getActiveFloor().rooms.find(r=>r.id===id).polygons.length,roomId),2);
 console.log('PASS: JSON export and IndexedDB reload retain room IDs, polygons and inspection details');
 const openReview=async()=>{await page.locator('#btnOpenAi').click();await page.locator('[data-ai-tab="subscribe"]').click();await page.locator('#aiSubJsonInput').fill(JSON.stringify(ai));await page.locator('#btnRunAi').click();await page.locator('#aiReviewModal').waitFor({state:'visible'});};
 await openReview();assert.equal(await page.evaluate(()=>getActiveFloor().rooms.length),2);
 await page.locator('#aiReviewModal').getByRole('button',{name:'ยกเลิก',exact:true}).click();assert.equal(await page.evaluate(()=>getActiveFloor().rooms.length),2);
 await openReview();await page.locator('#aiReviewModal').getByRole('button',{name:'ขยายห้องที่เลือก',exact:true}).click();
 await page.locator('#aiReviewModal').getByRole('button',{name:'ยืนยันห้องนี้และเลือกนำเข้า',exact:true}).click();
 assert.equal(await page.locator('#btnCommitAiReview').isDisabled(),true);
 await page.screenshot({path:'tmp/ai-review-desktop.png',fullPage:false});
 await page.setViewportSize({width:390,height:844});await page.screenshot({path:'tmp/ai-review-mobile.png',fullPage:false});
 assert.equal(await page.evaluate(()=>document.querySelector('.review-dialog').scrollWidth<=document.querySelector('.review-dialog').clientWidth+1),true);
 await page.locator('#aiReviewReplaceAck').check();await page.locator('#btnCommitAiReview').click();
 if(!await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)){console.log('MOBILE OVERFLOW',await page.evaluate(()=>({width:innerWidth,scroll:document.documentElement.scrollWidth,elements:[...document.querySelectorAll('body *')].map(e=>({id:e.id,tag:e.tagName,cls:typeof e.className==='string'?e.className:'',x:e.getBoundingClientRect().x,right:e.getBoundingClientRect().right,w:e.getBoundingClientRect().width})).filter(e=>e.right>innerWidth+1&&e.x>=0&&e.w>0).slice(0,35)})));await page.screenshot({path:'tmp/mobile-workspace-overflow.png',fullPage:false});}
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
 assert.equal(await page.evaluate(()=>getActiveFloor().rooms.length),1);assert.equal(await page.evaluate(()=>getActiveFloor().rooms[0].code),'AI1');
 console.log('PASS: AI cancellation, verification gate, replace acknowledgement, selective import and narrow modal');
 await page.setViewportSize({width:1440,height:1000});
 // Read-only editor mode must preserve shape while hiding drawing/editing actions.
 await page.evaluate(()=>setViewerMode(true));assert.equal(await page.locator('#btnDrawPolygon').isVisible(),false);
 assert.equal(await page.locator('.vertex-handle').count(),0);assert.equal(await page.locator('.shape-box polygon').count(),1);
 // Exercise the separate Viewer/Report pages against the same mocked GAS response used by their live bridge.
 const data={project:{id:ids.p,code:'P',name:'Test',buildings:[{id:ids.b,code:'B'}]},building:{id:ids.b,code:'B'},floors:before};
 const mockBridge=({project,building,floors})=>{
   const result={loadCatalog:{projects:[project]},loadBuildingWorkspace:{project,building,floors},exportProjectRooms:{project,rows:floors.flatMap(f=>f.rooms.map(r=>({...r,floorName:f.name,projectCode:'P',buildingCode:'B',buildingName:'Building'})))}};
   window.google={script:{run:new Proxy({}, {get(_,name){if(name==='withSuccessHandler')return cb=>{window.__gasOk=cb;return window.google.script.run;};if(name==='withFailureHandler')return ()=>window.google.script.run;return ()=>setTimeout(()=>window.__gasOk(result[name]),0);}})}};
 };
 const viewer=await context.newPage();viewer.on('pageerror',e=>errors.push(e.message));await viewer.addInitScript(mockBridge,data);await viewer.goto('http://127.0.0.1:8138/page_viewer.html');
 await viewer.waitForFunction(()=>document.querySelectorAll('.shape-box polygon').length===2);
 await viewer.locator('.shape-box polygon').nth(1).click();assert.match(await viewer.locator('#viewerDrawerBody').innerText(),/MEP Coordinator/);assert.equal(await viewer.locator('.vertex-handle').count(),0);
 await viewer.waitForTimeout(300);await viewer.screenshot({path:'tmp/viewer-desktop.png',fullPage:false});
 await viewer.setViewportSize({width:390,height:844});assert.equal(await viewer.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
 const report=await context.newPage();report.on('pageerror',e=>errors.push(e.message));await report.addInitScript(mockBridge,data);await report.goto('http://127.0.0.1:8138/page_report.html');
 await report.waitForFunction(()=>document.body.innerText.includes('MEP Coordinator'));await report.screenshot({path:'tmp/report-desktop.png',fullPage:false});
 await report.locator('#repSearchInput').fill('MEP Coordinator');assert.equal(await report.evaluate(()=>getFilteredRows().length),1);
 assert.deepEqual(errors,[]);console.log('PASS: read-only editor, standalone Viewer, printable report and no browser runtime errors');
 } finally {await browser.close();}
}
run().catch(e=>{console.error(e);process.exitCode=1;});
