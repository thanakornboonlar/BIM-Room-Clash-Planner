/**
 * ============================================================================
 * BIM Room Highlighter & Clash Sequence Planner v2.0.0 — Google Apps Script Backend
 * ============================================================================
 * ความสามารถหลัก (v2.0.0 Multi-Project & Multi-Building):
 * 1. เสิร์ฟหน้าเว็บแอป (index.html) รองรับ Google Sites Embed และ URL Deep-Link (?project=&building=&floor=&mode=view)
 * 2. ฐานข้อมูล Google Sheets 4 แท็บ: Projects, Buildings, Floors, Rooms_Schedule (Auto-Migrate จาก v1 อัตโนมัติ)
 * 3. จัดเก็บแปลน Google Drive แยกโฟลเดอร์ย่อยตามโครงการ/อาคาร พร้อม Scoped Save + Optimistic Lock
 * 4. ซ่อน AI API Key ไว้หลังบ้านผ่าน Script Properties และเรียก API ด้วย UrlFetchApp
 * ============================================================================
 */

const APP_VERSION = 'v2.0.0';
const SHEET_NAME_PROJECTS = 'Projects';
const SHEET_NAME_BUILDINGS = 'Buildings';
const SHEET_NAME_FLOORS = 'Floors';
const SHEET_NAME_ROOMS = 'Rooms_Schedule';
const DEFAULT_DRIVE_FOLDER_NAME = 'BIM_Room_Highlighter_Plans';
const DEFAULT_PROJECT_ID = 'prj_default';
const DEFAULT_BUILDING_ID = 'bld_default';

const HEADERS_PROJECTS = [
  'ProjectID', 'ProjectCode', 'ProjectName', 'Client', 'Status',
  'DriveFolderId', 'CreatedAt', 'UpdatedAt', 'UpdatedBy', 'Revision'
];

const HEADERS_BUILDINGS = [
  'BuildingID', 'ProjectID', 'BuildingCode', 'BuildingName', 'SortOrder',
  'DriveFolderId', 'UpdatedAt', 'UpdatedBy', 'Revision'
];

const HEADERS_FLOORS = [
  'FloorID', 'ProjectID', 'BuildingID', 'FloorCode', 'FloorName',
  'SortOrder', 'DriveFileId', 'UpdatedAt', 'UpdatedBy'
];

const HEADERS_ROOMS = [
  'RoomID', 'ProjectID', 'BuildingID', 'FloorID', 'ProjectCode', 'BuildingCode',
  'FloorName', 'Code', 'RoomName', 'Color', 'X', 'Y', 'W', 'H',
  'GridLine', 'Phase', 'Status', 'Checklist', 'UpdatedAt', 'UpdatedBy'
];

const PROVIDER_KEY_MAP = {
  gemini: 'GEMINI_API_KEY',
  deepseek: 'DEEPSEEK_API_KEY',
  openai: 'OPENAI_API_KEY',
  anthropic: 'ANTHROPIC_API_KEY',
  openrouter: 'OPENROUTER_API_KEY',
  custom: 'CUSTOM_API_KEY'
};

/**
 * จุดเริ่มต้นของ Web App — ฉีดพารามิเตอร์ Deep-Link (?project=&building=&floor=&mode=view) ลงใน index.html
 */
function doGet(e) {
  const params = (e && e.parameter) || {};
  const initParams = {
    project: String(params.project || '').trim(),
    building: String(params.building || '').trim(),
    floor: String(params.floor || '').trim(),
    mode: String(params.mode || '').trim()
  };

  let html = HtmlService.createHtmlOutputFromFile('index').getContent();
  const safeJson = JSON.stringify(initParams).replace(/</g, '\\u003c');
  html = html.replace(
    '/*__GAS_INIT_PARAMS__*/null',
    '/*__GAS_INIT_PARAMS__*/' + safeJson
  );

  return HtmlService.createHtmlOutput(html)
    .setTitle('BIM Room Highlighter & Clash Sequence Planner')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL)
    .addMetaTag('viewport', 'width=device-width, initial-scale=1.0');
}

/**
 * เพิ่มเมนูช่วยจัดการใน Google Sheets (กรณีสร้างสคริปต์ผูกติดกับไฟล์ Sheet)
 */
function onOpen() {
  try {
    SpreadsheetApp.getUi()
      .createMenu('BIM Room Planner')
      .addItem('สร้าง/อัปเกรดแท็บฐานข้อมูล v2 และโฟลเดอร์ Drive', 'setupWorkspaceResources')
      .addToUi();
  } catch (err) {
    // ข้ามหากรันจากบริบทที่ไม่มี UI ของ Google Sheets
  }
}

/**
 * เตรียม Google Sheets (4 แท็บ + Migration) และโฟลเดอร์ Google Drive
 */
function setupWorkspaceResources() {
  const ss = getTargetSpreadsheet_();
  ensureDatabaseSheets_(ss);
  const folder = getTargetDriveFolder_();
  return {
    ok: true,
    appVersion: APP_VERSION,
    spreadsheetUrl: ss.getUrl(),
    folderUrl: folder.getUrl()
  };
}

/**
 * ดึง Google Spreadsheet เป้าหมาย (รองรับทั้ง Container-bound และ Standalone)
 */
function getTargetSpreadsheet_() {
  const props = PropertiesService.getScriptProperties();
  const savedId = props.getProperty('SPREADSHEET_ID');
  if (savedId) {
    return SpreadsheetApp.openById(savedId);
  }

  const active = SpreadsheetApp.getActiveSpreadsheet();
  if (active) {
    props.setProperty('SPREADSHEET_ID', active.getId());
    return active;
  }

  const created = SpreadsheetApp.create('BIM Room Highlighter Database');
  props.setProperty('SPREADSHEET_ID', created.getId());
  return created;
}

/**
 * ดึงหรือสร้างโฟลเดอร์หลัก Google Drive สำหรับเก็บรูปแปลน
 */
function getTargetDriveFolder_() {
  const props = PropertiesService.getScriptProperties();
  const savedFolderId = props.getProperty('DRIVE_FOLDER_ID');
  if (savedFolderId) {
    try {
      const f = DriveApp.getFolderById(savedFolderId);
      if (!f.isTrashed || !f.isTrashed()) return f;
    } catch (e) {
      // โฟลเดอร์เดิมอาจถูกลบ ให้สร้างใหม่ด้านล่าง
    }
  }

  const existing = DriveApp.getFoldersByName(DEFAULT_DRIVE_FOLDER_NAME);
  if (existing.hasNext()) {
    const folder = existing.next();
    props.setProperty('DRIVE_FOLDER_ID', folder.getId());
    return folder;
  }

  const created = DriveApp.createFolder(DEFAULT_DRIVE_FOLDER_NAME);
  props.setProperty('DRIVE_FOLDER_ID', created.getId());
  return created;
}

