'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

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

function main() {
  try {
    const rawStdin = fs.readFileSync(0, 'utf8');
    const payload = rawStdin.trim() ? JSON.parse(rawStdin) : {};
    const fallbackRoot = path.resolve(__dirname, '..', '..');
    const workspaceRoot = path.resolve(
      payload.cwd || (Array.isArray(payload.workspacePaths) && payload.workspacePaths[0]) || fallbackRoot
    );

    const graphJson = path.join(workspaceRoot, 'graphify-out', 'graph.json');
    if (!fs.existsSync(graphJson)) {
      const bin = resolveGraphifyBin();
      const execOpts = {
        cwd: workspaceRoot,
        stdio: 'ignore',
        timeout: 25000,
        windowsHide: true
      };
      execFileSync(bin, ['extract', '.', '--code-only'], execOpts);
      execFileSync(bin, ['cluster-only', '.', '--no-label'], execOpts);
    }
  } catch (_) {
    // Non-blocking startup ensure.
  }

  const output = {
    injectSteps: [
      {
        systemMessage: {
          systemMessage:
            'Workspace graphify map is active at graphify-out/graph.json. Always query graphify first (MCP query_graph, get_node, affected, god_nodes with project_path set to the workspace root, or CLI `graphify query`) before grepping or reading source files. A PostToolUse hook automatically updates graphify-out/ after file edits.'
        }
      }
    ]
  };

  process.stdout.write(JSON.stringify(output) + '\n');
}

main();
