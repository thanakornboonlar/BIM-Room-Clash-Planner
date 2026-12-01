const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const core = fs.readFileSync(path.join(root, 'room_core.js'), 'utf8').trim();
const block = '<!-- ROOM_CORE_START -->\n<script>\n' + core + '\n</script>\n<!-- ROOM_CORE_END -->';
let stale = false;
for (const name of ['index.html', 'page_viewer.html', 'page_report.html', 'page_schedule.html']) {
  const file = path.join(root, name);
  const html = fs.readFileSync(file, 'utf8');
  const pattern = /<!-- ROOM_CORE_START -->[\s\S]*?<!-- ROOM_CORE_END -->/;
  let next = pattern.test(html) ? html.replace(pattern, block) : html.replace(/  <script>/, block + '\n  <script>');
  for (const [source, marker, enabled] of [
    ['room_display.html', 'ROOM_DISPLAY', name !== 'page_report.html'],
    ['room_features.html', 'ROOM_FEATURES', name === 'index.html']
  ]) {
    if (!enabled) continue;
    const content = '<!-- ' + marker + '_START -->\n' + fs.readFileSync(path.join(root, source), 'utf8').trim() + '\n<!-- ' + marker + '_END -->';
    const re = new RegExp('<!-- ' + marker + '_START -->[\\s\\S]*?<!-- ' + marker + '_END -->');
    next = re.test(next) ? next.replace(re, content) : next.replace('<!-- ROOM_CORE_START -->', content + '\n<!-- ROOM_CORE_START -->');
  }
  if (html !== next) {
    stale = true;
    if (!process.argv.includes('--check')) fs.writeFileSync(file, next);
  }
}
if (process.argv.includes('--check') && stale) { console.error('Embedded room contract is stale'); process.exitCode = 1; }
