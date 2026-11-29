# Workspace Rules — BIM Room Clash Planner

1. **Query Graphify First**:
   - Before searching with raw `grep` or reading full source files, query `graphify-out/graph.json` first using the `graphify` MCP tools (`query_graph`, `get_node`, `affected`, `god_nodes`, `shortest_path`) with `project_path` set to `d:\BIM Room Clash Planner`, or run `graphify query "<question>"`.
   - Read source files only for the specific lines or symbols identified by the graph.

2. **Automatic Graph Updates**:
   - `.agents/hooks.json` (`PostToolUse`) automatically runs `graphify update .` after file-edit tool calls (`edit_file`, `write_file`, etc.), and `.git/hooks/post-commit` updates the graph on git commits.
   - If you create, edit, or delete code files via shell commands outside file-edit tools, run `graphify update .` manually before finishing.

3. **Keep `clasp push` Clean**:
   - Do not remove `.agents/**`, `AGENTS.md`, `GEMINI.md`, or `graphify-out/**` from `.claspignore`. Verify with `clasp.cmd status` before pushing to Google Apps Script.

4. **UX/UI Design Principles (Responsive, Simple & Intuitive)**:
   - **Responsive by Default**: Design all layouts, toolbars, modals, tables, and floor plan canvases to adapt smoothly across desktop, tablet, mobile, and embedded `<iframe>` viewports (such as Google Sites) without horizontal overflow (`min-w-0`, `flex-wrap`, `overflow-x-auto`).
   - **Simple & Uncluttered**: Prioritize clear visual hierarchy, place primary actions close to the active workspace/point of work, avoid duplicate controls, and use progressive disclosure (popovers, drawers, contextual bars) for secondary options.
   - **Easy to Understand**: Use concise, plain-language labels, clear status indicators (active, unsaved, loading, error), and iframe-safe in-app modals/toasts instead of browser `alert()`/`confirm()`/`prompt()`.
   - **Space-Efficient Scaling**: Keep summaries, filters, and zone/tag lists compact as data scales so the main working canvas remains visible above the fold.