function sanitizeDriveName_(name, fallback) {
  const clean = String(name || fallback || 'folder')
    .replace(/[\\/:*?"<>|]/g, '_')
    .trim()
    .slice(0, 64);
  return clean || String(fallback || 'folder');
}

function getOrCreateChildFolder_(parentFolder, name, savedId) {
  if (savedId) {
    try {
      const existingById = DriveApp.getFolderById(savedId);
      if (!existingById.isTrashed || !existingById.isTrashed()) {
        return existingById;
      }
    } catch (e) {
      // สร้างใหม่ด้านล่างหากโฟลเดอร์เดิมถูกลบ
    }
  }

  const safeName = sanitizeDriveName_(name, 'Folder');
  if (typeof parentFolder.getFoldersByName === 'function') {
    const it = parentFolder.getFoldersByName(safeName);
    if (it.hasNext()) {
      return it.next();
    }
  }
  return parentFolder.createFolder(safeName);
}

/**
 * อ่านอีเมลผู้ใช้งานปัจจุบันอย่างปลอดภัย
 */
function getSafeUserEmail_() {
  try {
    return Session.getActiveUser().getEmail() || 'web-user';
  } catch (e) {
    return 'web-user';
  }
}

/**
 * ปัดเศษพิกัดเปอร์เซ็นต์ให้อยู่ในช่วงที่กำหนด โดยรองรับค่า 0 อย่างถูกต้อง
 */
function roundCoord_(val, fallback, min, max) {
  if (val === '' || val === null || val === undefined) return fallback;
  const num = Number(val);
  if (!isFinite(num)) return fallback;
  const clamped = Math.max(min, Math.min(max, num));
  return Math.round(clamped * 10) / 10;
}

function formatHeaderRow_(sheet, headers, bgColor) {
  sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
  sheet.getRange(1, 1, 1, headers.length)
    .setFontWeight('bold')
    .setBackground(bgColor)
    .setFontColor('#ffffff');
  sheet.setFrozenRows(1);
}

function writeSheetDataRows_(sheet, colCount, rows) {
  const lastRow = sheet.getLastRow();
  if (lastRow > 1) {
    sheet.getRange(2, 1, lastRow - 1, colCount).clearContent();
  }
  if (rows.length > 0) {
    sheet.getRange(2, 1, rows.length, colCount).setValues(rows);
  }
}

function ensureDefaultProjectAndBuilding_(projectsSheet, buildingsSheet) {
  const nowIso = new Date().toISOString();
  const userEmail = getSafeUserEmail_();

  let hasDefaultProject = false;
  const projLast = projectsSheet.getLastRow();
  if (projLast >= 2) {
    const pVals = projectsSheet.getRange(2, 1, projLast - 1, HEADERS_PROJECTS.length).getValues();
    hasDefaultProject = pVals.some(r => String(r[0] || '').trim() === DEFAULT_PROJECT_ID);
  }
  if (!hasDefaultProject) {
    const targetRow = Math.max(2, projectsSheet.getLastRow() + 1);
    projectsSheet.getRange(targetRow, 1, 1, HEADERS_PROJECTS.length).setValues([[
      DEFAULT_PROJECT_ID, 'PRJ-01', 'โครงการเริ่มต้น', '', 'Active', '', nowIso, nowIso, userEmail, 1
    ]]);
  }

  let hasDefaultBuilding = false;
  const bldLast = buildingsSheet.getLastRow();
  if (bldLast >= 2) {
    const bVals = buildingsSheet.getRange(2, 1, bldLast - 1, HEADERS_BUILDINGS.length).getValues();
    hasDefaultBuilding = bVals.some(r => String(r[0] || '').trim() === DEFAULT_BUILDING_ID);
  }
  if (!hasDefaultBuilding) {
    const targetRow = Math.max(2, buildingsSheet.getLastRow() + 1);
    buildingsSheet.getRange(targetRow, 1, 1, HEADERS_BUILDINGS.length).setValues([[
      DEFAULT_BUILDING_ID, DEFAULT_PROJECT_ID, 'BLD-01', 'อาคารหลัก (Building 1)', 1, '', nowIso, userEmail, 1
    ]]);
  }
}

/**
 * ตรวจสอบ สร้าง และ Auto-Migrate ฐานข้อมูลจาก v1 (2 แท็บ) -> v2 (4 แท็บ) โดยข้อมูลเดิมไม่สูญหาย
 */
function ensureDatabaseSheets_(ss) {
  let projectsSheet = ss.getSheetByName(SHEET_NAME_PROJECTS);
  if (!projectsSheet) {
    projectsSheet = ss.insertSheet(SHEET_NAME_PROJECTS);
    formatHeaderRow_(projectsSheet, HEADERS_PROJECTS, '#0f172a');
  }

  let buildingsSheet = ss.getSheetByName(SHEET_NAME_BUILDINGS);
  if (!buildingsSheet) {
    buildingsSheet = ss.insertSheet(SHEET_NAME_BUILDINGS);
    formatHeaderRow_(buildingsSheet, HEADERS_BUILDINGS, '#1e293b');
  }

  let floorsSheet = ss.getSheetByName(SHEET_NAME_FLOORS);
  let migratedFloorIdMap = {};
  if (!floorsSheet) {
    floorsSheet = ss.insertSheet(SHEET_NAME_FLOORS);
    formatHeaderRow_(floorsSheet, HEADERS_FLOORS, '#1e293b');
  } else {
    const flCols = Math.max(2, floorsSheet.getLastColumn ? floorsSheet.getLastColumn() : 5);
    const flHead = floorsSheet.getRange(1, 1, 1, flCols).getValues()[0];
    if (String(flHead[1] || '').trim() !== 'ProjectID') {
      ensureDefaultProjectAndBuilding_(projectsSheet, buildingsSheet);
      const flLastRow = floorsSheet.getLastRow();
      const oldFloorRows = flLastRow >= 2
        ? floorsSheet.getRange(2, 1, flLastRow - 1, 5).getValues()
        : [];
      const nowIso = new Date().toISOString();
      const userEmail = getSafeUserEmail_();
      const newFloorRows = [];

      oldFloorRows.forEach((row, idx) => {
        const fid = String(row[0] || '').trim();
        if (!fid) return;
        const fname = String(row[1] || ('ชั้น ' + (idx + 1)));
        migratedFloorIdMap[fid] = fname;
        newFloorRows.push([
          fid,
          DEFAULT_PROJECT_ID,
          DEFAULT_BUILDING_ID,
          'FL' + String(idx + 1).padStart(2, '0'),
          fname,
          idx + 1,
          String(row[2] || '').trim(),
          String(row[3] || nowIso),
          String(row[4] || userEmail)
        ]);
      });

      if (flLastRow > 0) {
        floorsSheet.getRange(1, 1, flLastRow, Math.max(flCols, HEADERS_FLOORS.length)).clearContent();
      }
      formatHeaderRow_(floorsSheet, HEADERS_FLOORS, '#1e293b');
      if (newFloorRows.length > 0) {
        floorsSheet.getRange(2, 1, newFloorRows.length, HEADERS_FLOORS.length).setValues(newFloorRows);
      }
    }
  }

  let roomsSheet = ss.getSheetByName(SHEET_NAME_ROOMS);
  if (!roomsSheet) {
    roomsSheet = ss.insertSheet(SHEET_NAME_ROOMS);
    formatHeaderRow_(roomsSheet, HEADERS_ROOMS, '#312e81');
  } else {
    const rmCols = Math.max(2, roomsSheet.getLastColumn ? roomsSheet.getLastColumn() : 14);
    const rmHead = roomsSheet.getRange(1, 1, 1, rmCols).getValues()[0];
    if (String(rmHead[0] || '').trim() !== 'RoomID') {
      ensureDefaultProjectAndBuilding_(projectsSheet, buildingsSheet);
      const rmLastRow = roomsSheet.getLastRow();
      const oldRoomRows = rmLastRow >= 2
        ? roomsSheet.getRange(2, 1, rmLastRow - 1, 14).getValues()
        : [];
      const nowIso = new Date().toISOString();
      const userEmail = getSafeUserEmail_();
      const newRoomRows = [];

      oldRoomRows.forEach((row, idx) => {
        const fid = String(row[0] || '').trim();
        if (!fid) return;
        const fname = String(row[1] || migratedFloorIdMap[fid] || '');
        const rid = String(row[2] || ('r-' + Date.now() + '-' + idx)).trim();
        newRoomRows.push([
          rid,
          DEFAULT_PROJECT_ID,
          DEFAULT_BUILDING_ID,
          fid,
          'PRJ-01',
          'BLD-01',
          fname,
          String(row[3] || ('R' + (idx + 1))),
          String(row[4] || ''),
          String(row[5] || '#2563eb'),
          roundCoord_(row[6], 10, 0, 98),
          roundCoord_(row[7], 10, 0, 98),
          roundCoord_(row[8], 20, 2, 100),
          roundCoord_(row[9], 15, 2, 100),
          String(row[10] || ''),
          String(row[11] || ''),
          'Pending',
          String(row[12] || ''),
          String(row[13] || nowIso),
          userEmail
        ]);
      });

      if (rmLastRow > 0) {
        roomsSheet.getRange(1, 1, rmLastRow, Math.max(rmCols, HEADERS_ROOMS.length)).clearContent();
      }
      formatHeaderRow_(roomsSheet, HEADERS_ROOMS, '#312e81');
      if (newRoomRows.length > 0) {
        roomsSheet.getRange(2, 1, newRoomRows.length, HEADERS_ROOMS.length).setValues(newRoomRows);
      }
    }
  }

  // กรณีสร้างไฟล์ใหม่เอี่ยมที่ยังไม่มีโครงการใด ๆ เลย ให้สร้างโครงการเริ่มต้น 1 โครงการ
  if (projectsSheet.getLastRow() < 2) {
    ensureDefaultProjectAndBuilding_(projectsSheet, buildingsSheet);
  }

  return { projectsSheet, buildingsSheet, floorsSheet, roomsSheet };
}

/**
 * สร้างหรือดึงโฟลเดอร์ย่อยตามลำดับชั้นโครงการ/อาคาร และบันทึก DriveFolderId กลับลง Sheet
 */
function ensureBuildingDriveFolder_(ss, projectId, buildingId) {
  const { projectsSheet, buildingsSheet } = ensureDatabaseSheets_(ss);
  const rootFolder = getTargetDriveFolder_();

  const pLast = projectsSheet.getLastRow();
  const pRows = pLast >= 2 ? projectsSheet.getRange(2, 1, pLast - 1, HEADERS_PROJECTS.length).getValues() : [];
  let pRowIndex = -1;
  let pData = null;
  for (let i = 0; i < pRows.length; i++) {
    if (String(pRows[i][0] || '').trim() === String(projectId)) {
      pRowIndex = i + 2;
      pData = pRows[i];
      break;
    }
  }
  if (!pData) {
    return { projectFolder: rootFolder, buildingFolder: rootFolder };
  }

  const projLabel = `[${String(pData[1] || 'PRJ').trim()}] ${String(pData[2] || 'Project').trim()}`;
  const projectFolder = getOrCreateChildFolder_(rootFolder, projLabel, String(pData[5] || '').trim());
  const projectFolderId = projectFolder.getId();
  if (String(pData[5] || '').trim() !== projectFolderId) {
    projectsSheet.getRange(pRowIndex, 6, 1, 1).setValues([[projectFolderId]]);
  }

  const bLast = buildingsSheet.getLastRow();
  const bRows = bLast >= 2 ? buildingsSheet.getRange(2, 1, bLast - 1, HEADERS_BUILDINGS.length).getValues() : [];
  let bRowIndex = -1;
  let bData = null;
  for (let j = 0; j < bRows.length; j++) {
    if (String(bRows[j][0] || '').trim() === String(buildingId) &&
        String(bRows[j][1] || '').trim() === String(projectId)) {
      bRowIndex = j + 2;
      bData = bRows[j];
      break;
    }
  }
  if (!bData) {
    return { projectFolder, buildingFolder: projectFolder };
  }

  const bldLabel = `${String(bData[2] || 'BLD').trim()}_${String(bData[3] || 'Building').trim()}`;
  const buildingFolder = getOrCreateChildFolder_(projectFolder, bldLabel, String(bData[5] || '').trim());
  const buildingFolderId = buildingFolder.getId();
  if (String(bData[5] || '').trim() !== buildingFolderId) {
    buildingsSheet.getRange(bRowIndex, 6, 1, 1).setValues([[buildingFolderId]]);
  }

  return { projectFolder, buildingFolder };
}

/**
 * ตรวจสอบสถานะหลังบ้านและแจ้งว่ามี API Key ค่ายใดถูกตั้งค่าไว้แล้วบ้าง
 */
function getServerStatus() {
  const props = PropertiesService.getScriptProperties();
  const configuredProviders = {};
  Object.keys(PROVIDER_KEY_MAP).forEach(provider => {
    const val = props.getProperty(PROVIDER_KEY_MAP[provider]);
    configuredProviders[provider] = Boolean(val && val.trim().length > 0);
  });

  const ss = getTargetSpreadsheet_();
  const folder = getTargetDriveFolder_();
  let webAppUrl = '';
  try {
    webAppUrl = ScriptApp.getService().getUrl() || '';
  } catch (e) {
    webAppUrl = '';
  }

  return {
    ok: true,
    isGas: true,
    appVersion: APP_VERSION,
    configuredProviders: configuredProviders,
    spreadsheetUrl: ss.getUrl(),
    folderUrl: folder.getUrl(),
    webAppUrl: webAppUrl,
    userEmail: getSafeUserEmail_()
  };
}

/**
 * โหลดรายชื่อโครงการ อาคาร และสรุปจำนวนชั้น/ห้องทั้งหมดสำหรับหน้า Project Hub
 */
function loadCatalog() {
  const ss = getTargetSpreadsheet_();
  const { projectsSheet, buildingsSheet, floorsSheet, roomsSheet } = ensureDatabaseSheets_(ss);
  const folder = getTargetDriveFolder_();

  const pRows = projectsSheet.getLastRow() >= 2
    ? projectsSheet.getRange(2, 1, projectsSheet.getLastRow() - 1, HEADERS_PROJECTS.length).getValues()
    : [];
  const bRows = buildingsSheet.getLastRow() >= 2
    ? buildingsSheet.getRange(2, 1, buildingsSheet.getLastRow() - 1, HEADERS_BUILDINGS.length).getValues()
    : [];
  const fRows = floorsSheet.getLastRow() >= 2
    ? floorsSheet.getRange(2, 1, floorsSheet.getLastRow() - 1, HEADERS_FLOORS.length).getValues()
    : [];
  const rRows = roomsSheet.getLastRow() >= 2
    ? roomsSheet.getRange(2, 1, roomsSheet.getLastRow() - 1, HEADERS_ROOMS.length).getValues()
    : [];

  const floorCountByBld = {};
  fRows.forEach(row => {
    const bid = String(row[2] || '').trim();
    if (!bid) return;
    floorCountByBld[bid] = (floorCountByBld[bid] || 0) + 1;
  });

  const roomStatsByBld = {};
  rRows.forEach(row => {
    const bid = String(row[2] || '').trim();
    if (!bid) return;
    if (!roomStatsByBld[bid]) {
      roomStatsByBld[bid] = { total: 0, cleared: 0 };
    }
    roomStatsByBld[bid].total += 1;
    if (String(row[16] || '').trim() === 'Cleared') {
      roomStatsByBld[bid].cleared += 1;
    }
  });

  const bldByProj = {};
  bRows.forEach((row, idx) => {
    const bid = String(row[0] || '').trim();
    const pid = String(row[1] || '').trim();
    if (!bid || !pid) return;
    const stats = roomStatsByBld[bid] || { total: 0, cleared: 0 };
    const bldObj = {
      id: bid,
      projectId: pid,
      code: String(row[2] || 'BLD'),
      name: String(row[3] || 'อาคาร'),
      sortOrder: Number(row[4]) || (idx + 1),
      driveFolderId: String(row[5] || '').trim(),
      updatedAt: String(row[6] || ''),
      updatedBy: String(row[7] || ''),
      revision: Number(row[8]) || 1,
      floorCount: floorCountByBld[bid] || 0,
      roomCount: stats.total,
      clearedCount: stats.cleared
    };
    if (!bldByProj[pid]) bldByProj[pid] = [];
    bldByProj[pid].push(bldObj);
  });

  Object.keys(bldByProj).forEach(pid => {
    bldByProj[pid].sort((a, b) => a.sortOrder - b.sortOrder);
  });

  const projects = [];
  pRows.forEach(row => {
    const pid = String(row[0] || '').trim();
    if (!pid) return;
    const buildings = bldByProj[pid] || [];
    let floorCount = 0;
    let roomCount = 0;
    let clearedCount = 0;
    buildings.forEach(b => {
      floorCount += b.floorCount;
      roomCount += b.roomCount;
      clearedCount += b.clearedCount;
    });
    projects.push({
      id: pid,
      code: String(row[1] || 'PRJ'),
      name: String(row[2] || 'โครงการ'),
      client: String(row[3] || ''),
      status: String(row[4] || 'Active'),
      driveFolderId: String(row[5] || '').trim(),
      createdAt: String(row[6] || ''),
      updatedAt: String(row[7] || ''),
      updatedBy: String(row[8] || ''),
      revision: Number(row[9]) || 1,
      buildings: buildings,
      floorCount: floorCount,
      roomCount: roomCount,
      clearedCount: clearedCount
    });
  });

  return {
    ok: true,
    appVersion: APP_VERSION,
    projects: projects,
    spreadsheetUrl: ss.getUrl(),
    folderUrl: folder.getUrl()
  };
}

/**
 * โหลดข้อมูลชั้นและห้องเฉพาะของอาคารที่เลือก (พร้อมรูปแปลนชั้นแรกจาก Drive)
 */
function loadBuildingWorkspace(projectId, buildingId) {
  const catalog = loadCatalog();
  const projects = catalog.projects || [];
  let targetProject = projects.find(p => p.id === String(projectId || '').trim()) || projects[0] || null;
  if (!targetProject) {
    return {
      ok: true,
      hasData: false,
      project: null,
      building: null,
      floors: [],
      spreadsheetUrl: catalog.spreadsheetUrl,
      folderUrl: catalog.folderUrl
    };
  }

  let targetBuilding = targetProject.buildings.find(b => b.id === String(buildingId || '').trim()) || targetProject.buildings[0] || null;
  if (!targetBuilding) {
    return {
      ok: true,
      hasData: false,
      project: targetProject,
      building: null,
      floors: [],
      spreadsheetUrl: catalog.spreadsheetUrl,
      folderUrl: catalog.folderUrl
    };
  }

  const ss = getTargetSpreadsheet_();
  const { floorsSheet, roomsSheet } = ensureDatabaseSheets_(ss);

  const fRows = floorsSheet.getLastRow() >= 2
    ? floorsSheet.getRange(2, 1, floorsSheet.getLastRow() - 1, HEADERS_FLOORS.length).getValues()
    : [];
  const floorMap = {};
  const floors = [];

  fRows.forEach((row, idx) => {
    const fid = String(row[0] || '').trim();
    const bid = String(row[2] || '').trim();
    if (!fid || bid !== targetBuilding.id) return;
    const flObj = {
      id: fid,
      code: String(row[3] || ('FL' + String(floors.length + 1).padStart(2, '0'))),
      name: String(row[4] || 'ไม่ระบุชื่อชั้น'),
      sortOrder: Number(row[5]) || (idx + 1),
      driveFileId: String(row[6] || '').trim(),
      imageData: '',
      rooms: []
    };
    floorMap[fid] = flObj;
    floors.push(flObj);
  });

  floors.sort((a, b) => a.sortOrder - b.sortOrder);

  const rRows = roomsSheet.getLastRow() >= 2
    ? roomsSheet.getRange(2, 1, roomsSheet.getLastRow() - 1, HEADERS_ROOMS.length).getValues()
    : [];
  rRows.forEach((row, idx) => {
    const bid = String(row[2] || '').trim();
    const fid = String(row[3] || '').trim();
    if (bid !== targetBuilding.id) return;
    const targetFloor = floorMap[fid];
    if (!targetFloor) return;
    targetFloor.rooms.push({
      id: String(row[0] || ('r-' + Date.now() + '-' + idx)).trim(),
      code: String(row[7] || `R${targetFloor.rooms.length + 1}`),
      name: String(row[8] || ''),
      color: String(row[9] || '#2563eb'),
      x: roundCoord_(row[10], 10, 0, 98),
      y: roundCoord_(row[11], 10, 0, 98),
      w: roundCoord_(row[12], 20, 2, 100),
      h: roundCoord_(row[13], 15, 2, 100),
      grid: String(row[14] || ''),
      phase: String(row[15] || ''),
      status: String(row[16] || 'Pending'),
      checklist: String(row[17] || '')
    });
  });

  if (floors.length > 0 && floors[0].driveFileId) {
    try {
      const imgRes = getDriveImageBase64(floors[0].driveFileId);
      if (imgRes && imgRes.dataUrl) {
        floors[0].imageData = imgRes.dataUrl;
      }
    } catch (e) {
      // ข้ามหากไฟล์รูปถูกลบไปแล้ว
    }
  }

  return {
    ok: true,
    hasData: floors.length > 0,
    project: targetProject,
    building: targetBuilding,
    floors: floors,
    spreadsheetUrl: catalog.spreadsheetUrl,
    folderUrl: catalog.folderUrl
  };
}

/**
 * Scoped Save — บันทึกเฉพาะข้อมูลของอาคาร (projectId + buildingId) โดยไม่ทับข้อมูลอาคารหรือโครงการอื่น
 */
function saveBuildingWorkspace(req) {
  if (!req || !req.projectId || !req.buildingId || !Array.isArray(req.floors)) {
    throw new Error('ข้อมูลที่จะบันทึกไม่ครบถ้วน (ต้องระบุ projectId, buildingId และ floors)');
  }

  const projectId = String(req.projectId).trim();
  const buildingId = String(req.buildingId).trim();

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) {
    throw new Error('มีสมาชิกคนอื่นกำลังบันทึกข้อมูลอยู่ กรุณาลองใหม่อีกครั้งในอีกสักครู่');
  }

  try {
    const ss = getTargetSpreadsheet_();
    const { projectsSheet, buildingsSheet, floorsSheet, roomsSheet } = ensureDatabaseSheets_(ss);
    const rootFolder = getTargetDriveFolder_();
    const nowIso = new Date().toISOString();
    const userEmail = getSafeUserEmail_();

    // หา Project
    const pLast = projectsSheet.getLastRow();
    const pRows = pLast >= 2 ? projectsSheet.getRange(2, 1, pLast - 1, HEADERS_PROJECTS.length).getValues() : [];
    let pRowIndex = -1;
    let pRow = null;
    for (let i = 0; i < pRows.length; i++) {
      if (String(pRows[i][0] || '').trim() === projectId) {
        pRowIndex = i + 2;
        pRow = pRows[i];
        break;
      }
    }
    if (!pRow) throw new Error('ไม่พบโครงการที่ต้องการบันทึก: ' + projectId);
    const projectCode = String(pRow[1] || 'PRJ');

    // หา Building และตรวจสอบ Optimistic Lock
    const bLast = buildingsSheet.getLastRow();
    const bRows = bLast >= 2 ? buildingsSheet.getRange(2, 1, bLast - 1, HEADERS_BUILDINGS.length).getValues() : [];
    let bRowIndex = -1;
    let bRow = null;
    for (let j = 0; j < bRows.length; j++) {
      if (String(bRows[j][0] || '').trim() === buildingId &&
          String(bRows[j][1] || '').trim() === projectId) {
        bRowIndex = j + 2;
        bRow = bRows[j];
        break;
      }
    }
    if (!bRow) throw new Error('ไม่พบอาคารที่ต้องการบันทึก: ' + buildingId);

    const serverUpdatedAt = String(bRow[6] || '').trim();
    const serverUpdatedBy = String(bRow[7] || '').trim();
    if (req.expectedUpdatedAt && serverUpdatedAt &&
        String(req.expectedUpdatedAt).trim() !== serverUpdatedAt &&
        !req.forceOverwrite) {
      return {
        ok: false,
        conflict: true,
        serverUpdatedAt: serverUpdatedAt,
        serverUpdatedBy: serverUpdatedBy
      };
    }

    const buildingCode = String(bRow[2] || 'BLD');

    // 1. Scoped update แท็บ Floors (คงแถวของอาคารอื่นไว้ทั้งหมด)
    const fLast = floorsSheet.getLastRow();
    const existingFloors = fLast >= 2 ? floorsSheet.getRange(2, 1, fLast - 1, HEADERS_FLOORS.length).getValues() : [];
    const preservedFloors = existingFloors.filter(row => String(row[2] || '').trim() !== buildingId && String(row[0] || '').trim() !== '');
    const newFloorRows = req.floors.map((f, idx) => [
      String(f.id || ('fl_' + Date.now() + '_' + idx)),
      projectId,
      buildingId,
      String(f.code || ('FL' + String(idx + 1).padStart(2, '0'))),
      String(f.name || ('ชั้น ' + (idx + 1))),
      idx + 1,
      String(f.driveFileId || ''),
      nowIso,
      userEmail
    ]);
    writeSheetDataRows_(floorsSheet, HEADERS_FLOORS.length, preservedFloors.concat(newFloorRows));

    // 2. Scoped update แท็บ Rooms_Schedule
    const rLast = roomsSheet.getLastRow();
    const existingRooms = rLast >= 2 ? roomsSheet.getRange(2, 1, rLast - 1, HEADERS_ROOMS.length).getValues() : [];
    const preservedRooms = existingRooms.filter(row => String(row[2] || '').trim() !== buildingId && String(row[0] || '').trim() !== '');
    const newRoomRows = [];
    req.floors.forEach((f, fIdx) => {
      const fid = String(f.id || ('fl_' + Date.now() + '_' + fIdx));
      const fname = String(f.name || ('ชั้น ' + (fIdx + 1)));
      const list = Array.isArray(f.rooms) ? f.rooms : [];
      list.forEach((r, rIdx) => {
        newRoomRows.push([
          String(r.id || ('r-' + Date.now() + '-' + fIdx + '-' + rIdx)),
          projectId,
          buildingId,
          fid,
          projectCode,
          buildingCode,
          fname,
          String(r.code || ('R' + (rIdx + 1))),
          String(r.name || ''),
          String(r.color || '#2563eb'),
          roundCoord_(r.x, 10, 0, 98),
          roundCoord_(r.y, 10, 0, 98),
          roundCoord_(r.w, 20, 2, 100),
          roundCoord_(r.h, 15, 2, 100),
          String(r.grid || ''),
          String(r.phase || ''),
          String(r.status || 'Pending'),
          String(r.checklist || ''),
          nowIso,
          userEmail
        ]);
      });
    });
    writeSheetDataRows_(roomsSheet, HEADERS_ROOMS.length, preservedRooms.concat(newRoomRows));

    // 3. อัปเดต UpdatedAt / Revision ของ Building และ Project
    const newRev = (Number(bRow[8]) || 1) + 1;
    buildingsSheet.getRange(bRowIndex, 7, 1, 3).setValues([[nowIso, userEmail, newRev]]);
    const newProjRev = (Number(pRow[9]) || 1) + 1;
    projectsSheet.getRange(pRowIndex, 8, 1, 3).setValues([[nowIso, userEmail, newProjRev]]);

    SpreadsheetApp.flush();

    return {
      ok: true,
      savedAt: nowIso,
      revision: newRev,
      floorCount: newFloorRows.length,
      roomCount: newRoomRows.length,
      userEmail: userEmail,
      spreadsheetUrl: ss.getUrl(),
      folderUrl: rootFolder.getUrl()
    };
  } finally {
    lock.releaseLock();
  }
}

/**
 * สร้างโครงการใหม่ พร้อมอาคารแรก โฟลเดอร์ Drive และชั้นเริ่มต้น
 */
function createProject(req) {
  if (!req || !req.name) {
    throw new Error('กรุณาระบุชื่อโครงการ');
  }

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) {
    throw new Error('ระบบกำลังประมวลผลคำขออื่น กรุณาลองใหม่อีกครั้ง');
  }

  try {
    const ss = getTargetSpreadsheet_();
    const { projectsSheet, buildingsSheet, floorsSheet } = ensureDatabaseSheets_(ss);
    const nowIso = new Date().toISOString();
    const userEmail = getSafeUserEmail_();
    const stamp = Date.now();

    const projectId = 'prj_' + stamp;
    const projectCode = String(req.code || ('PRJ-' + (projectsSheet.getLastRow()))).trim();
    const projectName = String(req.name).trim();
    const client = String(req.client || '').trim();
    const status = String(req.status || 'Active').trim();

    const buildingId = 'bld_' + stamp;
    const buildingCode = String(req.buildingCode || 'BLD-01').trim();
    const buildingName = String(req.buildingName || 'อาคารหลัก (Building 1)').trim();

    const floorId = 'fl_' + stamp + '_1';
    const floorName = 'ชั้น 1 (1st Floor)';

    projectsSheet.getRange(projectsSheet.getLastRow() + 1, 1, 1, HEADERS_PROJECTS.length).setValues([[
      projectId, projectCode, projectName, client, status, '', nowIso, nowIso, userEmail, 1
    ]]);

    buildingsSheet.getRange(buildingsSheet.getLastRow() + 1, 1, 1, HEADERS_BUILDINGS.length).setValues([[
      buildingId, projectId, buildingCode, buildingName, 1, '', nowIso, userEmail, 1
    ]]);

    floorsSheet.getRange(floorsSheet.getLastRow() + 1, 1, 1, HEADERS_FLOORS.length).setValues([[
      floorId, projectId, buildingId, 'FL01', floorName, 1, '', nowIso, userEmail
    ]]);

    const folders = ensureBuildingDriveFolder_(ss, projectId, buildingId);
    SpreadsheetApp.flush();

    return {
      ok: true,
      project: {
        id: projectId,
        code: projectCode,
        name: projectName,
        client: client,
        status: status,
        driveFolderId: folders.projectFolder.getId(),
        createdAt: nowIso,
        updatedAt: nowIso,
        updatedBy: userEmail,
        revision: 1
      },
      building: {
        id: buildingId,
        projectId: projectId,
        code: buildingCode,
        name: buildingName,
        sortOrder: 1,
        driveFolderId: folders.buildingFolder.getId(),
        updatedAt: nowIso,
        updatedBy: userEmail,
        revision: 1
      }
    };
  } finally {
    lock.releaseLock();
  }
}

