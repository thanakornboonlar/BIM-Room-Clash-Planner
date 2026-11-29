# Workspace Rules — BIM Room Clash Planner

1. **Query Graphify First**:
   - Before searching with raw `grep` or reading full source files, query `graphify-out/graph.json` first using the `graphify` MCP tools (`query_graph`, `get_node`, `affected`, `god_nodes`, `shortest_path`) with `project_path` set to `d:\BIM Room Clash Planner`, or run `graphify query "<question>"`.
   - Read source files only for the specific lines or symbols identified by the graph.

2. **Automatic Graph Updates**:
   - `.agents/hooks.json` (`PostToolUse`) automatically runs `graphify update .` after file-edit tool calls (`edit_file`, `write_file`, etc.), and `.git/hooks/post-commit` updates the graph on git commits.
   - If you create, edit, or delete code files via shell commands outside file-edit tools, run `graphify update .` manually before finishing.

3. **Keep `clasp push` Clean**:
   - Do not remove `.agents/**`, `AGENTS.md`, `GEMINI.md`, or `graphify-out/**` from `.claspignore`. Verify with `clasp.cmd status` before pushing to Google Apps Script.
