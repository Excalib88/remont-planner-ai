# remont-planner-ai

Софт для проектирования ремонта квартиры: 2D и 3D редактор, виды-слои (демонтаж, черновой, электрика, чистовой), видимые розетки, светильники и трассы проводов, управление через MCP.

Спека и план этапов: [docs/SPEC.md](docs/SPEC.md).

## Статус
- Этап 0: ядро (`packages/core`): схемы, операции, undo/redo.
- Этап 1: импорт старого `project.json` (`packages/importers`), 2D-рендер по видам. Демо: `examples/kv337`.
- Этап 2: сервер и MCP (`packages/server`), живое обновление окна по WebSocket.
- Этап 3: веб-редактор 2D (`packages/web`): стены с вводом длины, сетка и подложка, привязки, проёмы, электроточки, предметы.
- Этап 4: 3D-вид (three.js): стены с проёмами, высоты розеток и выключателей, мебель, кабели по цепям.
- Электрика: трассировка кабелей по цепям, метры кабеля; ведомость материалов (пол, плинтус, стены, плитка, кабель) с CSV.

Дальше (см. [docs/SPEC.md](docs/SPEC.md)): вода и отопление, раскладка плитки, комплекты чертежей по специалистам, расчёт щита, нормы и проверки, DXF/PDF.

## Запуск
```powershell
npm install
npm test
$env:rpai_project="c:\projects\remont-planner-ai\project.rpai.json"; npm run start -w @rpai/server
```
Окно: http://localhost:3333/ — MCP: http://localhost:3333/mcp (streamable HTTP).
Для Claude Code по stdio: `claude mcp add remont -- npx tsx packages/server/src/stdio.ts`.