/**
 * แก้ไขรายละเอียดโครงการ
 */
function updateProject(req) {
  if (!req || !req.id) {
    throw new Error('ไม่พบรหัสโครงการที่ต้องการแก้ไข');
  }

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) {
    throw new Error('ระบบกำลังประมวลผลคำขออื่น กรุณาลองใหม่อีกครั้ง');
  }

  try {
    const ss = getTargetSpreadsheet_();
    const { projectsSheet, roomsSheet } = ensureDatabaseSheets_(ss);
    const nowIso = new Date().toISOString();
    const userEmail = getSafeUserEmail_();
    const pLast = projectsSheet.getLastRow();
    if (pLast < 2) throw new Error('ไม่พบข้อมูลโครงการ');

    const pRows = projectsSheet.getRange(2, 1, pLast - 1, HEADERS_PROJECTS.length).getValues();
    let pRowIndex = -1;
    let pRow = null;
    for (let i = 0; i < pRows.length; i++) {
      if (String(pRows[i][0] || '').trim() === String(req.id).trim()) {
        pRowIndex = i + 2;
        pRow = pRows[i];
        break;
      }
    }
    if (!pRow) throw new Error('ไม่พบโครงการ: ' + req.id);

    const newCode = String(req.code !== undefined ? req.code : pRow[1]).trim();
    const newName = String(req.name !== undefined ? req.name : pRow[2]).trim();
    const newClient = String(req.client !== undefined ? req.client : pRow[3]).trim();
    const newStatus = String(req.status !== undefined ? req.status : pRow[4]).trim();
    const newRev = (Number(pRow[9]) || 1) + 1;

    projectsSheet.getRange(pRowIndex, 2, 1, 4).setValues([[newCode, newName, newClient, newStatus]]);
    projectsSheet.getRange(pRowIndex, 8, 1, 3).setValues([[nowIso, userEmail, newRev]]);

    // อัปเดต ProjectCode ใน Rooms_Schedule ด้วยเพื่อให้ Export CSV ตรงกัน
    const rLast = roomsSheet.getLastRow();
    if (rLast >= 2 && newCode !== String(pRow[1])) {
      const rRows = roomsSheet.getRange(2, 1, rLast - 1, HEADERS_ROOMS.length).getValues();
      let changed = false;
      rRows.forEach(r => {
        if (String(r[1] || '').trim() === String(req.id).trim()) {
          r[4] = newCode;
          changed = true;
        }
      });
      if (changed) {
        roomsSheet.getRange(2, 1, rRows.length, HEADERS_ROOMS.length).setValues(rRows);
      }
    }

    SpreadsheetApp.flush();
    return { ok: true, id: String(req.id), code: newCode, name: newName, client: newClient, status: newStatus, updatedAt: nowIso };
  } finally {
    lock.releaseLock();
  }
}

