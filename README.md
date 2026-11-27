# Chips Storefront

Магазин скинов CS2, Rust и Team Fortress 2. Next.js обслуживает витрину. Серверное приложение и фоновые процессы находятся в backend. Реестр бизнес-сценариев, зависимостей и результатов приёмки ведётся в [рабочем плане](docs/implementation.md).

## Локальная разработка

Требуются Node 24, npm и Docker Compose. Выполняйте команды из корня проекта.

```sh
npm ci --prefix backend
npm ci --prefix frontend
docker compose -f compose.dev.yaml up -d --wait
export DATABASE_URL=postgres://chips:chips_local@127.0.0.1:55471/chips
export REDIS_URL=redis://127.0.0.1:56392
DATABASE_URL="$DATABASE_URL" npm --prefix backend run db:migrate
PORT=5202 npm --prefix backend run dev
```

Во втором терминале запустите витрину.

```sh
CHIPS_BACKEND_ORIGIN=http://127.0.0.1:5202 npm --prefix frontend run dev
```

Откройте http://127.0.0.1:5301. Браузер обращается к API через тот же origin с префиксом /api. Серверный frontend использует CHIPS_BACKEND_ORIGIN. Для коммерческих интеграций нужны отдельные настройки Chips в серверном окружении.

## Проверки

```sh
npm --prefix frontend test
npm --prefix frontend run typecheck
npm --prefix frontend run lint
npm --prefix frontend run build
npm --prefix backend run verify
CHIPS_TEST_DATABASE_URL=postgres://chips_test:chips_test_local@127.0.0.1:55472/chips_test npm --prefix backend run test:integration
```

Интеграционные тесты сбрасывают только изолированную chips_test. Для сопоставления с дизайном используйте дерево frontend из коммита fa74061, отдельный процесс и одинаковые тестовые данные. Производственный workflow стартует при push в main. Источники для конфигурации — серверный env Chips и шаблоны deploy-templates.
