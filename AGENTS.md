<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

## Правила проекта

- Отвечать по-русски и коротко.
- Перед работой читать `HANDOFF.md`, после работы обновлять.
- Перед задачей запиши в `HANDOFF.md` цель и план из нескольких шагов. После каждого шага сразу отмечай, что сделано и что осталось. Не жди конца задачи: лимит может оборваться в любой момент.
- Перед миграцией Neon: сделать backup-ветку, подготовить SQL отдельным файлом, применять только по явному слову пользователя, после применения сравнить число строк.
- Тесты запускать по одному на чистой `test.db`.
- Прод проверять только в демо-компаниях.
- Не коммитить `opencode.jsonc`, `.env*`, `test.db`, `dev.db`, `middleware.ts`.
- Не показывать секреты. Остаток товара не может быть отрицательным.
- Лендинг лежит в соседней папке `skladno-landing`.