/**
 * สร้างอาคารใหม่ภายใต้โครงการ
 */
function createBuilding(req) {
  if (!req || !req.projectId || !req.name) {
    throw new Error('กรุณาระบุ projectId และชื่ออาคาร');
  }

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) {
    throw new Error('ระบบกำลังประมวลผลคำขออื่น กรุณาลองใหม่อีกครั้ง');
  }

  try {
    const ss = getTargetSpreadsheet_();
    const { buildingsSheet, floorsSheet } = ensureDatabaseSheets_(ss);
    const projectId = String(req.projectId).trim();
    const nowIso = new Date().toISOString();
    const userEmail = getSafeUserEmail_();
    const stamp = Date.now();

    const bLast = buildingsSheet.getLastRow();
    const bRows = bLast >= 2 ? buildingsSheet.getRange(2, 1, bLast - 1, HEADERS_BUILDINGS.length).getValues() : [];
    const existingCount = bRows.filter(r => String(r[1] || '').trim() === projectId).length;

    const buildingId = 'bld_' + stamp;
    const buildingCode = String(req.code || ('BLD-' + String(existingCount + 1).padStart(2, '0'))).trim();
    const buildingName = String(req.name).trim();
    const floorId = 'fl_' + stamp + '_1';

    buildingsSheet.getRange(buildingsSheet.getLastRow() + 1, 1, 1, HEADERS_BUILDINGS.length).setValues([[
      buildingId, projectId, buildingCode, buildingName, existingCount + 1, '', nowIso, userEmail, 1
    ]]);

    floorsSheet.getRange(floorsSheet.getLastRow() + 1, 1, 1, HEADERS_FLOORS.length).setValues([[
      floorId, projectId, buildingId, 'FL01', 'ชั้น 1 (1st Floor)', 1, '', nowIso, userEmail
    ]]);

    const folders = ensureBuildingDriveFolder_(ss, projectId, buildingId);
    SpreadsheetApp.flush();

    return {
      ok: true,
      building: {
        id: buildingId,
        projectId: projectId,
        code: buildingCode,
        name: buildingName,
        sortOrder: existingCount + 1,
        driveFolderId: folders.buildingFolder.getId(),
        updatedAt: nowIso,
        updatedBy: userEmail,
        revision: 1
      }
    };
  } finally {
    lock.releaseLock();
  }
}

