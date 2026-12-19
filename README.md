# remont-planner-ai

Софт для проектирования ремонта квартиры: 2D и 3D редактор, виды-слои (демонтаж, черновой, электрика, чистовой), видимые розетки, светильники и трассы проводов, управление через MCP.

Спека и план этапов: [docs/SPEC.md](docs/SPEC.md).

## Статус
- Этап 0: ядро (`packages/core`): схемы, операции, undo/redo.
- Этап 1: импорт старого `project.json` (`packages/importers`), 2D-рендер по видам. Демо: `examples/kv337`.
- Этап 2: сервер и MCP (`packages/server`), живое обновление окна по WebSocket.

## Запуск
```powershell
npm install
npm test
$env:rpai_project="c:\projects\remont-planner-ai\project.rpai.json"; npm run start -w @rpai/server
```
Окно: http://localhost:3333/ — MCP: http://localhost:3333/mcp (streamable HTTP).
Для Claude Code по stdio: `claude mcp add remont -- npx tsx packages/server/src/stdio.ts`.
