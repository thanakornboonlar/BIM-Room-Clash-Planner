/**
 * ============================================================================
 * BIM Room Highlighter & Clash Sequence Planner — Google Apps Script Backend
 * ============================================================================
 * ความสามารถหลัก:
 * 1. เสิร์ฟหน้าเว็บแอป (index.html) และอนุญาตให้ฝังบน Google Sites (XFrameOptionsMode.ALLOWALL)
 * 2. บันทึกและโหลดข้อมูลชั้น/ห้องลง Google Sheets (2 แท็บ: Floors, Rooms_Schedule)
 * 3. อัปโหลดและดึงรูปแปลนจาก Google Drive โดยไม่ติดข้อจำกัดขนาดเซลล์ของ Sheets
 * 4. ซ่อน AI API Key ไว้หลังบ้านผ่าน Script Properties และเรียก API ด้วย UrlFetchApp (ไม่ติด CORS)
 *
 * การตั้งค่า Script Properties (Project Settings > Script Properties):
 * - GEMINI_API_KEY       : คีย์ Google AI Studio (Gemini 4 / 3.8)
 * - DEEPSEEK_API_KEY     : คีย์ DeepSeek (V4.1 Flash)
 * - OPENAI_API_KEY       : คีย์ OpenAI (GPT-6 Series)
 * - ANTHROPIC_API_KEY    : คีย์ Anthropic Claude (Claude 5 Series)
 * - OPENROUTER_API_KEY   : คีย์ OpenRouter
 * - CUSTOM_API_KEY       : คีย์สำหรับ Custom Endpoint (ถ้ามี)
 * - SPREADSHEET_ID       : (ไม่บังคับ) ID ของ Google Sheets ถ้าสร้างสคริปต์แบบ Standalone
 * - DRIVE_FOLDER_ID      : (ไม่บังคับ) ID ของโฟลเดอร์ Google Drive สำหรับเก็บรูปแปลน
 * ============================================================================
 */

const APP_VERSION = 'v1.0.1';
const SHEET_NAME_FLOORS = 'Floors';
const SHEET_NAME_ROOMS = 'Rooms_Schedule';
const DEFAULT_DRIVE_FOLDER_NAME = 'BIM_Room_Highlighter_Plans';

const PROVIDER_KEY_MAP = {
  gemini: 'GEMINI_API_KEY',
  deepseek: 'DEEPSEEK_API_KEY',
  openai: 'OPENAI_API_KEY',
  anthropic: 'ANTHROPIC_API_KEY',
  openrouter: 'OPENROUTER_API_KEY',
  custom: 'CUSTOM_API_KEY'
};

/**
 * จุดเริ่มต้นของ Web App — แสดงผลไฟล์ index.html
 */
function doGet(e) {
  return HtmlService.createHtmlOutputFromFile('index')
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
      .addItem('สร้างแท็บฐานข้อมูลและโฟลเดอร์ Drive', 'setupWorkspaceResources')
      .addToUi();
  } catch (err) {
    // ข้ามหากรันจากบริบทที่ไม่มี UI ของ Google Sheets
  }
}

/**
 * ฟังก์ชันช่วยเตรียม Google Sheets และโฟลเดอร์ Google Drive ตั้งแต่เริ่มต้น
 */