/**
 * แก้ไขข้อมูลอาคาร
 */
function updateBuilding(req) {
  if (!req || !req.projectId || !req.id) {
    throw new Error('ไม่พบรหัสอาคารที่ต้องการแก้ไข');
  }

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) {
    throw new Error('ระบบกำลังประมวลผลคำขออื่น กรุณาลองใหม่อีกครั้ง');
  }

  try {
    const ss = getTargetSpreadsheet_();
    const { buildingsSheet, roomsSheet } = ensureDatabaseSheets_(ss);
    const nowIso = new Date().toISOString();
    const userEmail = getSafeUserEmail_();

    const bLast = buildingsSheet.getLastRow();
    if (bLast < 2) throw new Error('ไม่พบข้อมูลอาคาร');
    const bRows = buildingsSheet.getRange(2, 1, bLast - 1, HEADERS_BUILDINGS.length).getValues();
    let bRowIndex = -1;
    let bRow = null;
    for (let i = 0; i < bRows.length; i++) {
      if (String(bRows[i][0] || '').trim() === String(req.id).trim() &&
          String(bRows[i][1] || '').trim() === String(req.projectId).trim()) {
        bRowIndex = i + 2;
        bRow = bRows[i];
        break;
      }
    }
    if (!bRow) throw new Error('ไม่พบอาคาร: ' + req.id);

    const newCode = String(req.code !== undefined ? req.code : bRow[2]).trim();
    const newName = String(req.name !== undefined ? req.name : bRow[3]).trim();
    const newRev = (Number(bRow[8]) || 1) + 1;

    buildingsSheet.getRange(bRowIndex, 3, 1, 2).setValues([[newCode, newName]]);
    buildingsSheet.getRange(bRowIndex, 7, 1, 3).setValues([[nowIso, userEmail, newRev]]);

    const rLast = roomsSheet.getLastRow();
    if (rLast >= 2 && newCode !== String(bRow[2])) {
      const rRows = roomsSheet.getRange(2, 1, rLast - 1, HEADERS_ROOMS.length).getValues();
      let changed = false;
      rRows.forEach(r => {
        if (String(r[2] || '').trim() === String(req.id).trim()) {
          r[5] = newCode;
          changed = true;
        }
      });
      if (changed) {
        roomsSheet.getRange(2, 1, rRows.length, HEADERS_ROOMS.length).setValues(rRows);
      }
    }

    SpreadsheetApp.flush();
    return { ok: true, id: String(req.id), projectId: String(req.projectId), code: newCode, name: newName, updatedAt: nowIso };
  } finally {
    lock.releaseLock();
  }
}

