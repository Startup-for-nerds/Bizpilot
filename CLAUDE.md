# BizPilot

Read `Agents.md` first, then follow `Security.md` and `Performance.md` on every change.

**Owner's master rules (added 16 Nov 2026), for everyone working on BizPilot, people and AI alike:** read `standards/Security.md` and `standards/Optimization.md` before any planning, checking or building, and follow them on every change. They apply together with the root `Security.md` and `Performance.md`, which hold BizPilot's specific details. Where they disagree, `Agents.md` §10 says which one wins.
Product scope: `PRD.md` · Design: `Design_System.md` · Architecture: `Architecture.md` (Supabase-first: money logic in database functions, secrets in Edge Functions, Next.js is the front end only).
Status: `PROJECT_ROADMAP.md` and `docs/PROGRESS_REPORT.md`. Owner test steps: `docs/TEST_CHECKLIST.md`.

## Workflow (set by the owner)
- Plan first. Don't start coding until the owner says "Go".
- Branch: `working` is the integration branch. Make a separate branch from `working` for each piece of new work. Don't merge anything into `main` yet.
- Code optimization work: use the `ponytail` skill.
- Don't use the `design-taste-frontend` skill on app screens unless necessary; follow `Design_System.md`.

## graphify

This project has a knowledge graph at graphify-out/ with god nodes, community structure, and cross-file relationships.

Rules:
- When graphify-out/graph.json exists, run `graphify query "<question>"` before your first grep, search or source-file read for a codebase question, and put this rule in every subagent prompt that explores code. Read raw files only for lines the graph or an earlier read already located. Use `graphify path "<A>" "<B>"` for relationships and `graphify explain "<concept>"` for focused concepts. These return a scoped subgraph, usually much smaller than GRAPH_REPORT.md or raw grep output.
- If graphify-out/wiki/index.md exists, use it for broad navigation instead of raw source browsing.
- Read graphify-out/GRAPH_REPORT.md only for broad architecture review or when query/path/explain do not surface enough context.
- After modifying code, run `graphify update .` to keep the graph current (AST-only, no API cost).
- A committed graphify-out/graph.json is rewritten whole on every build, so a large diff to it in a pull request is expected. Do not flag it as churn or suggest skipping the graph rebuild or its hooks.
