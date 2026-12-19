# Внешние инструменты проектирования

Установлены 19.12.2026 на уровне пользователя (работают в любом проекте, в том числе в новых). Исходники лежат в `C:\Projects\tools\`. Перед установкой я прочитал каждый `SKILL.md` и проверил репозитории на `curl | sh`, `eval`, скрытые инструкции: ничего не найдено. Все под лицензией MIT. Платные инструменты (MeltFlex: платный API-ключ; Homemaker: платный ключ Anthropic API) 19.12.2026 удалены по просьбе владельца.

| Инструмент | Как подключён | Что умеет | Где применять у нас |
|---|---|---|---|
| **floorplan-to-3d-house** (paulodinis) | плагин `floorplan-to-3d-house@paulodinis`, команды `/floorplan-to-3d-house`, `/validate-plan`, `/drone-video` | Векторный PDF или DXF плана → чистый DXF → 2D-план на утверждение → 3D-страница с обходом и солнечным расчётом → GLB, фасады и разрез → видео в Blender | **Вход нового проекта**: у квартиры есть DXF/PDF от БТИ или застройщика. Вместо ручной обводки стен. Результат (стены, проёмы, площади) переносится в `Project`. Нужны Python (ezdxf, pdfplumber, opencv), для видео Blender |
| **Skills for Architects** (AlpacaLabs) | плагин `as@skills-for-architects` (73 навыка) | Подбор мебели и отделки (`product-research`), спецификация FF&E (`ffe-spec-book`, `master-schedule`), подсчёт предметов по чертежу (`drawing-quantity-extract`), отчёт осмотра объекта (`site-visit-report`), палитры (`color-palette-generator`), расчёт освещённости из отчётов (`lighting-report-extract`) | Фаза «чистовая и мебель»: ведомость закупок и смета. Большая часть навыков (NYC, IBC, CSI, AIA) для США, к квартире в России не относится, игнорируем |
| **RoomSmith** (Rumeasiyan) | навык `roomsmith-interior-design`, движок в `C:\Projects\tools\roomsmith` (Python без зависимостей) | Интервью → обмер по фото → несколько направлений дизайна с обоснованием каждого предмета → планы, развёртки, изометрия, рендеры, PDF-отчёт | Концепции для комнаты: 2–3 направления и обоснование. Запускать из `C:\Projects\tools\roomsmith` (`./bin/design init <комната>`). Рендеры требуют ключ генерации изображений |

## Что выбрать под задачу

- **Есть DXF/PDF плана** → floorplan-to-3d-house. Это единственный путь «из файла в модель»; наш редактор принимает результат.
- **Есть только фото или идея** → RoomSmith для концепции (чертежи и отчёт бесплатны; рендеры только через бесплатный бэкенд Codex CLI, платный OpenRouter не подключать).
- **Нужна ведомость мебели и закупка** → Skills for Architects (`product-research`, `ffe-spec-book`, `master-schedule`).
- **Проверка, что планировка не нарушает нормы** → наш `audit` (база знаний KB, правила WC, EL, ERG и другие). Внешние инструменты этого не заменяют: их проверки (отступы, лестницы) рассчитаны на дома, а не на ремонт квартиры.
- **Хочу пройтись по 3D** → наш 3D-вид.

## Правила для новых проектов

1. Начало: если есть векторный план, сначала `/floorplan-to-3d-house` (шаг DXF и 2D на утверждение), затем перенос в `Project`.
2. Любая расстановка проходит `audit` и тесты проекта. Правила пользователя фиксируются тестами.
3. Платные сервисы и всё, что отправляет фото или план наружу, не используем без вашего явного согласия.
4. Ключи в репозиторий не кладём и в чат не вставляем: переменные окружения.

## Как инструменты связаны с нашим софтом (реализовано)

| Что | Где | Для чего |
|---|---|---|
| DXF плана: слои WALLS, DOORS, WINDOWS, ROOM_OUTLINE, ROOMS, FURNITURE, PLUMBING, ELECTRIC, CABLES, PIPE_* | кнопка «чертежи → DXF» или `GET /api/plan.dxf`; проверено чтением через ezdxf | вход для `/floorplan-to-3d-house` (3D, фасады, солнечный расчёт, GLB) и любого CAD |
| Ведомость мебели `product-library.csv`, 33 колонки, CRLF, UTF-8 без BOM | «чертежи → Ведомость мебели» или `GET /api/ffe.csv` | вход для `/as:product-research`, `/as:ffe-spec-book`, `/as:master-schedule`. Бренды, артикулы и цены пустые: мы их не выдумываем, их заполняет подбор |

Тесты: `packages/core/test/exports.test.ts`.

## Прогон floorplan-to-3d-house на демо-квартире (19.12.2026)

Конвертер `scripts/export-floorplan.ts <project.json> <каталог>` собирает `layout.json`, `project.json`, `site.json` для плагина (тесты в `floorplan-export.test.ts`). Дальше скрипты плагина из `C:\Projects\tools\floorplan-to-3d-house\...\scripts\cloud` (нужны `PYTHONUTF8=1` и `pip install ezdxf pdfplumber numpy opencv-python pillow`):

```
python validate_layout.py project.json site3d/layout.json --md qa.md
python plan2d_simple.py site3d/layout.json site3d/site.json export/plan_v1.png
python build_page.py project.json          # либо проще: python scripts/floorplan_page.py (из корня репы)
PROJECT_JSON=project.json python sun_report.py export/sun
```

Результаты лежат в [docs/floorplan-run/](floorplan-run/): 2D-план на утверждение, QA, солнечный отчёт.

Допущения (плагин сделан для домов на участке, а у нас квартира): ориентация «север вверху листа» и широта 55,75° взяты по умолчанию, реальных нет; участок и рельеф заменены плоской заглушкой; плоская крыша; дубли проёмов (дверь + проём в одном месте) в конвертере отбрасываются. GLB, фасады и рендеры не получены: нужны Node + Playwright + Chromium (скачивание), видео нужен Blender.