/**
 * ลบอาคาร (ไม่อนุญาตให้ลบอาคารสุดท้ายของโครงการ) และลบชั้น/ห้องของอาคารนั้นออก
 */
function deleteBuilding(projectId, buildingId) {
  const pid = String(projectId || '').trim();
  const bid = String(buildingId || '').trim();
  if (!pid || !bid) throw new Error('ระบุ projectId และ buildingId ไม่ครบถ้วน');

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) {
    throw new Error('ระบบกำลังประมวลผลคำขออื่น กรุณาลองใหม่อีกครั้ง');
  }

  try {
    const ss = getTargetSpreadsheet_();
    const { buildingsSheet, floorsSheet, roomsSheet } = ensureDatabaseSheets_(ss);

    const bLast = buildingsSheet.getLastRow();
    const bRows = bLast >= 2 ? buildingsSheet.getRange(2, 1, bLast - 1, HEADERS_BUILDINGS.length).getValues() : [];
    const projBuildings = bRows.filter(r => String(r[1] || '').trim() === pid && String(r[0] || '').trim() !== '');
    if (projBuildings.length <= 1) {
      throw new Error('ต้องมีอย่างน้อย 1 อาคารในโครงการ ไม่สามารถลบอาคารสุดท้ายได้');
    }

    const remainingBuildings = bRows.filter(r => String(r[0] || '').trim() !== bid && String(r[0] || '').trim() !== '');
    writeSheetDataRows_(buildingsSheet, HEADERS_BUILDINGS.length, remainingBuildings);

    const fLast = floorsSheet.getLastRow();
    const fRows = fLast >= 2 ? floorsSheet.getRange(2, 1, fLast - 1, HEADERS_FLOORS.length).getValues() : [];
    const remainingFloors = fRows.filter(r => String(r[2] || '').trim() !== bid && String(r[0] || '').trim() !== '');
    writeSheetDataRows_(floorsSheet, HEADERS_FLOORS.length, remainingFloors);

    const rLast = roomsSheet.getLastRow();
    const rRows = rLast >= 2 ? roomsSheet.getRange(2, 1, rLast - 1, HEADERS_ROOMS.length).getValues() : [];
    const remainingRooms = rRows.filter(r => String(r[2] || '').trim() !== bid && String(r[0] || '').trim() !== '');
    writeSheetDataRows_(roomsSheet, HEADERS_ROOMS.length, remainingRooms);

    SpreadsheetApp.flush();
    return { ok: true, deletedBuildingId: bid };
  } finally {
    lock.releaseLock();
  }
}

