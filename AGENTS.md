# Agent instructions

- Write all project-facing text and code comments in English, including UI copy, documentation, tests, and source comments.
- Keep changes focused, typed and maintainable; follow the Ruff and mypy settings in `pyproject.toml`.
- Use pnpm, TypeScript strict mode and Biome for frontend work; keep frontend checks in the quality gates.
- Add or update tests when behavior changes; run the relevant tests and report what you verified.
- Do not silence errors, disable checks, or use broad exception handlers without a documented reason.
- After substantial edits, run `./scripts/quality.sh --fast` and fix failures.
- Create an incremental commit after completing each meaningful milestone; do not wait until the entire task is finished to commit.
- Before completing a feature, commit the work on a feature branch and run `./scripts/quality.sh --full --base main` (or the repository's default branch).
- Do not bypass hooks with `--no-verify`.
- Use RepoWise deterministic health, security and doc-drift checks for both Python and frontend changes. Do not use model-backed RepoWise commands as quality gates.
- Update documentation when behavior or public interfaces change.