function setupWorkspaceResources() {
  const ss = getTargetSpreadsheet_();
  ensureDatabaseSheets_(ss);
  const folder = getTargetDriveFolder_();
  return {
    ok: true,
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

  // สร้างไฟล์ Google Sheets ใหม่อัตโนมัติหากรันแบบ Standalone และยังไม่ได้ระบุ ID
  const created = SpreadsheetApp.create('BIM Room Highlighter Database');
  props.setProperty('SPREADSHEET_ID', created.getId());
  return created;
}

/**
 * ดึงหรือสร้างโฟลเดอร์ Google Drive สำหรับเก็บรูปแปลน
 */
function getTargetDriveFolder_() {
  const props = PropertiesService.getScriptProperties();
  const savedFolderId = props.getProperty('DRIVE_FOLDER_ID');
  if (savedFolderId) {
    try {
      return DriveApp.getFolderById(savedFolderId);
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

/**
 * ตรวจสอบและสร้างหัวตารางของแท็บ Floors และ Rooms_Schedule
 */
function ensureDatabaseSheets_(ss) {
  let floorsSheet = ss.getSheetByName(SHEET_NAME_FLOORS);
  if (!floorsSheet) {
    floorsSheet = ss.insertSheet(SHEET_NAME_FLOORS);
    const headers = ['FloorID', 'FloorName', 'DriveFileId', 'UpdatedAt', 'UpdatedBy'];
    floorsSheet.getRange(1, 1, 1, headers.length).setValues([headers]);
    floorsSheet.getRange(1, 1, 1, headers.length)
      .setFontWeight('bold')
      .setBackground('#1e293b')
      .setFontColor('#ffffff');
    floorsSheet.setFrozenRows(1);
  }

  let roomsSheet = ss.getSheetByName(SHEET_NAME_ROOMS);
  if (!roomsSheet) {
    roomsSheet = ss.insertSheet(SHEET_NAME_ROOMS);
    const headers = [
      'FloorID', 'FloorName', 'RoomID', 'Code', 'RoomName',
      'Color', 'X', 'Y', 'W', 'H', 'GridLine', 'Phase', 'Checklist', 'UpdatedAt'
    ];
    roomsSheet.getRange(1, 1, 1, headers.length).setValues([headers]);
    roomsSheet.getRange(1, 1, 1, headers.length)
      .setFontWeight('bold')
      .setBackground('#312e81')
      .setFontColor('#ffffff');
    roomsSheet.setFrozenRows(1);
  }

  return { floorsSheet, roomsSheet };
}

/**
 * อ่านอีเมลผู้ใช้งานปัจจุบันอย่างปลอดภัย (ไม่ Error หาก Deploy แบบ Anyone)
 */
function getSafeUserEmail_() {
  try {
    return Session.getActiveUser().getEmail() || 'web-user';
  } catch (e) {
    return 'web-user';
  }
}

/**
 * ตรวจสอบสถานะหลังบ้านและแจ้งว่ามี API Key ค่ายใดถูกตั้งค่าไว้แล้วบ้าง
 * (ส่งกลับเฉพาะค่า true/false — ไม่ส่งตัวคีย์กลับไปยังหน้าเว็บเด็ดขาด)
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

  return {
    ok: true,
    isGas: true,
    appVersion: APP_VERSION,
    configuredProviders: configuredProviders,
    spreadsheetUrl: ss.getUrl(),
    folderUrl: folder.getUrl(),
    userEmail: getSafeUserEmail_()
  };
}

/**
 * อัปโหลดรูปแปลนจากหน้าเว็บขึ้น Google Drive และคืนค่า driveFileId
 */
function uploadFloorPlanToDrive(floorId, floorName, base64DataUrl, previousFileId) {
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
  const folder = getTargetDriveFolder_();
  const file = folder.createFile(blob);

  // ย้ายไฟล์แปลนเก่าของชั้นนี้ลงถังขยะเพื่อลดไฟล์ซ้ำซ้อนใน Drive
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
 * ปัดเศษพิกัดเปอร์เซ็นต์ให้อยู่ในช่วงที่กำหนด โดยรองรับค่า 0 อย่างถูกต้อง
 */
function roundCoord_(val, fallback, min, max) {
  if (val === '' || val === null || val === undefined) return fallback;
  const num = Number(val);
  if (!isFinite(num)) return fallback;
  const clamped = Math.max(min, Math.min(max, num));
  return Math.round(clamped * 10) / 10;
}

/**
 * บันทึกข้อมูลทุกชั้นและทุกห้องลง Google Sheets (ใช้ LockService ป้องกันการเขียนทับพร้อมกัน)
 */
function saveWorkspaceToSheets(payload) {
  if (!payload || !Array.isArray(payload.floors)) {
    throw new Error('ข้อมูลที่จะบันทึกไม่ถูกต้อง');
  }

  const lock = LockService.getScriptLock();
  const locked = lock.tryLock(15000);
  if (!locked) {
    throw new Error('มีสมาชิกคนอื่นกำลังบันทึกข้อมูลอยู่ กรุณาลองใหม่อีกครั้งในอีกสักครู่');
  }

  try {
    const ss = getTargetSpreadsheet_();
    const { floorsSheet, roomsSheet } = ensureDatabaseSheets_(ss);
    const folder = getTargetDriveFolder_();
    const nowIso = new Date().toISOString();
    const userEmail = getSafeUserEmail_();

    // 1. อัปเดตแท็บ Floors
    const floorRows = payload.floors.map(f => [
      String(f.id || ''),
      String(f.name || ''),
      String(f.driveFileId || ''),
      nowIso,
      userEmail
    ]);

    if (floorsSheet.getLastRow() > 1) {
      floorsSheet.getRange(2, 1, floorsSheet.getLastRow() - 1, 5).clearContent();
    }
    if (floorRows.length > 0) {
      floorsSheet.getRange(2, 1, floorRows.length, 5).setValues(floorRows);
    }

    // 2. อัปเดตแท็บ Rooms_Schedule (พร้อมนำไปเชื่อมกับ Master Schedule)
    const roomRows = [];
    payload.floors.forEach(f => {
      const list = Array.isArray(f.rooms) ? f.rooms : [];
      list.forEach((r, idx) => {
        roomRows.push([
          String(f.id || ''),
          String(f.name || ''),
          String(r.id || ('r-' + Date.now() + '-' + idx)),
          String(r.code || ''),
          String(r.name || ''),
          String(r.color || '#2563eb'),
          roundCoord_(r.x, 10, 0, 98),
          roundCoord_(r.y, 10, 0, 98),
          roundCoord_(r.w, 20, 2, 100),
          roundCoord_(r.h, 15, 2, 100),
          String(r.grid || ''),
          String(r.phase || ''),
          String(r.checklist || ''),
          nowIso
        ]);
      });
    });

    if (roomsSheet.getLastRow() > 1) {
      roomsSheet.getRange(2, 1, roomsSheet.getLastRow() - 1, 14).clearContent();
    }
    if (roomRows.length > 0) {
      roomsSheet.getRange(2, 1, roomRows.length, 14).setValues(roomRows);
    }

    SpreadsheetApp.flush();

    return {
      ok: true,
      savedAt: nowIso,
      floorCount: floorRows.length,
      roomCount: roomRows.length,
      userEmail: userEmail,
      spreadsheetUrl: ss.getUrl(),
      folderUrl: folder.getUrl()
    };
  } finally {
    lock.releaseLock();
  }
}

/**
 * โหลดข้อมูลทุกชั้นและกรอบห้องทั้งหมดจาก Google Sheets
 */
function loadWorkspaceFromSheets() {
  const ss = getTargetSpreadsheet_();
  const { floorsSheet, roomsSheet } = ensureDatabaseSheets_(ss);
  const folder = getTargetDriveFolder_();

  const floorsLastRow = floorsSheet.getLastRow();
  if (floorsLastRow < 2) {
    return {
      ok: true,
      hasData: false,
      floors: [],
      spreadsheetUrl: ss.getUrl(),
      folderUrl: folder.getUrl()
    };
  }

  const floorValues = floorsSheet.getRange(2, 1, floorsLastRow - 1, 5).getValues();
  const floorMap = {};
  const floors = [];

  floorValues.forEach(row => {
    const id = String(row[0] || '').trim();
    if (!id) return;
    const floorObj = {
      id: id,
      name: String(row[1] || 'ไม่ระบุชื่อชั้น'),
      driveFileId: String(row[2] || '').trim(),
      imageData: '',
      rooms: []
    };
    floorMap[id] = floorObj;
    floors.push(floorObj);
  });

  const roomsLastRow = roomsSheet.getLastRow();
  if (roomsLastRow >= 2) {
    const roomValues = roomsSheet.getRange(2, 1, roomsLastRow - 1, 14).getValues();
    roomValues.forEach((row, idx) => {
      const floorId = String(row[0] || '').trim();
      const targetFloor = floorMap[floorId];
      if (!targetFloor) return;
      targetFloor.rooms.push({
        id: String(row[2] || ('r-' + Date.now() + '-' + idx)).trim(),
        code: String(row[3] || `R${targetFloor.rooms.length + 1}`),
        name: String(row[4] || ''),
        color: String(row[5] || '#2563eb'),
        x: roundCoord_(row[6], 10, 0, 98),
        y: roundCoord_(row[7], 10, 0, 98),
        w: roundCoord_(row[8], 20, 2, 100),
        h: roundCoord_(row[9], 15, 2, 100),
        grid: String(row[10] || ''),
        phase: String(row[11] || ''),
        checklist: String(row[12] || '')
      });
    });
  }

  // โหลดรูปแปลนของชั้นแรกจาก Google Drive ทันทีเพื่อให้หน้าเว็บเปิดขึ้นมาเห็นแปลนเลย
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
    floors: floors,
    spreadsheetUrl: ss.getUrl(),
    folderUrl: folder.getUrl()
  };
}

/**
 * เรียก AI Vision API ผ่านเซิร์ฟเวอร์ Google (UrlFetchApp)
 * ข้อดี: ซ่อน API Key ไว้ใน Script Properties และไม่ติดข้อจำกัด Browser CORS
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

  // ใช้คีย์ที่ผู้ใช้กรอกชั่วคราว (ถ้ามี) หรือดึงคีย์ที่ซ่อนไว้หลังบ้านจาก Script Properties
  const propName = PROVIDER_KEY_MAP[provider];
  const storedKey = propName ? (props.getProperty(propName) || '').trim() : '';
  const apiKey = (req.overrideApiKey && String(req.overrideApiKey).trim()) || storedKey;

  if (!apiKey && provider !== 'custom') {
    throw new Error(
      `ยังไม่ได้ตั้งค่า ${propName} ใน Project Settings > Script Properties (หรือกรอกคีย์ในช่องชั่วคราว)`
    );
  }

  // ดึงภาพแปลนจาก Google Drive โดยตรง (เร็วและลดภาระการส่งข้อมูล) หรือใช้ Base64 ที่ส่งมา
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
    // DeepSeek, OpenAI, OpenRouter, Custom OpenAI-Compatible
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