/**
 * ดึงข้อมูลห้องทั้งหมดในโครงการเพื่อ Export CSV ระดับโครงการ
 */
function exportProjectRooms(projectId) {
  const pid = String(projectId || '').trim();
  const ss = getTargetSpreadsheet_();
  const { projectsSheet, buildingsSheet, roomsSheet } = ensureDatabaseSheets_(ss);

  let project = { id: pid, code: 'PRJ', name: 'Project' };
  if (projectsSheet.getLastRow() >= 2) {
    const pRows = projectsSheet.getRange(2, 1, projectsSheet.getLastRow() - 1, HEADERS_PROJECTS.length).getValues();
    const found = pRows.find(r => String(r[0] || '').trim() === pid);
    if (found) {
      project = { id: pid, code: String(found[1] || 'PRJ'), name: String(found[2] || 'Project') };
    }
  }

  const buildingNameById = {};
  if (buildingsSheet.getLastRow() >= 2) {
    const bRows = buildingsSheet.getRange(2, 1, buildingsSheet.getLastRow() - 1, HEADERS_BUILDINGS.length).getValues();
    bRows.forEach(r => {
      buildingNameById[String(r[0] || '').trim()] = String(r[3] || r[2] || '');
    });
  }

  const rows = [];
  if (roomsSheet.getLastRow() >= 2) {
    const rRows = roomsSheet.getRange(2, 1, roomsSheet.getLastRow() - 1, HEADERS_ROOMS.length).getValues();
    rRows.forEach(r => {
      if (String(r[1] || '').trim() !== pid) return;
      const bid = String(r[2] || '').trim();
      rows.push({
        projectCode: String(r[4] || project.code),
        buildingCode: String(r[5] || ''),
        buildingName: buildingNameById[bid] || String(r[5] || ''),
        floorName: String(r[6] || ''),
        code: String(r[7] || ''),
        name: String(r[8] || ''),
        grid: String(r[14] || ''),
        phase: String(r[15] || ''),
        status: String(r[16] || 'Pending'),
        checklist: String(r[17] || ''),
        x: roundCoord_(r[10], 0, 0, 100),
        y: roundCoord_(r[11], 0, 0, 100),
        w: roundCoord_(r[12], 0, 0, 100),
        h: roundCoord_(r[13], 0, 0, 100)
      });
    });
  }

  return { ok: true, project: project, rows: rows };
}

/**
 * อัปโหลดรูปแปลนจากหน้าเว็บขึ้น Google Drive (แยกโฟลเดอร์โครงการ/อาคาร) และคืนค่า driveFileId
 */
