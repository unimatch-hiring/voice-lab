<!-- owner: explore-codebase -->
# Codebase map: voice-lab @ f38e243 (2026-12-23)

## 1. Shape
- Stack: React 19 + TypeScript 5 + Vite 6 + Vitest 4, npm; Cloudflare Worker на чистом JS (wrangler 4.176.0); Node 24 в CI - `package.json`, `worker/package.json`, `.github/workflows/ci.yml:22` [Confirmed]
- Entry points: `src/main.tsx` - SPA, страница выбирается query-строкой (`?admin`, `?stage`, `?bench`), `src/lib/route.ts:8`; `worker/index.js:202` - API; `scripts/audit-keys.mjs` - CLI-аудит ключей [Confirmed]
- Main modules [Confirmed]:
  - `src/lib/useConversation.ts` - жизненный цикл разговора, общий для `App` и `StagePage`
  - `src/lib/pipeline/` - сессии ElevenLabs и Deepgram за интерфейсом `VoiceSession`
  - `src/scene/` - waterfall, transcript, метрики; `src/character/` - 3D-персонаж и трюки
  - `src/Admin.tsx`, `src/lib/adminKeys.ts` - админка ключей
  - `worker/agent.js`, `voice.js` - WebSocket-relay и учёт голоса; `worker/llm.js` - LLM-прокси к OpenRouter
  - `worker/signin.js`, `guard.js`, `keys.js` - вход по Slack-коду, счётчики, ключи в KV
- Data flow: `useConversation.ts:188` (`/engine`) -> `createSession.ts` -> `transport.ts:48` (ticket) -> `worker/index.js:316` -> `worker/agent.js` (relay) -> провайдер -> `EventBus` -> `src/scene/*` [Confirmed]
- Contracts: `PipelineEvent` - `src/lib/types.ts:30`; `VoiceSession`/`SessionDeps` - `src/lib/pipeline/session.ts`; HTTP-клиент - `src/lib/transport.ts`; пути Worker - `worker/index.js:31`; OpenAI-совместимый `/llm/v1/*` - `worker/llm.js:13`. Общих типов у фронта и Worker нет [Confirmed]
- Extension points: трюк - файл + `src/character/tricks/index.ts`; страница - `route.ts` + `main.tsx`; engine - `createSession.ts` + `worker/agent.js:15`; endpoint кандидата - `CANDIDATE_PATHS` [Confirmed]

## 2. Build / run / test
| Action | Command | Source | Status |
|---|---|---|---|
| Install | `npm ci --ignore-scripts` | `ci.yml:27` | CI-enforced; README даёт `npm ci` без флага [Confirmed] |
| Dev | `npm run dev` (:5173, ходит в production Worker) | `README.md:13`, `src/lib/config.ts:13` | documented [Confirmed] |
| Types + build | `npm run build` | `ci.yml:28` | CI-enforced; `tsc` видит только `src` (`tsconfig.json`) [Confirmed] |
| Все тесты | `npm test` | `ci.yml:29` | CI-enforced, включая `worker/` и `scripts/` [Confirmed] |
| Тесты Worker | `npx vitest run worker/` | `worker.yml:43` | gate деплоя Worker [Confirmed] |

Lint, codegen, eval - Not found - checked: `package.json`, workflows, `git ls-files`.

## 3. Conventions
- Commits: свободная фраза в повелительном наклонении + `(#PR)`: "Move the Worker to the company Cloudflare account (#65)" - `git log`; commitlint нет [Confirmed]
- Tests: Vitest + jsdom, файлы `*.test.ts(x)/.js` рядом с кодом; сеть подменяется через `vi.fn()`/`vi.mock`, KV - `fakeKv` в `worker/index.test.js:11`; пример - `src/lib/transport.test.ts` [Confirmed]
- Lint/format: Not found - checked: конфиги eslint, prettier, biome, editorconfig, husky. TypeScript `strict` - через CI [Confirmed]
- Docs: операции Worker - [worker/README.md](../worker/README.md); changelog, ADR, CONTRIBUTING, CLAUDE.md - Not found - checked: `git ls-files` [Confirmed]
- Комментарии на английском объясняют «почему» - `worker/wrangler.toml`, workflows [Confirmed]
- Decided: agent id и ключи провайдеров живут только в Worker, браузер получает ticket на 60 с - `worker/agent.js:1-23` [Decided]
- Decided: preview публикуются на чужом origin, чтобы не иметь доступа к админке - `preview.yml:9` [Decided]

