# Room geometry, AI review and inspection tracking

Scope: three features selected by the user on 2026-12-01. Implemented locally and subsequently published with the user's authorization to the existing Apps Script web app.

## 1. Room geometry

- Keep the existing RoomID and rectangle fields for old files and integrations.
- Add `polygons`: up to 30 disjoint/adjacent boundary parts per room, with 3–200 points per part in full-image percentages.
- Draw a boundary on the canvas, undo the last draft point, cancel/finish, append a part to the selected room, move vertices, and transform the entire geometry using the existing coordinate fields.
- Reject zero-area and self-intersecting boundaries. A concave room retains its actual shape in both editor and viewer; its bounding rectangle is metadata only.
- Boundary edits invalidate prior AI verification and completed inspection status.

## 2. AI review before import

- Both pasted JSON and API results open a review dialog; no mutation occurs on analysis completion.
- Preview candidates over the source plan, focus the selected room, edit identity/bounds/polygon coordinates, and inspect source evidence and optional label/leader points.
- Each candidate starts unreviewed and excluded. Only explicitly verified candidates can be selected and imported.
- Replace mode shows the existing count and requires an in-app acknowledgement. Cancel preserves all existing rooms.
- Keep the target floor/building and original room snapshot; reject an import if the target changed while review was open.
- Model-provided inspection completion is discarded; an AI suggestion is not inspection evidence.

## 3. Inspection checklist

- Preserve the legacy free-text checklist as notes; conversion to individual checks is explicit and reversible by editing.
- Add per-item text, Pending/Passed/Issue/NA, assignee, due date, result note, evidence URL/text, and update time.
- Passed/NA requires a result note or evidence. An Issue puts the room on Hold; all resolved checks with evidence permit Cleared. Existing saved statuses remain unchanged on load.
- Viewer, printable report and CSV show the detailed checks; JSON and Sheets preserve all fields.

## Persistence and compatibility

- Append `PolygonsJSON`, `CheckItemsJSON`, `ReviewJSON` after the existing Zone column. Do not move or rewrite existing columns during schema extension.
- Reject conflicting headers and oversized JSON before room/floor data writes.
- Shared validation lives in `room_core.js`; HTML embeds are generated using `node tools/sync-room-core.cjs` for standalone and Apps Script use.
- Keep project rules and graph output excluded from clasp, and exclude tools/tests/documentation.

## Acceptance and verification

1. Legacy rectangles/text load and retain IDs, notes and statuses.
2. Concave and multi-part rooms survive local, JSON, Sheets and report round trips.
3. Vertex changes cannot commit an invalid ring; moves/resizes preserve proportions.
4. API and pasted suggestions never bypass review; cancel, partial acceptance and replace are tested.
5. Inspection changes persist and update status; unsafe evidence links never become executable links.
6. Test desktop, narrow viewport and read-only viewer; validate script syntax, generated embeds, backend schema/round-trip mocks and clasp file inventory.

## Delivered: v3.1.0

All three features are implemented in the editor, with polygon display and detailed inspection results carried through the read-only viewer, printable report, CSV and JSON exports. Existing rectangle data and free-text notes remain supported. The mobile room-action toolbar now wraps within the viewport.

The three append-only room columns were initialized and verified on the production spreadsheet during the authorized deployment test. The existing web app deployment now serves version 24 (v3.1.0) at the same URL.

### วิธีใช้งาน

1. กด **+ วาดขอบเขต** แล้วคลิกตามแนวผนัง กด **จบขอบเขต**; ใช้ **ย้อนจุด** หรือ Esc เพื่อแก้ร่าง/ยกเลิก เลือกห้องแล้วใช้ **เพิ่มส่วนของห้องนี้** สำหรับห้องหลายส่วน ลากจุดสีม่วงเพื่อปรับผนัง
2. ผล AI ทั้งจาก API และ JSON จะเปิดหน้าตรวจทาน ใช้ **ขยายห้องที่เลือก** ตรวจชื่อ แนวเสา ขอบเขต และหลักฐาน Leader แล้วกด **ยืนยันห้องนี้และเลือกนำเข้า** เฉพาะห้องที่ถูกต้อง การแก้ข้อมูลที่ตรวจทานแล้วจะยกเลิกการยืนยันของห้องนั้น
3. ในรายละเอียดห้อง เพิ่มรายการตรวจหรือแปลงจากบันทึกเดิม ระบุผู้รับผิดชอบ วันครบกำหนด และผลตรวจ/หลักฐาน ก่อนเปลี่ยนข้อเป็นผ่าน การแก้ขอบเขตจะเปิดรายการตรวจกลับเป็นรอตรวจและต้องยืนยันขอบเขตใหม่

Each polygon is a filled closed ring; interior holes are represented by multiple surrounding parts rather than a hole ring. Evidence accepts reference text or HTTP(S) links; this release does not upload attachment files.

### Verification completed

- **13 passing tests** in tests/room-features.test.cjs cover geometry validation/transforms, legacy normalization, JSON/Sheets feature round trips, schema conflicts, evidence/status rules, AI parsing/cancellation/selective acceptance, stale targets and boundary invalidation.
- tools/browser-smoke.cjs passed real Edge interactions for drawing a concave room, adding a second part under the same ID, dragging a vertex, filling and completing a check, exporting JSON and reloading IndexedDB, AI cancellation/partial replacement, and read-only editor behavior.
- The same browser suite verified the separate Viewer and printable report with a mocked Apps Script bridge. No browser runtime errors were recorded. Desktop 1440×1000 and narrow 390×844 viewports were checked, including horizontal-overflow assertions.
- JavaScript syntax and generated shared-code equality checked. Clasp file inventory excludes rules, graph data, tools, tests, temporary files and this plan.
- Production verification on 2026-12-01 subsequently passed 10 checks: published version, editor authentication, schema initialization, real Sheets save/load of concave multipart geometry and all inspection/review fields, project export, completed status persistence, published Viewer, published report, cleanup, and preservation of existing rooms.
- Both temporary QA buildings created during verification were removed with their rooms and Drive folders. The original 74 room records remained identical; deep equality and SHA-256 hashes of canonical JSON (sorted object keys) matched before and after the completed live test.
- Remote HEAD and published v23 source were backed up before pushing and confirmed to match the local pre-change base. Eight source files were pushed, immutable version 24 was created, and the existing deployment was updated from 23 to 24.
- Live AI-provider calls were not made; AI parsing/review paths were tested without consuming provider credits. The app editor passcode was used only for authenticated testing and was not written into source files or verification artifacts.

### Published release

- Version: **v3.1.0**, Apps Script version **24**.
- Web app: https://script.google.com/macros/s/AKfycbxgrGZcKr-FlGddWBqhJRrC0auDQsich2u2uWS5OAgqHI0wIsMohGiNdq7v04E5WHzhqQ/exec
- Local backup and evidence: tmp/release-v3.1.0-backup/ (excluded from Git and clasp).
- Verification summary: tmp/release-v3.1.0-backup/live-verification.json.

### Local verification commands

~~~powershell
node tools/sync-room-core.cjs
node tools/sync-room-core.cjs --check
node --test tests/room-features.test.cjs
# Optional browser suite, in two terminals:
npm install --prefix tmp/browser-tests --ignore-scripts --no-audit --no-fund playwright
node tools/preview-server.cjs
node tools/browser-smoke.cjs
~~~

Use BIM_BROWSER to specify a Chromium executable when Edge is installed elsewhere. After editing room_core.js, room_display.html or room_features.html, regenerate the HTML embeds before publishing all files together.