function uploadFloorPlanToDrive(floorId, floorName, base64DataUrl, previousFileId, projectId, buildingId) {
  if (!base64DataUrl || typeof base64DataUrl !== 'string') {
    throw new Error('ไม่พบข้อมูลรูปภาพสำหรับอัปโหลด');
  }

  const match = base64DataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
  if (!match) {
    throw new Error('รูปแบบข้อมูลรูปภาพไม่ถูกต้อง (ต้องเป็น Base64 Data URL)');
  }

  const mimeType = match[1];
  const base64Body = match[2];
  const ext = mimeType.indexOf('png') !== -1 ? 'png' : 'jpg';
  const safeName = String(floorName || floorId || 'floor')
    .replace(/[\\/:*?"<>|]/g, '_')
    .slice(0, 60);
  const timestamp = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyyMMdd_HHmmss');
  const fileName = `${safeName}_${timestamp}.${ext}`;

  const bytes = Utilities.base64Decode(base64Body);
  const blob = Utilities.newBlob(bytes, mimeType, fileName);

  let targetFolder;
  if (projectId && buildingId) {
    const ss = getTargetSpreadsheet_();
    targetFolder = ensureBuildingDriveFolder_(ss, projectId, buildingId).buildingFolder;
  } else {
    targetFolder = getTargetDriveFolder_();
  }

  const file = targetFolder.createFile(blob);

  if (previousFileId) {
    try {
      DriveApp.getFileById(previousFileId).setTrashed(true);
    } catch (e) {
      // ข้ามหากไม่พบไฟล์เก่าหรือไม่มีสิทธิ์ลบ
    }
  }

  return {
    ok: true,
    driveFileId: file.getId(),
    fileName: file.getName(),
    fileUrl: file.getUrl()
  };
}

/**
 * อ่านรูปภาพแปลนจาก Google Drive แปลงเป็น Data URL ส่งให้หน้าเว็บแสดงผล
 */
function getDriveImageBase64(driveFileId) {
  if (!driveFileId) {
    return { ok: false, dataUrl: '' };
  }
  try {
    const file = DriveApp.getFileById(driveFileId);
    if (file.isTrashed()) {
      return { ok: false, dataUrl: '' };
    }
    const blob = file.getBlob();
    const mimeType = blob.getContentType() || 'image/jpeg';
    const base64 = Utilities.base64Encode(blob.getBytes());
    return {
      ok: true,
      dataUrl: `data:${mimeType};base64,${base64}`
    };
  } catch (err) {
    throw new Error('ไม่สามารถโหลดรูปแปลนจาก Google Drive ได้: ' + err.message);
  }
}

/**
 * เรียก AI Vision API ผ่านเซิร์ฟเวอร์ Google (UrlFetchApp)
 */
function analyzeFloorWithAiServer(req) {
  if (!req || !req.provider || !req.model) {
    throw new Error('ข้อมูลคำขอวิเคราะห์ AI ไม่ครบถ้วน');
  }

  const provider = String(req.provider);
  const model = String(req.model);
  const systemPrompt = String(req.systemPrompt || '').trim();
  const userInstruction = String(req.userInstruction || '').trim() || 'วิเคราะห์แปลนสถาปัตยกรรมนี้และสร้างกรอบห้องเป็น JSON';
  const props = PropertiesService.getScriptProperties();

  const propName = PROVIDER_KEY_MAP[provider];
  const storedKey = propName ? (props.getProperty(propName) || '').trim() : '';
  const apiKey = (req.overrideApiKey && String(req.overrideApiKey).trim()) || storedKey;

  if (!apiKey && provider !== 'custom') {
    throw new Error(
      `ยังไม่ได้ตั้งค่า ${propName} ใน Project Settings > Script Properties (หรือกรอกคีย์ในช่องชั่วคราว)`
    );
  }

  let mimeType = req.mimeType || 'image/jpeg';
  let base64Data = req.imageBase64 || '';

  if (!base64Data && req.driveFileId) {
    const file = DriveApp.getFileById(req.driveFileId);
    const blob = file.getBlob();
    mimeType = blob.getContentType() || 'image/jpeg';
    base64Data = Utilities.base64Encode(blob.getBytes());
  }

  if (!base64Data) {
    throw new Error('ไม่พบรูปภาพแปลนสำหรับส่งให้ AI วิเคราะห์ กรุณาอัปโหลดรูปแปลนชั้นนี้ก่อน');
  }

  let rawText = '';

  if (provider === 'gemini') {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const combinedPrompt = systemPrompt
      ? `${systemPrompt}\n\nคำสั่งเพิ่มเติมจากผู้ใช้: ${userInstruction}`
      : userInstruction;
    const body = {
      contents: [
        {
          role: 'user',
          parts: [
            { text: combinedPrompt },
            { inlineData: { mimeType: mimeType, data: base64Data } }
          ]
        }
      ],
      generationConfig: {
        temperature: 0.2,
        responseMimeType: 'application/json',
        responseSchema: {
          type: 'OBJECT',
          properties: {
            rooms: {
              type: 'ARRAY',
              items: {
                type: 'OBJECT',
                properties: {
                  code: { type: 'STRING' },
                  name: { type: 'STRING' },
                  color: { type: 'STRING' },
                  x: { type: 'NUMBER' },
                  y: { type: 'NUMBER' },
                  w: { type: 'NUMBER' },
                  h: { type: 'NUMBER' },
                  grid: { type: 'STRING' },
                  phase: { type: 'STRING' },
                  checklist: { type: 'STRING' }
                },
                required: ['code', 'name', 'x', 'y', 'w', 'h', 'grid', 'phase', 'checklist']
              }
            }
          },
          required: ['rooms']
        }
      }
    };

    const res = UrlFetchApp.fetch(url, {
      method: 'post',
      contentType: 'application/json',
      payload: JSON.stringify(body),
      muteHttpExceptions: true
    });
    const code = res.getResponseCode();
    const txt = res.getContentText();
    if (code < 200 || code >= 300) {
      throw new Error(`Gemini API Error (${code}): ${txt.slice(0, 220)}`);
    }
    const parsed = JSON.parse(txt);
    rawText = parsed && parsed.candidates && parsed.candidates[0] &&
      parsed.candidates[0].content && parsed.candidates[0].content.parts &&
      parsed.candidates[0].content.parts[0] ? parsed.candidates[0].content.parts[0].text : '';

  } else if (provider === 'anthropic') {
    const url = 'https://api.anthropic.com/v1/messages';
    const body = {
      model: model,
      max_tokens: 4096,
      messages: [
        {
          role: 'user',
          content: [
            {
              type: 'image',
              source: {
                type: 'base64',
                media_type: mimeType,
                data: base64Data
              }
            },
            { type: 'text', text: userInstruction }
          ]
        }
      ]
    };
    if (systemPrompt) {
      body.system = systemPrompt;
    }

    const res = UrlFetchApp.fetch(url, {
      method: 'post',
      contentType: 'application/json',
      headers: {
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01'
      },
      payload: JSON.stringify(body),
      muteHttpExceptions: true
    });
    const code = res.getResponseCode();
    const txt = res.getContentText();
    if (code < 200 || code >= 300) {
      throw new Error(`Claude API Error (${code}): ${txt.slice(0, 220)}`);
    }
    const parsed = JSON.parse(txt);
    const block = (parsed.content || []).find(item => item.type === 'text');
    rawText = block ? block.text : '';

  } else {
    const endpointMap = {
      deepseek: 'https://api.deepseek.com/v1/chat/completions',
      openai: 'https://api.openai.com/v1/chat/completions',
      openrouter: 'https://openrouter.ai/api/v1/chat/completions',
      custom: String(req.customEndpoint || '').trim()
    };
    const url = endpointMap[provider];
    if (!url) {
      throw new Error('กรุณาระบุ API Endpoint URL ให้ถูกต้อง');
    }

    const headers = {};
    if (apiKey) headers['Authorization'] = `Bearer ${apiKey}`;
    if (provider === 'openrouter') {
      headers['HTTP-Referer'] = 'https://script.google.com';
      headers['X-Title'] = 'BIM Room Highlighter GAS';
    }

    const messages = [];
    if (systemPrompt) {
      messages.push({ role: 'system', content: systemPrompt });
    }
    messages.push({
      role: 'user',
      content: [
        { type: 'text', text: userInstruction },
        {
          type: 'image_url',
          image_url: {
            url: `data:${mimeType};base64,${base64Data}`,
            detail: 'high'
          }
        }
      ]
    });

    const body = {
      model: model,
      messages: messages
    };

    if (provider === 'deepseek' || provider === 'openai') {
      body.response_format = { type: 'json_object' };
    }

    const res = UrlFetchApp.fetch(url, {
      method: 'post',
      contentType: 'application/json',
      headers: headers,
      payload: JSON.stringify(body),
      muteHttpExceptions: true
    });
    const code = res.getResponseCode();
    const txt = res.getContentText();
    if (code < 200 || code >= 300) {
      throw new Error(`${provider.toUpperCase()} API Error (${code}): ${txt.slice(0, 220)}`);
    }
    const parsed = JSON.parse(txt);
    const content = parsed && parsed.choices && parsed.choices[0] &&
      parsed.choices[0].message ? parsed.choices[0].message.content : '';
    rawText = Array.isArray(content)
      ? content.map(part => part.text || '').join('\n')
      : String(content || '');
  }

  return {
    ok: true,
    rawText: rawText,
    usedServerKey: !(req.overrideApiKey && String(req.overrideApiKey).trim())
  };
}
