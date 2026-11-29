'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const IGNORED_DIRS = new Set(['graphify-out', '.git', '.agents', 'node_modules']);
const IGNORED_FILES = new Set(['.gitignore', '.claspignore', '.clasp.json']);

function resolveGraphifyBin() {
  const pathEnv = process.env.PATH || '';
  const candidates = process.platform === 'win32'
    ? ['graphify.exe', 'graphify.cmd', 'graphify']
    : ['graphify'];

  for (const dir of pathEnv.split(path.delimiter)) {
    if (!dir) continue;
    for (const name of candidates) {
      const full = path.join(dir, name);
      if (fs.existsSync(full)) return full;
    }
  }

  const fallback = path.join(process.env.USERPROFILE || os.homedir(), '.local', 'bin', 'graphify.exe');
  if (fs.existsSync(fallback)) return fallback;
  return 'graphify';
}

function shouldSkipPath(workspaceRoot, rawTarget) {
  if (!rawTarget || typeof rawTarget !== 'string') return true;
  const absTarget = path.isAbsolute(rawTarget)
    ? path.resolve(rawTarget)
    : path.resolve(workspaceRoot, rawTarget);
  const rel = path.relative(workspaceRoot, absTarget);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return true;

  const parts = rel.split(/[\\/]+/).filter(Boolean);
  if (parts.length === 0) return true;
  if (IGNORED_DIRS.has(parts[0].toLowerCase())) return true;
  if (IGNORED_FILES.has(path.basename(absTarget).toLowerCase())) return true;
  return false;
}

function main() {
  try {
    const rawStdin = fs.readFileSync(0, 'utf8');
    const payload = rawStdin.trim() ? JSON.parse(rawStdin) : {};

    if (payload.error) {
      process.stdout.write('{}\n');
      return;
    }

    const fallbackRoot = path.resolve(__dirname, '..', '..');
    const workspaceRoot = path.resolve(
      payload.cwd || (Array.isArray(payload.workspacePaths) && payload.workspacePaths[0]) || fallbackRoot
    );

    const args = (payload.toolCall && payload.toolCall.args) || {};
    const rawTarget = args.Path || args.path || args.TargetFile || args.file_path || args.filePath;
    if (shouldSkipPath(workspaceRoot, rawTarget)) {
      process.stdout.write('{}\n');
      return;
    }

    const bin = resolveGraphifyBin();
    const graphJson = path.join(workspaceRoot, 'graphify-out', 'graph.json');
    const execOpts = {
      cwd: workspaceRoot,
      stdio: 'ignore',
      timeout: 25000,
      windowsHide: true
    };

    if (fs.existsSync(graphJson)) {
      execFileSync(bin, ['update', '.'], execOpts);
    } else {
      execFileSync(bin, ['extract', '.', '--code-only'], execOpts);
      execFileSync(bin, ['cluster-only', '.', '--no-label'], execOpts);
    }
  } catch (_) {
    // Keep PostToolUse non-blocking and stdout strictly valid JSON.
  }

  process.stdout.write('{}\n');
}

main();