## 4. Hard constraints
| Constraint | Source | Enforcement |
|---|---|---|
| PR: build и тесты зелёные; новые зависимости без уязвимостей moderate+; zizmor на workflows | `ci.yml`, `analysis.yml` | CI/tool-enforced [Confirmed] |
| В `gh-pages` пишет только `deploy.yml`; preview-origin не попадает в `ALLOWED_ORIGINS` | `worker/previews.test.js:37` | CI/tool-enforced [Confirmed] |
| Модель в `LLM_MODELS` дешевле $10/M токенов и не reasoning | `wrangler.toml:29` | stated only [Confirmed] |
| Лимиты: LLM $5 и Deepgram $5 на ключ, 1024 `max_tokens`, 2 разговора, 60/90 мин | `llm.js:16`, `voice.js:24-31`, `wrangler.toml:34` | в runtime [Confirmed] |
| Модели Deepgram задаёт Worker; копия на фронте должна совпадать | `agent.js:33`, `deepgramSession.ts:35` | в runtime [Confirmed] |
| KV: 1000 list-операций в день, один list на запрос списка | `keys.js:38` | stated only [Confirmed] |
| Кадры `public/face/` вне рта побитово одинаковы; генератор `tools/build-face-sprites.py` | `sprites.test.ts:44` | CI/tool-enforced [Confirmed] |
| Частые события не вызывают re-render сцены | `render-count.test.tsx:21` | CI/tool-enforced [Confirmed] |
| Миграции Durable Objects `v1`, `v2` уже объявлены: добавлять новый tag, старые не менять | `wrangler.toml:109-121` | [Unverified]: применение в production не проверялось |
| Новый runtime-пакет - отдельное решение | `analysis.yml:42` | stated only [Confirmed] |

## 5. What runs where
| Environment | How it runs / deploys | Trigger | Config & secrets (names only) |
|---|---|---|---|
| Local | Vite; локальный запуск Worker не документирован | вручную | `VITE_WORKER_URL`, `VITE_VIBE_TOKEN` [Confirmed] |
| CI | GitHub Actions | PR, push в main | - [Confirmed] |
| Preview | Pages `unimatch-screening/voice-lab-previews`, без админки | push ветки; PR из fork | `PREVIEWS_DEPLOY_KEY`, `VITE_WORKER_URL`, `BASE_PATH`, `VITE_PREVIEW` [Confirmed] |
| Production: фронт | GitHub Pages, ветка `gh-pages` | успешный CI на main; вручную | `VITE_WORKER_URL` [Confirmed] |
| Production: Worker | `wrangler deploy` | push в main с изменениями `worker/**`; вручную | CI: `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`; Worker: `ELEVENLABS_API_KEY`, `ELEVENLABS_AGENT_ID`, `DEEPGRAM_API_KEY`, `OPENROUTER_API_KEY`, `AGENT_TICKET_SECRET`, `SLACK_BOT_TOKEN`, `SLACK_ALERT_CHANNEL` [Confirmed] |

Staging - Not found - checked: workflows, `wrangler.toml`.

## 6. Unknowns & risks
- Merge в main сразу уходит в production, staging нет - workflows - учитывать совместимость: фронт и Worker деплоятся независимо.
- На какой Worker смотрит live-фронт: коммит 4d8972f оставил старый `VITE_WORKER_URL` до smoke-проверки - git log - проверить переменную репозитория.
- Пустая `VITE_WORKER_URL` даст offline-сборку: защита есть в `preview-pr-build.yml:57`, но не в `deploy.yml` и `preview.yml` - добавить её или подтвердить, что переменная задана.
- Обязательны ли проверки и review для merge - в репозитории не видно (CODEOWNERS нет) - посмотреть branch protection.
- `worker/*.js` не проходит проверку типов, контракт с фронтом держится на тестах - `tsconfig.json` - при смене payload править обе стороны.
- Источник `raccoon.bin` и текстур - checked: `tools/`, `src/character/` - генератор не найден, спросить автора.
