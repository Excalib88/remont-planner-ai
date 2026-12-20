import { wallPoints, pointIssues } from "./devicecheck.js";
import { curtainSpots, hasCurtain, isCurtain } from "./curtains.js";
import type { Project, Item, Pt, Room } from "./schema.js";
import { inferKind, DEVICE_INFO } from "./devices.js";
import { polygonArea } from "./geometry.js";
import { checkProject } from "./norms.js";
import { devicePos } from "./render2d.js";
import { ROOM_KB } from "./roomkb.js";
import { roomRules } from "./roomrules.js";

/** База знаний для аудита («прожарки») планировки. Правило = требование + источник + как исправить; у части правил есть автоматическая проверка геометрии, остальные идут ручным чек-листом.
 *  ВАЖНО: ссылки на своды правил даны на документ целиком; пункты и числа сверяйте с действующей редакцией — они не заменяют проект и согласование. */
export type Topic = "Проходы и габариты" | "Санузел" | "Кухня" | "Спальня и гостиная" | "Двери и окна" | "Электрика" | "Перепланировка и безопасность" | "Вентиляция и инженерия";
export type Sev = "error" | "warn" | "info";
export interface KbRule {
  id: string; topic: Topic; title: string; severity: Sev;
  /** Требование простыми словами. */ requirement: string;
  /** Почему это важно. */ why: string;
  /** Что делать. */ fix: string;
  /** Источник: документ (пункт уточнять в актуальной редакции). */ source: string;
  /** Тип: норма (обязательно), практика (рекомендация), эргономика. */ kind: "норма" | "практика" | "эргономика";
  /** Есть ли автоматическая проверка. */ auto: boolean;
}
export interface AuditFinding { room?: string; ruleId: string; topic: Topic; severity: Sev; title: string; message: string; ref?: string; fix: string; source: string }
export interface Audit { findings: AuditFinding[]; manual: KbRule[]; rules: KbRule[]; counts: Record<Sev, number>; passed: string[] }

const R = (id: string, topic: Topic, kind: KbRule["kind"], severity: Sev, title: string, requirement: string, why: string, fix: string, source: string, auto: boolean): KbRule => ({ id, topic, kind, severity, title, requirement, why, fix, source, auto });
export const KB: KbRule[] = [
  R("PASS-01", "Проходы и габариты", "эргономика", "warn", "Основной проход", "Свободный проход между мебелью и стенами не менее 700–900 мм, у главных маршрутов — ближе к 900–1000.", "Меньше — приходится протискиваться, нельзя пронести крупные вещи.", "Сдвиньте мебель или уберите предмет, освободите проход.", "Эргономика жилища; СП 54.13330 (общие требования к жилым помещениям)", true),
  R("PASS-02", "Двери и окна", "эргономика", "error", "Дверь не должна упираться в мебель", "В зоне открывания двери (радиус = ширина полотна) нет мебели.", "Дверь не откроется полностью или бьёт по предметам.", "Переставьте предмет, смените сторону петель или тип двери (раздвижная).", "Эргономика; монтаж дверей", true),
  R("PASS-04", "Проходы и габариты", "практика", "error", "Предметы пересекаются", "Два предмета не занимают один и тот же объём (в плане и по высоте); стулья и техника на столе допускаются.", "Предметы, поставленные друг в друга, нельзя собрать и использовать.", "Сдвиньте один из предметов.", "Практика проектирования", true),
  R("EL-06", "Электрика", "практика", "warn", "Розетка у техники без удлинителя", "У компьютера, мониторов, принтера, ноутбука и роутера розетка в пределах ~1,0–1,2 м, чтобы не пользоваться удлинителем.", "Удлинители и тройники — типичная причина перегрева и пожаров.", "Добавьте розетку у рабочего места или сдвиньте технику.", "ПУЭ (общие требования); практика", true),
  R("ERG-01", "Спальня и гостиная", "эргономика", "warn", "Рабочее место за компьютером", "Столешница 720–760 мм, глубина ≥ 600 (с двумя мониторами ≥ 700), под столом место для ног ≥ 500 мм в глубину, за стулом ≥ 900 от края стола до препятствия, экран на расстоянии 500–750 мм от глаз, окно сбоку, не за спиной и не в экран.", "Утомляемость, осанка, блики.", "Поправьте размеры стола и расстановку; монитор на уровне глаз.", "Эргономика рабочего места; СанПиН 1.2.3685-21", true),
  R("PASS-05", "Проходы и габариты", "норма", "warn", "Минимальная ширина прохода", "Любой проход между мебелью и стеной или двумя предметами не уже 600 мм (главные маршруты — 900); щели от 100 до 600 мм — ни пройти, ни убирать.", "Узкие проходы неудобны, пыль и вещи застревают, не пронести крупное.", "Придвиньте предмет вплотную к стене/соседу или разведите их минимум на 600 мм.", "Эргономика; СП 59.13330 (доступность, минимальные проходы)", true),
  R("LIGHT-01", "Электрика", "норма", "error", "У света есть выключатель", "Каждый светильник управляется выключателем: в комнате со светильником есть выключатель или проходной выключатель (бра с выключателем на корпусе — исключение).", "Светильник без выключателя нельзя включить.", "Добавьте выключатель в комнате у двери.", "ПУЭ; практика", true),
  R("KIT-06", "Кухня", "практика", "warn", "Комплект кухонной техники", "На кухне есть холодильник, плита (варочная), духовка, микроволновка, посудомоечная машина и мойка.", "Без этого кухня неполная, и под технику не заложены розетки, вода и канализация.", "Добавьте недостающую технику в план и подведите коммуникации.", "Практика проектирования кухонь", true),
  R("PASS-03", "Проходы и габариты", "практика", "info", "Шкаф: зона открывания", "Перед распашным шкафом свободно 800–900 мм (раздвижным — 600–700).", "Иначе не открыть дверцы и ящики.", "Перенесите шкаф или замените двери на раздвижные.", "Эргономика", true),
  R("DOOR-01", "Двери и окна", "норма", "warn", "Ширина дверей", "Межкомнатные двери не уже 700–800 мм, санузел — не менее 600–700 мм, входная — 900 мм (проём в свету).", "Узкие двери неудобны и мешают заносить мебель, коляски, инвалидные кресла.", "Увеличьте проём или выберите полотно шире.", "СП 54.13330; СП 59.13330 (доступность)", true),
  R("KIT-07", "Кухня", "практика", "warn", "Верхние шкафы над холодильником, мойкой и плитой", "Над холодильником (антресоль), над мойкой и над варочной панелью есть верхний шкаф; над плитой это шкаф со встроенной выдвижной вытяжкой.", "Пустая стена над техникой — потерянное место для хранения; над плитой вытяжка обязательна.", "Добавьте верхний шкаф (антресоль) над недостающим модулем.", "практика проектирования кухонь", true),
  R("CURT-01", "Двери и окна", "практика", "warn", "Шторы на всех окнах", "У каждого окна есть штора шире проёма, у потолка до пола; нужны во всех комнатах, где есть окно.", "Без штор нет затемнения и приватности, а окно выглядит незаконченным.", "Нажмите «Шторы» или добавьте предмет «Штора» у окна.", "практика", true),
  R("CURT-02", "Двери и окна", "эргономика", "warn", "Зазор от шторы до мебели", "Между шторой и диваном, кроватью, креслом или шкафом — небольшой зазор 20–100 мм: штору можно задвигать, и она не цепляется за мебель.", "Вплотную к шторе мебель мешает её задвигать; пересечение значит, что штора «внутри» мебели.", "Сдвиньте мебель от окна или штору ближе к стене.", "практика", true),
  R("EL-07", "Электрика", "практика", "warn", "Розетки и выключатели: не в углу, не у проёма", "Центр точки не ближе 100 мм до угла комнаты и 70 мм до наличника, не в проёме; розетка не ниже 150 мм от пола. Под подоконником розетка допустима.", "Рамка упирается в стену или наличник, прибор нельзя нормально установить и подключить.", "Сдвиньте точку от угла/проёма.", "ПУЭ; практика монтажа", true),
  R("EL-08", "Электрика", "норма", "error", "Выключатель не за открытой дверью", "Выключатель никогда не оказывается за открытым полотном: у двери он стоит со стороны ручки в 70–600 мм от проёма; на стороне петель, куда открывается дверь, — только дальше ширины полотна.", "Со стороны петель дверь закрывает выключатель, и к нему идут в темноте через комнату.", "Перенесите выключатель на сторону ручки или переверните петли двери.", "практика проектирования", true),
  R("EL-09", "Электрика", "практика", "warn", "Розетка не за дверью", "Розетка не стоит на стороне петель ближе 350 мм от проёма, куда открывается дверь.", "Открытое полотно закрывает розетку.", "Перенесите розетку дальше от двери или на другую стену.", "практика проектирования", true),
  R("EL-10", "Электрика", "практика", "warn", "Розетка и выключатель не закрыты мебелью", "Перед точкой в пределах 300 мм от стены нет шкафа, стеллажа или холодильника на её высоте; выключатели стоят на высоте 900–1100 мм.", "Закрытой розеткой нельзя пользоваться, выключатель за мебелью не найти.", "Сдвиньте мебель или перенесите точку.", "практика монтажа", true),
  R("ERG-02", "Спальня и гостиная", "эргономика", "error", "Зона ног у стола свободна", "Под столешницей перед стулом — свободный проём шириной 600 мм и глубиной 500 мм: там нет системного блока, тумбы, принтера, ящиков и других предметов.", "Ноги некуда девать: нельзя сесть прямо и придвинуться к столу.", "Уберите предмет из-под стола в сторону от стула (системный блок — к краю стола или на столешницу, тумбу — к ножке стола).", "СанПиН 1.2.3685-21; ГОСТ Р ЕН 527-1 (рабочие столы); практика", true),
  R("WIN-01", "Двери и окна", "норма", "warn", "Естественный свет в жилых комнатах и кухне", "У жилых комнат и кухни есть окно.", "Требование к естественному освещению и инсоляции жилых помещений.", "Добавьте окно или переименуйте помещение (кладовая, гардероб).", "СП 52.13330; СанПиН 1.2.3685-21; СП 54.13330", true),
  R("WIN-02", "Двери и окна", "норма", "warn", "Площадь окон от площади пола", "Площадь световых проёмов жилой комнаты и кухни не меньше 1/8 площади пола (при глубокой комнате лучше 1/6).", "Меньше света: комната тёмная даже днём, нет нормальной инсоляции и проветривания.", "Увеличьте окно (ширина, высота, опустите подоконник) или уточните размеры окна в плане.", "СП 52.13330.2016 (естественное освещение); СанПиН 1.2.3685-21", true),
  R("ROOM-03", "Спальня и гостиная", "норма", "warn", "Спальня не проходная", "В спальню и детскую не проходят в другие жилые комнаты: через неё не должно быть единственного входа в кабинет, зону отдыха или другую комнату.", "Нет уединения, ночью ходят через спальню, мебель мешает проходу.", "Сделайте вход в соседнюю комнату из прихожей или коридора либо отнесите её к спальне как часть одного набора помещений (спальня + кабинет) осознанно.", "СП 54.13330.2022 (жилые многоквартирные), п. 5.7", true),
  R("WC-07", "Санузел", "практика", "info", "Санузел отапливается", "В санузле есть полотенцесушитель, радиатор или тёплый пол.", "Влажность и холод: плесень, холодный пол, бельё не сохнет.", "Добавьте полотенцесушитель (на горячую воду или электрический) или тёплый пол.", "практика; СП 60.13330 (отопление жилых зданий)", true),
  R("ROOM-01", "Спальня и гостиная", "норма", "warn", "Минимальные площади", "Жилая комната ≥ 8 м² (спальня на двоих комфортнее ≥ 10–12), общая комната ≥ 12 м², кухня ≥ 8 м² (кухня-ниша ≥ 5 м²).", "Меньшая площадь не вмещает мебель и проходы.", "Объедините или перераспределите помещения.", "СП 54.13330", true),
  R("ROOM-02", "Спальня и гостиная", "норма", "warn", "Высота потолков", "Высота помещений не менее 2,5 м (в мансардных — 2,2 м).", "Норма высоты жилых помещений.", "Проверьте высоту стены и потолок (натяжной съедает 3–10 см).", "СП 54.13330", true),
  R("BED-01", "Спальня и гостиная", "эргономика", "warn", "Подход к кровати", "С каждой длинной стороны двуспальной кровати проход 600–700 мм (у односпальной — хотя бы с одной).", "Нельзя заправить кровать, вставать по обе стороны.", "Отодвиньте кровать от стены/мебели или оставьте один подход, если места мало.", "Эргономика", true),
  R("BED-02", "Спальня и гостиная", "практика", "info", "Розетки у кровати", "По розетке (лучше двойной) по обе стороны кровати на 300–600 мм от пола или на уровне тумбы.", "Зарядки, ночники, прикроватные лампы.", "Добавьте розетки у изголовья.", "Практика проектирования", false),
  R("SOFA-02", "Спальня и гостиная", "эргономика", "warn", "Диван смотрит на телевизор", "Диван и кровать, если есть ТВ, ставятся лицом к экрану (угол до 30°), без бликов от окна.", "Иначе приходится смотреть вполоборота.", "Поверните диван (поле faceTo) или переставьте ТВ.", "Эргономика", true),
  R("SOFA-01", "Спальня и гостиная", "эргономика", "info", "Диван и журнальный стол", "Между диваном и журнальным столом 350–450 мм; между диваном и ТВ 2–3,5 м.", "Ноги, удобство, обзор экрана.", "Подберите расстояние.", "Эргономика", false),
  R("DESK-01", "Спальня и гостиная", "эргономика", "warn", "Рабочее место", "За столом место под стул: свободно 700–800 мм от края стола; окно сбоку, не в монитор.", "Иначе не отодвинуть стул.", "Сдвиньте стол или поставьте у стены вдоль окна.", "Эргономика; СанПиН 1.2.3685-21 (рабочее место)", true),
  R("DIN-01", "Кухня", "эргономика", "warn", "Обеденный стол", "Вокруг стола 800–900 мм до стены/мебели (минимум 600 мм при не отодвигаемых стульях).", "Нужно место для стула и прохода за спиной.", "Уменьшите стол, придвиньте к стене, возьмите раздвижной.", "Эргономика", true),
  R("KIT-01", "Кухня", "эргономика", "warn", "Проход между рядами кухни", "Между линиями шкафов 1000–1200 мм (минимум 900).", "Меньше — нельзя открыть дверцу и пройти, двоим не разойтись.", "Сократите глубину модулей или сдвиньте линию.", "Эргономика; практика проектирования кухонь", true),
  R("KIT-02", "Кухня", "эргономика", "warn", "Рабочий треугольник", "Мойка, плита и холодильник: стороны треугольника 1200–2700 мм, сумма 3,6–6,6 м (до 8 м в больших кухнях).", "Слишком далеко — лишние шаги, слишком близко — тесно.", "Переставьте мойку, плиту или холодильник.", "Эргономика (правило рабочего треугольника)", true),
  R("KIT-03", "Кухня", "эргономика", "warn", "Мойка рядом с плитой", "Между мойкой и плитой рабочая поверхность не менее 400 мм (лучше 600).", "Негде резать продукты, брызги и жир на мойку.", "Разведите мойку и плиту, поставьте между ними модуль.", "Практика проектирования кухонь", true),
  R("KIT-04", "Кухня", "практика", "info", "Высота рабочей зоны", "Столешница 850–900 мм (подбирается по росту), розетки над столешницей — 1050–1150 мм.", "Спина и руки.", "Проверьте высоту модулей и розеток.", "Эргономика", false),
  R("KIT-05", "Кухня", "норма", "warn", "Вытяжка и вентиляция кухни", "Над плитой вытяжка с отводом в вентканал (не в канал, где уже стоит газовое оборудование, и не в дымоход).", "Запах, влага, безопасность.", "Предусмотрите канал и розетку под вытяжку.", "СП 60.13330 (отопление, вентиляция); СП 402.1325800 (газ)", false),
  R("WC-01", "Санузел", "эргономика", "warn", "Место перед унитазом", "Свободно перед унитазом ≥ 600 мм (комфортно 800), от оси до стены/прибора ≥ 350–400 мм.", "Иначе тесно сидеть и вставать.", "Сдвиньте унитаз к центру или поверните.", "СП 54.13330; эргономика санузла", true),
  R("WC-02", "Санузел", "эргономика", "warn", "Место у раковины", "Перед раковиной свободно ≥ 700 мм.", "Умываться, не упираясь в стену/дверь.", "Сдвиньте раковину или дверь.", "Эргономика санузла", true),
  R("WC-03", "Санузел", "эргономика", "warn", "Подход к ванне и душу", "Перед ванной свободно ≥ 700 мм с длинной стороны; у душа ≥ 600 мм.", "Входить и вытираться.", "Пересмотрите расстановку.", "Эргономика санузла", true),
  R("WC-04", "Санузел", "норма", "warn", "Гидроизоляция мокрых зон", "Пол санузла и зон у душа/ванны с гидроизоляцией; уклон к трапу в душе 1–2%.", "Протечки к соседям — самая дорогая ошибка.", "Заложите гидроизоляцию в смету и чертёж.", "СП 71.13330 (изоляционные покрытия); СП 29.13330", false),
  R("WC-05", "Санузел", "норма", "error", "Мокрые зоны над жилыми комнатами соседей", "Нельзя переносить санузел и кухню над жилыми комнатами соседей снизу.", "Запрет на перепланировку.", "Сохраните расположение мокрых зон или согласуйте проект.", "Жилищный кодекс РФ (ст. 25–26); СП 54.13330", false),
  R("WC-06", "Санузел", "практика", "info", "Ревизия и инсталляция", "Люки доступа к коллекторам, счётчикам, кранам и стоякам; место под инсталляцию с учётом клавиши смыва.", "Ремонт без вскрытия плитки.", "Предусмотрите ревизионные люки.", "Практика", false),
  R("EL-01", "Электрика", "норма", "error", "Электробезопасность мокрых зон", "Розетки не ближе 0,6 м к ванне/душу, только вне зон 0–2, с УЗО ≤ 30 мА.", "Риск поражения током.", "Перенесите розетки, поставьте УЗО.", "ГОСТ Р 50571.7.701; ПУЭ", true),
  R("EL-02", "Электрика", "норма", "warn", "Розетки в жилых комнатах", "Не реже чем через 4 м по периметру комнаты (кроме дверных проёмов).", "Иначе удлинители.", "Добавьте розетки.", "СП 256.1325800", true),
  R("EL-03", "Электрика", "практика", "info", "Выключатель у двери", "Выключатель у каждой двери со стороны ручки (в 100–150 мм от наличника), высота 900–1100 мм.", "Свет включается входя.", "Переместите выключатель.", "Практика", true),
  R("EL-04", "Электрика", "норма", "warn", "Автоматы и сечение", "Автомат защищает кабель (ток ≤ допустимого), сумма мощности соответствует вводу.", "Перегрев и пожар.", "Подберите сечение/автомат по расчёту щита.", "ПУЭ; ГОСТ Р 50571.5.52", true),
  R("EL-05", "Электрика", "практика", "info", "Щит: доступ", "Перед щитом свободно ≥ 800–1000 мм, место с запасом модулей 20–30%.", "Обслуживание и расширение.", "Проверьте нишу и запас.", "ПУЭ; практика", false),
  R("SAFE-01", "Перепланировка и безопасность", "норма", "error", "Несущие стены", "Нельзя демонтировать несущие стены; проёмы — только по проекту и согласованию.", "Риск обрушения, незаконная перепланировка.", "Уберите демонтаж или закажите проект усиления.", "Жилищный кодекс РФ (ст. 25–29); СП 54.13330", true),
  R("SAFE-02", "Перепланировка и безопасность", "норма", "warn", "Согласование перепланировки", "Перенос мокрых зон, проёмы в несущих стенах, объединение с лоджией — через согласование (МВК).", "Штрафы, отказ при продаже.", "Оформите проект и согласование до работ.", "Жилищный кодекс РФ (гл. 4); региональные правила", false),
  R("SAFE-03", "Перепланировка и безопасность", "норма", "info", "Эвакуация и входная дверь", "Входная дверь открывается наружу или по проекту дома, ширина ≥ 900 мм; пути эвакуации свободны.", "Пожарная безопасность.", "Проверьте проект дома.", "СП 1.13130; СП 54.13330", false),
  R("VENT-01", "Вентиляция и инженерия", "норма", "warn", "Вентиляция кухни и санузла", "В кухне и санузле вытяжной канал; нельзя перекрывать приточно-вытяжные каналы, оставляйте зазор под дверью/решётку.", "Влага, плесень, нарушение тяги.", "Добавьте вентрешётку, подрез двери.", "СП 60.13330; СП 54.13330", false),
  R("VENT-02", "Вентиляция и инженерия", "практика", "info", "Радиаторы и мебель", "Не закрывайте радиаторы глухими шкафами и длинными шторами; зазор 50–100 мм.", "Теплоотдача падает до 20–30%.", "Сдвиньте мебель.", "Практика", false),
  R("PLUM-01", "Вентиляция и инженерия", "норма", "error", "Диаметр канализации", "Унитаз — 110 мм, остальные приборы — не менее 50 мм; уклон 1–3 см на метр.", "Засоры.", "Пересчитайте трассы.", "СП 30.13330", true),
  ...ROOM_KB,
];

// ---------- геометрия ----------
const rad = (d: number) => (d * Math.PI) / 180;
export interface Poly { pts: Pt[]; item: Item; kind: string; f: Pt; rx: Pt; w: number; d: number }
const rectPoly = (c: Pt, w: number, d: number, ax: Pt, fz: Pt): Pt[] => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sz]) => ({ x: c.x + ax.x * sx! * w / 2 + fz.x * sz! * d / 2, y: c.y + ax.y * sx! * w / 2 + fz.y * sz! * d / 2 }));
function pip(pt: Pt, poly: Pt[]) { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const a = poly[i]!, b = poly[j]!; if (a.y > pt.y !== b.y > pt.y && pt.x < ((b.x - a.x) * (pt.y - a.y)) / (b.y - a.y) + a.x) c = !c; } return c; }
function rayHit(o: Pt, d: Pt, a: Pt, b: Pt): number | null { const ex = b.x - a.x, ey = b.y - a.y, den = d.x * ey - d.y * ex; if (Math.abs(den) < 1e-9) return null; const t = ((a.x - o.x) * ey - (a.y - o.y) * ex) / den, u = ((a.x - o.x) * d.y - (a.y - o.y) * d.x) / den; return t >= 0 && u >= 0 && u <= 1 ? t : null; }
function segDist(p: Pt, a: Pt, b: Pt) { const vx = b.x - a.x, vy = b.y - a.y, l2 = vx * vx + vy * vy || 1, t = Math.max(0, Math.min(1, ((p.x - a.x) * vx + (p.y - a.y) * vy) / l2)); return Math.hypot(p.x - (a.x + vx * t), p.y - (a.y + vy * t)); }

const FLOORED = (it: Item) => (it.z ?? 0) < 500; // стоит на полу (настенные шкафы и зеркала не мешают проходу)
const isSwitchType = (t: string) => t === "switch" || t === "passthrough";
const IGNORE = new Set(["mirror", "wall_cabinet", "hood", "hood_slider", "tv", "ladder", "swing", "curtain"]);

/** Контуры комнат, функция «в какой комнате точка» и контуры предметов с ориентацией «лицом от ближайшей стены» (как в 3D). */
export function layout(p: Project, items: Item[]) {
  const edges: [Pt, Pt][] = []; for (const r of p.rooms) if (r.outline) for (let i = 0; i < r.outline.length; i++) edges.push([r.outline[i]!, r.outline[(i + 1) % r.outline.length]!]);
  const roomOf = (pt: Pt): Room | undefined => p.rooms.find((r) => r.outline && pip(pt, r.outline));
  const polys: Poly[] = items.map((it) => {
    const kind = it.kind ?? inferKind(it.name, it.z, it.h), th0 = rad(it.rot ?? 0);
    const rx0 = { x: Math.cos(th0), y: Math.sin(th0) }, fz0 = { x: -Math.sin(th0), y: Math.cos(th0) };
    let best = 1e12, n = { x: 0, y: 1 };
    for (const [a, b] of edges) { const dd = segDist(it.pos, a, b); if (dd < best) { best = dd; const vx = b.x - a.x, vy = b.y - a.y, l2 = vx * vx + vy * vy || 1, t = Math.max(0, Math.min(1, ((it.pos.x - a.x) * vx + (it.pos.y - a.y) * vy) / l2)), cx = a.x + vx * t, cy = a.y + vy * t, l = Math.hypot(it.pos.x - cx, it.pos.y - cy) || 1; n = { x: (it.pos.x - cx) / l, y: (it.pos.y - cy) / l }; } }
    if (it.faceTo) { const l = Math.hypot(it.faceTo.x - it.pos.x, it.faceTo.y - it.pos.y) || 1; n = { x: (it.faceTo.x - it.pos.x) / l, y: (it.faceTo.y - it.pos.y) / l }; }
    // «лицо» — та из четырёх сторон габарита, что смотрит дальше всего от ближайшей стены; сам габарит остаётся как в плане (w вдоль rot, d поперёк)
    let cands = [fz0, { x: -fz0.x, y: -fz0.y }, rx0, { x: -rx0.x, y: -rx0.y }]; if (kind === "bed") cands = it.w > it.d ? cands.slice(2) : cands.slice(0, 2); /* кровать: изголовье только у короткой стороны */ let f = fz0, bd = -2;
    for (const c of cands) { const dp = c.x * n.x + c.y * n.y; if (dp > bd + 1e-6) { bd = dp; f = c; } }
    const alongFz = Math.abs(f.x * fz0.x + f.y * fz0.y) > 0.5, rx = { x: -f.y, y: f.x }, w = alongFz ? it.w : it.d, d = alongFz ? it.d : it.w;
    return { pts: rectPoly(it.pos, w, d, rx, f), item: it, kind, f, rx, w, d };
  });
  return { edges, roomOf, polys };
}
function shrink(pts: Pt[], k: number): Pt[] { const cx = pts.reduce((a, q) => a + q.x, 0) / pts.length, cy = pts.reduce((a, q) => a + q.y, 0) / pts.length; return pts.map((q) => ({ x: cx + (q.x - cx) * k, y: cy + (q.y - cy) * k })); }
/** Наименьший зазор между двумя многоугольниками, мм (0 — пересекаются). */
export function polyGap(a: Pt[], b: Pt[]): number {
  if (overlaps(a, b)) return 0;
  let m = 1e12;
  for (const [P1, P2] of [[a, b], [b, a]] as const) for (const q of P1) for (let i = 0; i < P2.length; i++) m = Math.min(m, segDist(q, P2[i]!, P2[(i + 1) % P2.length]!));
  return m;
}
export function overlaps(a: Pt[], b: Pt[]): boolean {
  const axes = (poly: Pt[]) => poly.map((q, i) => { const n = poly[(i + 1) % poly.length]!; return { x: -(n.y - q.y), y: n.x - q.x }; });
  for (const ax of [...axes(a), ...axes(b)]) { const pr = (poly: Pt[]) => poly.map((q) => q.x * ax.x + q.y * ax.y), pa = pr(a), pb = pr(b); if (Math.max(...pa) <= Math.min(...pb) + 1 || Math.max(...pb) <= Math.min(...pa) + 1) return false; }
  return true;
}

export function audit(p: Project): Audit {
  const f: AuditFinding[] = [], rules = new Map(KB.map((r) => [r.id, r]));
  const add = (id: string, message: string, ref?: string, sev?: Sev) => { const r = rules.get(id)!; f.push({ ruleId: id, topic: r.topic, severity: sev ?? r.severity, title: r.title, message, ...(ref ? { ref } : {}), fix: r.fix, source: r.source }); };
  const items = p.items.filter((i) => i.stage !== "demolition");
  const { edges, roomOf, polys } = layout(p, items);
  const blockers = (self: Poly) => polys.filter((q) => q !== self && FLOORED(q.item) && !IGNORE.has(q.kind));
  const clearance = (o: Pt, dir: Pt, self: Poly, max = 1500, skip?: (q: Poly) => boolean, flush = false): number => {
    let m = max; const segs: [Pt, Pt][] = [...edges], st = { x: o.x + dir.x * 2, y: o.y + dir.y * 2 };
    if (flush && !roomOf(st)) return 0; // уже в стене
    if (flush && blockers(self).some((q) => !skip?.(q) && pip(st, q.pts))) return 0; // вплотную сосед: прохода нет вовсе (иначе луч считал бы глубину соседа)
    for (const q of blockers(self)) if (!skip?.(q)) for (let i = 0; i < q.pts.length; i++) segs.push([q.pts[i]!, q.pts[(i + 1) % q.pts.length]!]);
    for (const [a, b] of segs) { const t = rayHit({ x: o.x + dir.x * 2, y: o.y + dir.y * 2 }, dir, a, b); if (t !== null && t < m) m = t; }
    return Math.max(0, m);
  };
  const front = (q: Poly, skip?: (q: Poly) => boolean) => { const o0 = { x: q.item.pos.x + q.f.x * q.d / 2, y: q.item.pos.y + q.f.y * q.d / 2 }; let m = 1e9; for (const s of [-0.35, 0, 0.35]) m = Math.min(m, clearance({ x: o0.x + q.rx.x * q.w * s, y: o0.y + q.rx.y * q.w * s }, q.f, q, 1500, skip)); return Math.round(m); };
  const side = (q: Poly, sgn: 1 | -1, skip?: (q: Poly) => boolean) => { const o0 = { x: q.item.pos.x + q.rx.x * sgn * q.w / 2, y: q.item.pos.y + q.rx.y * sgn * q.w / 2 }; let m = 1e9; for (const s of [-0.25, 0, 0.25]) m = Math.min(m, clearance({ x: o0.x + q.f.x * q.d * s, y: o0.y + q.f.y * q.d * s }, { x: q.rx.x * sgn, y: q.rx.y * sgn }, q, 1500, skip)); return Math.round(m); };
  const nm = (q: Poly) => q.item.name || q.kind;
  const small = (q: Poly) => ["chair", "stool", "armchair", "pouf"].includes(q.kind) || !q.item.name || /стул|табурет|кресл/i.test(q.item.name);
  const need: Record<string, [string, number, number]> = { toilet: ["WC-01", 600, 800], toilet_wall: ["WC-01", 600, 800], sink: ["WC-02", 700, 800], sink_pedestal: ["WC-02", 700, 800], sink_wall: ["WC-02", 700, 800], sink_vessel: ["WC-02", 700, 800], sink_counter: ["WC-02", 700, 800], shower: ["WC-03", 600, 700], wardrobe: ["PASS-03", 700, 900], desk: ["DESK-01", 650, 800], kitchen_base: ["KIT-01", 900, 1100], kitchen_sink: ["KIT-01", 900, 1100], kitchen_hob: ["KIT-01", 900, 1100] };
  const doneKitchen = new Set<string>();
  for (const q of polys) {
    const rule = need[q.kind]; if (!rule || !FLOORED(q.item) || (q.kind.startsWith("kitchen") && Math.min(q.item.w, q.item.d) < 300) || q.item.stage === "existing" && q.kind === "shaft") continue;
    if (q.kind.startsWith("kitchen") && (q.item.z ?? 0) > 100) continue;
    if (polys.some((t) => t !== q && ["table", "desk"].includes(t.kind) && (q.item.z ?? 0) < 100 && q.item.h < t.item.h && overlaps(t.pts, q.pts))) continue; // тумба и системный блок под столом
    if (q.kind.startsWith("kitchen") && polys.some((o) => o !== q && o.kind.startsWith("kitchen") && FLOORED(o.item) && pip({ x: q.item.pos.x + q.f.x * (q.d / 2 + 30), y: q.item.pos.y + q.f.y * (q.d / 2 + 30) }, o.pts))) continue; // угловая заглушка: спереди вплотную соседний модуль — это возврат столешницы, а не рабочий фронт
    const c = front(q, q.kind === "desk" || q.kind === "table" ? (x) => small(x) || /системн|монитор|ноутбук|принтер/i.test(x.item.name) : undefined); const [id, min, good] = rule;
    if (c < min) add(id, `${nm(q)}: перед прибором/мебелью свободно ${c} мм, нужно не менее ${min} (комфортно ${good}).`, q.item.id, c < min * 0.7 ? "error" : undefined);
    if (q.kind.startsWith("kitchen") && !doneKitchen.has(q.item.id)) doneKitchen.add(q.item.id);
  }
  // унитаз: от оси до стены/прибора с обеих сторон ≥ 350
  for (const q of polys) if (q.kind === "toilet" || q.kind === "toilet_wall") { const l = side(q, 1) + q.w / 2, r = side(q, -1) + q.w / 2; const m = Math.min(l, r); if (m < 350) add("WC-01", `${nm(q)}: от оси унитаза до стены/прибора ${Math.round(m)} мм, нужно не менее 350–400.`, q.item.id); }
  // ванна: подход с длинной стороны
  for (const q of polys) if (q.kind === "bath") { const m = q.d <= q.w ? front(q) : Math.max(side(q, 1), side(q, -1)); if (m < 600) add("WC-03", `${nm(q)}: свободный подход к ванне ${m} мм, нужно не менее 700.`, q.item.id, m < 700 && m >= 600 ? "info" : undefined); else if (m < 700) add("WC-03", `${nm(q)}: подход к ванне ${m} мм — допустимо, удобнее 700.`, q.item.id, "info"); }
  // кровать: подходы с длинных сторон
  for (const q of polys) if (q.kind === "bed") {
    const a = side(q, 1), b = side(q, -1), dbl = Math.min(q.item.w, q.item.d) >= 1300, lo = Math.min(a, b), hi = Math.max(a, b);
    if (dbl && lo < 590) add("BED-01", `${nm(q)} (двуспальная): подход с одной стороны ${lo} мм, нужно 600–700 с каждой.`, q.item.id, hi >= 600 ? "info" : "warn");
    if (!dbl && hi < 600) add("BED-01", `${nm(q)}: к кровати нет подхода (${hi} мм), нужно хотя бы с одной стороны 600.`, q.item.id);
  }
  // стол: вокруг 800/600
  const chairs = (x: Poly) => small(x);
  for (const q of polys) if (q.kind === "table" || q.kind === "table_round") { const back = clearance({ x: q.item.pos.x - q.f.x * q.d / 2, y: q.item.pos.y - q.f.y * q.d / 2 }, { x: -q.f.x, y: -q.f.y }, q, 1500, chairs); const sides = [side(q, 1, chairs), side(q, -1, chairs), front(q, chairs), back]; const m = Math.min(...sides); if (Math.min(q.item.w, q.item.d) < 750) continue; if (m < 600) add("DIN-01", `${nm(q)}: вокруг стола минимум ${m} мм до стены/мебели (без учёта стульев), нужно 800–900 (хотя бы 600).`, q.item.id, "info"); else if (m < 800) add("DIN-01", `${nm(q)}: вокруг стола ${m} мм — допустимо, удобнее 800–900.`, q.item.id, "info"); }
  // рабочий треугольник
  for (const r of p.rooms) {
    const inR = polys.filter((q) => r.outline && pip(q.item.pos, r.outline)), s = inR.find((q) => q.kind === "kitchen_sink"), h = inR.find((q) => q.kind === "kitchen_hob"), fr = inR.find((q) => q.kind === "fridge");
    if (s && h) { const g = Math.hypot(s.item.pos.x - h.item.pos.x, s.item.pos.y - h.item.pos.y) - (s.w + h.w) / 2; if (g < 400) add("KIT-03", `Мойка и плита: между ними ${Math.round(Math.max(0, g))} мм столешницы, нужно не менее 400 (лучше 600).`, s.item.id); }
    if (s && h && fr) {
      const d = (a: Poly, b: Poly) => Math.hypot(a.item.pos.x - b.item.pos.x, a.item.pos.y - b.item.pos.y), L = [d(s, h), d(h, fr), d(fr, s)], sum = L[0]! + L[1]! + L[2]!;
      const area2 = Math.abs((h.item.pos.x - s.item.pos.x) * (fr.item.pos.y - s.item.pos.y) - (fr.item.pos.x - s.item.pos.x) * (h.item.pos.y - s.item.pos.y)), linear = area2 < 0.12 * Math.max(...L) ** 2;
      if (linear) { const span = Math.max(...L), sinkMid = d(s, h) < span && d(s, fr) < span; if (!sinkMid) add("KIT-02", `Линейная кухня в «${r.name}»: мойка должна стоять между плитой и холодильником (сейчас крайняя).`, s.item.id); else if (span > 4000) add("KIT-02", `Линейная кухня в «${r.name}»: расстояние между плитой и холодильником ${Math.round(span)} мм, больше 4 м — лишние шаги.`, s.item.id, "info"); }
      else if (Math.min(...L) < 1000 || Math.max(...L) > 2900 || sum > 8000 || sum < 3400) add("KIT-02", `Рабочий треугольник в «${r.name}»: стороны ${L.map((x) => Math.round(x)).join(" / ")} мм, сумма ${Math.round(sum)} мм (норма 3600–6600, до 8000 в больших кухнях).`, s.item.id);
    }
  }
  // дверной размах
  for (const o of p.openings) if (o.kind === "door") {
    const w = p.walls.find((x) => x.id === o.wall); if (!w) continue;
    const L = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y), dx = (w.b.x - w.a.x) / L, dy = (w.b.y - w.a.y) / L, hs = (o.hinge ?? "start") === "start", off = hs ? o.offset : o.offset + o.width, hp = { x: w.a.x + dx * off, y: w.a.y + dy * off };
    for (const q of polys) {
      if (!FLOORED(q.item) || IGNORE.has(q.kind)) continue;
      const room = p.rooms.find((r) => r.outline && r.walls.includes(o.wall) && pip(q.item.pos, r.outline) && (!o.room || r.id === o.room)); if (!room) continue;
      const samp = [...q.pts, ...q.pts.map((a, i) => ({ x: (a.x + q.pts[(i + 1) % 4]!.x) / 2, y: (a.y + q.pts[(i + 1) % 4]!.y) / 2 }))];
      const ld = { x: hs ? dx : -dx, y: hs ? dy : -dy };
      if (samp.some((s) => Math.hypot(s.x - hp.x, s.y - hp.y) < o.width * 0.95 && Math.abs((s.x - hp.x) * -dy + (s.y - hp.y) * dx) > 80 && (s.x - hp.x) * ld.x + (s.y - hp.y) * ld.y > -50)) add("PASS-02", `Дверь ${o.id} (${o.width} мм) ${o.room ? "" : "— если она открывается в эту комнату, "}упирается в «${nm(q)}» в комнате «${room.name}».`, o.id, o.room ? undefined : "warn");
    }
  }
  // проходные спальни: вход в другую жилую комнату только через спальню
  { const roomAt = (pt: Pt) => p.rooms.find((r) => r.outline && pip(pt, r.outline)); const link: [string, string][] = [];
    for (const o of p.openings) { if (o.kind === "window") continue; const w = p.walls.find((x) => x.id === o.wall); if (!w) continue; const L = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y) || 1, dx = (w.b.x - w.a.x) / L, dy = (w.b.y - w.a.y) / L, t = o.offset + o.width / 2, mx = w.a.x + dx * t, my = w.a.y + dy * t, d = w.thickness / 2 + 250;
      const A = roomAt({ x: mx - dy * d, y: my + dx * d }), B = roomAt({ x: mx + dy * d, y: my - dx * d }); if (A && B && A.id !== B.id) link.push([A.id, B.id]); }
    const hallLike = (r: Room) => /прихож|коридор|холл|гостин|кухн/i.test(r.name), bed = (r: Room) => /спальн|детск/i.test(r.name) && !/гостин/i.test(r.name);
    for (const r of p.rooms) { if (!bed(r)) continue; const nb = link.filter((l) => l.includes(r.id)).map((l) => p.rooms.find((x) => x.id === (l[0] === r.id ? l[1] : l[0]))!).filter(Boolean);
      for (const q of nb) { if (hallLike(q) || /санузел|ванн|гардероб/i.test(q.name)) continue; const alt = link.filter((l) => l.includes(q.id)).map((l) => (l[0] === q.id ? l[1] : l[0])).filter((id) => id !== r.id).map((id) => p.rooms.find((x) => x.id === id)!).filter((x) => x && hallLike(x)); if (!alt.length) add("ROOM-03", `В «${q.name}» попадают только через спальню «${r.name}»: спальня проходная.`, r.id); } } }
  // двери: ширина
  for (const o of p.openings) if (o.kind === "door") { const r = p.rooms.find((x) => x.walls.includes(o.wall)), wet = r ? /ванн|санузел|туалет|wc/i.test(r.name) : false, min = wet ? 600 : 700; if (o.width < min) add("DOOR-01", `Дверь ${o.id}: ширина ${o.width} мм, не менее ${min}${wet ? "" : " (лучше 800)"}.`, o.id); else if (!wet && o.width < 800) add("DOOR-01", `Дверь ${o.id}: ширина ${o.width} мм — допустимо, но удобнее 800–900.`, o.id, "info"); }
  // окна, площади, высоты
  for (const r of p.rooms) {
    if (!r.outline) continue; const area = polygonArea(r.outline) / 1e6, n = r.name, wins = p.openings.filter((o) => o.kind === "window" && r.walls.includes(o.wall)).length;
    const wet = /ванн|санузел|туалет|wc/i.test(n), living = !wet && /спальн|гостин|детск|кабинет/i.test(n), kitchen = /кухн/i.test(n);
    const ownWins = p.openings.filter((o) => o.kind === "window" && (o.room ? o.room === r.id : r.walls.includes(o.wall)));
    if ((living || kitchen) && !wins) add("WIN-01", `«${r.name}»: нет окна.`, r.id);
    if ((living || kitchen) && ownWins.length) { const g = ownWins.reduce((s, o) => s + (o.width * o.height) / 1e6, 0), ratio = g / area; if (ratio < 1 / 8) add("WIN-02", `«${r.name}»: окна ${g.toFixed(2)} м² на ${area.toFixed(1)} м² пола, это 1/${(1 / ratio).toFixed(1)}; нужно не меньше 1/8 (≥ ${(area / 8).toFixed(2)} м²).`, r.id); }
    if (wet && !p.devices.some((d) => d.type === "radiator" && (d.host as { room?: string }).room === r.id)) add("WC-07", `«${r.name}»: нет прибора отопления (полотенцесушитель, радиатор). Если есть тёплый пол, отметьте его в проекте.`, r.id);
    if (living && /спальн|детск|кабинет/i.test(n) && !/гостин/i.test(n) && area < 8) add("ROOM-01", `«${r.name}»: ${area.toFixed(1)} м² меньше 8 м²${/кабинет/i.test(n) ? " (для кабинета это рекомендация, не жилая комната)" : ""}.`, r.id, /кабинет/i.test(n) ? "info" : "warn");
    if (/гостин/i.test(n) && !kitchen && area < 12) add("ROOM-01", `«${r.name}»: ${area.toFixed(1)} м² меньше 12 м².`, r.id);
    if (kitchen && !/гостин/i.test(n) && area < 8) add("ROOM-01", `«${r.name}»: ${area.toFixed(1)} м² меньше 8 м².`, r.id, area < 5 ? "error" : "warn");
    const hh = Math.max(...r.walls.map((id) => p.walls.find((w) => w.id === id)?.height ?? 2700), 0); if (!wet && hh && hh < 2500) add("ROOM-02", `«${r.name}»: высота стен ${hh} мм меньше 2500.`, r.id);
    // выключатель у двери
    for (const o of p.openings.filter((x) => x.kind === "door" && r.walls.includes(x.wall) && (!x.room || x.room === r.id))) { const w = p.walls.find((x) => x.id === o.wall)!, L = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y), cx = w.a.x + ((w.b.x - w.a.x) / L) * (o.offset + o.width / 2), cy = w.a.y + ((w.b.y - w.a.y) / L) * (o.offset + o.width / 2); const sw = p.devices.filter((d) => ["switch", "passthrough"].includes(d.type) && "wall" in d.host && (d.host.room ? d.host.room === r.id : true)); const near = sw.some((d) => { const dw = p.walls.find((x) => x.id === (d.host as { wall: string }).wall); if (!dw) return false; const dl = Math.hypot(dw.b.x - dw.a.x, dw.b.y - dw.a.y), px = dw.a.x + ((dw.b.x - dw.a.x) / dl) * (d.host as { offset: number }).offset, py = dw.a.y + ((dw.b.y - dw.a.y) / dl) * (d.host as { offset: number }).offset; return Math.hypot(px - cx, py - cy) < 1600; }); if (sw.length && !near && !wet) add("EL-03", `«${r.name}»: у двери ${o.id} нет выключателя в радиусе 1,6 м.`, o.id, "info"); }
  }
  // пересечения предметов
  const inRoomOf = (q: Poly) => roomOf(q.item.pos)?.id ?? "";
  for (let i = 0; i < polys.length; i++) for (let j = i + 1; j < polys.length; j++) {
    const a = polys[i]!, b = polys[j]!; if (small(a) || small(b) || inRoomOf(a) !== inRoomOf(b)) continue;
    if ((a.kind === "curtain" && b.kind === "swing") || (b.kind === "curtain" && a.kind === "swing")) continue; // качели подвесные, штору не задевают
    const isT = (x: Poly) => ["table", "table_round", "desk"].includes(x.kind), under = (t: Poly, o: Poly) => isT(t) && (o.item.z ?? 0) < 100 && o.item.h < t.item.h; if (under(a, b) || under(b, a)) continue; // под столом: системный блок, тумба
    const a0 = a.item.z ?? 0, a1 = a0 + a.item.h, b0 = b.item.z ?? 0, b1 = b0 + b.item.h; if (a1 - 10 <= b0 || b1 - 10 <= a0) continue;
    if (overlaps(a.pts, b.pts)) add("PASS-04", `«${nm(a)}» и «${nm(b)}» пересекаются${roomOf(a.item.pos) ? ` в комнате «${roomOf(a.item.pos)!.name}»` : ""}.`, a.item.id);
  }
  // минимальная ширина прохода (щели 100–600 мм)
  const tall = polys.filter((q) => FLOORED(q.item) && !IGNORE.has(q.kind) && !small(q) && q.item.h >= 700 && !/системн|монитор|ноутбук|принтер/i.test(q.item.name));
  for (const q of tall) {
    const dirs: [Pt, Pt, number][] = [[q.f, q.rx, q.d / 2], [{ x: -q.f.x, y: -q.f.y }, q.rx, q.d / 2], [q.rx, q.f, q.w / 2], [{ x: -q.rx.x, y: -q.rx.y }, q.f, q.w / 2]];
    const lens = [q.w, q.w, q.d, q.d];
    dirs.forEach(([dir, along, half], k) => {
      const o0 = { x: q.item.pos.x + dir.x * half, y: q.item.pos.y + dir.y * half }, cs = [-0.3, 0, 0.3].map((s2) => clearance({ x: o0.x + along.x * lens[k]! * s2, y: o0.y + along.y * lens[k]! * s2 }, dir, q, 1500, (x) => small(x) || x.item.h < 300, true));
      const mid = cs[1]!; if (cs.filter((c) => c > 260 && c < 590).length >= 2 && mid > 260 && mid < 590) add("PASS-05", `«${nm(q)}»: проход рядом ${Math.round(mid)} мм, меньше минимума 600 (щель между предметом и стеной/мебелью).`, q.item.id, mid < 450 ? "warn" : "info");
    });
  }
  // техника и розетки
  const powered = /монитор|компьютер(?!н.* стул)|системн|принтер|ноутбук|роутер/i, wallMap = new Map(p.walls.map((w) => [w.id, w]));
  const socks = p.devices.filter((d) => d.type.startsWith("socket")).map((d) => ({ d, pos: devicePos(d, wallMap) })).filter((x) => x.pos);
  for (const q of polys) if (powered.test(q.item.name) && !/стул/i.test(q.item.name)) {
    const rm = roomOf(q.item.pos); const near = socks.filter((x) => (!rm || (x.d.host as { room?: string }).room === rm.id)).map((x) => Math.hypot(x.pos!.x - q.item.pos.x, x.pos!.y - q.item.pos.y));
    const m = near.length ? Math.min(...near) : Infinity;
    if (m > 1200) add("EL-06", `«${nm(q)}»: ближайшая розетка в ${Number.isFinite(m) ? Math.round(m) + " мм" : "комнате не найдена"} — понадобится удлинитель.`, q.item.id);
    else if (m > 1000) add("EL-06", `«${nm(q)}»: розетка в ${Math.round(m)} мм — на пределе, лучше ближе.`, q.item.id, "info");
  }
  // у света есть выключатель
  const wm2 = new Map(p.walls.map((w) => [w.id, w])), devRoom = (d: (typeof p.devices)[number]): string | undefined => (d.host as { room?: string }).room ?? (() => { const q = devicePos(d, wm2); return q ? roomOf({ x: q.x, y: q.y })?.id : undefined; })();
  for (const r of p.rooms) {
    const lamps = p.devices.filter((d) => d.type.startsWith("light") && devRoom(d) === r.id && !/на корпусе/i.test(d.label ?? "")); if (!lamps.length) continue;
    const sw = p.devices.some((d) => ["switch", "passthrough"].includes(d.type) && (devRoom(d) === r.id || r.walls.includes((d.host as { wall?: string }).wall ?? "")));
    if (!sw) add("LIGHT-01", `«${r.name}»: ${lamps.length} светильник(ов), но нет ни одного выключателя в комнате.`, r.id);
  }
  // кухня: комплект техники
  for (const r of p.rooms.filter((x) => /кухн/i.test(x.name))) {
    const ks = polys.filter((q) => roomOf(q.item.pos)?.id === r.id).map((q) => q.kind), has = (k: string[]) => k.some((x) => ks.includes(x));
    const need2: [string, string[]][] = [["холодильник", ["fridge"]], ["плита (варочная панель)", ["kitchen_hob"]], ["духовка", ["oven"]], ["микроволновка", ["microwave"]], ["посудомоечная машина", ["dishwasher"]], ["мойка", ["kitchen_sink"]]];
    const miss = need2.filter(([, k]) => !has(k)).map(([n2]) => n2); if (miss.length) add("KIT-06", `«${r.name}»: не хватает техники — ${miss.join(", ")}.`, r.id);
  }
  // размещение розеток и выключателей на стене
  for (const pt of wallPoints(p)) for (const is of pointIssues(p, pt)) {
    const id = is.kind === "hidden" || (is.kind === "height" && isSwitchType(pt.dev.type)) ? "EL-10" : is.kind === "behind-door" ? (isSwitchType(pt.dev.type) ? "EL-08" : "EL-09") : is.kind === "door-side" || is.kind === "switch-far" ? "EL-08" : "EL-07";
    add(id, `${DEVICE_INFO[pt.dev.type]?.name ?? pt.dev.type} ${pt.dev.id}${pt.room ? ` («${pt.room.name}»)` : ""}: ${is.message}.`, pt.dev.id);
  }
  // кухня: верхние шкафы над холодильником, мойкой и плитой
  for (const r of p.rooms.filter((x) => /кухн/i.test(x.name))) {
    const inRoom = polys.filter((q) => roomOf(q.item.pos)?.id === r.id), uppers = inRoom.filter((q) => (q.item.z ?? 0) >= 1200 && q.kind === "wall_cabinet");
    const over = (q: Poly) => uppers.some((u) => overlaps(shrink(u.pts, 0.5), shrink(q.pts, 0.5)));
    for (const [name, kinds] of [["холодильником", ["fridge"]], ["мойкой", ["kitchen_sink"]], ["плитой (с выдвижной вытяжкой)", ["kitchen_hob"]]] as const)
      for (const q of inRoom.filter((x) => kinds.includes(x.kind as never))) if (!over(q)) add("KIT-07", `«${r.name}»: над ${name} нет верхнего шкафа («${nm(q)}»).`, q.item.id);
  }
  // шторы
  for (const s of curtainSpots(p)) if (!hasCurtain(p, s)) add("CURT-01", `«${s.room.name}»: у окна ${s.opening.id} (${s.opening.width} мм) нет шторы.`, s.opening.id);
  for (const c of polys.filter((q) => isCurtain(q.item)))
    for (const q of polys) {
      if (q === c || isCurtain(q.item) || !FLOORED(q.item) || q.item.h < 400 || small(q) || !/sofa|bed|armchair|wardrobe|bookshelf|desk|table|nightstand/.test(q.kind)) continue;
      if ((q.item.z ?? 0) + q.item.h <= (c.item.z ?? 0)) continue; // предмет ниже низа шторы — не мешает
      const g = polyGap(c.pts, q.pts); if (g > 600) continue;
      if (g < 0.5) add("CURT-02", `Штора «${nm(c)}» пересекается с «${nm(q)}».`, q.item.id, "error");
      else if (g < 20) add("CURT-02", `Между шторой и «${nm(q)}» зазор ${Math.round(g)} мм — меньше 20: штору не задвинуть.`, q.item.id);
    }
  // диван к телевизору
  for (const sf of polys.filter((x) => x.kind === "sofa")) {
    const tv = polys.find((t) => t.kind === "tv" && roomOf(t.item.pos)?.id === roomOf(sf.item.pos)?.id); if (!tv) continue;
    const v = { x: tv.item.pos.x - sf.item.pos.x, y: tv.item.pos.y - sf.item.pos.y }, l = Math.hypot(v.x, v.y) || 1, cos = (v.x * sf.f.x + v.y * sf.f.y) / l;
    if (cos < Math.cos(rad(30))) add("SOFA-02", `Диван «${nm(sf)}» смотрит не на «${nm(tv)}» (отклонение ${Math.round((Math.acos(Math.max(-1, Math.min(1, cos))) * 180) / Math.PI)}°).`, sf.item.id);
  }
  // рабочее место за компьютером
  for (const ch of polys.filter((x) => /компьютерн|офисн|рабоч.* стул/i.test(x.item.name))) {
    const desk = polys.filter((x) => (x.kind === "table" || /стол|стенка/i.test(x.item.name)) && x.item.h < 900 && !small(x)).map((x) => { const v = { x: ch.item.pos.x - x.item.pos.x, y: ch.item.pos.y - x.item.pos.y }, fwd = v.x * x.f.x + v.y * x.f.y, lat = v.x * x.rx.x + v.y * x.rx.y; return { x, fwd, lat }; }).filter((c) => c.fwd > c.x.d / 2 - 100 && c.fwd < c.x.d / 2 + 700 && Math.abs(c.lat) < c.x.w / 2 + 100 && c.x.f.x * ch.f.x + c.x.f.y * ch.f.y < -0.7).sort((u, v) => u.fwd - v.fwd)[0];
    if (!desk) { add("ERG-01", `Стул «${nm(ch)}» не стоит у стола — рабочее место не образовано.`, ch.item.id, "info"); continue; }
    const d = desk.x;
    { // зона ног: 600 × 500 мм под столешницей по оси стула, от переднего края стола вглубь
      const q4 = (a: number, b: number) => ({ x: d.item.pos.x + d.rx.x * a + d.f.x * b, y: d.item.pos.y + d.rx.y * a + d.f.y * b });
      const leg = [q4(desk.lat - 300, d.d / 2 - 500), q4(desk.lat + 300, d.d / 2 - 500), q4(desk.lat + 300, d.d / 2), q4(desk.lat - 300, d.d / 2)];
      for (const q of polys) if (q !== d && q !== ch && !small(q) && FLOORED(q.item) && !isCurtain(q.item) && !["radiator", "swing", "mirror", "tv"].includes(q.kind) && overlaps(leg, q.pts)) add("ERG-02", `Под столом «${nm(d)}» в зоне ног у стула «${nm(ch)}» стоит «${nm(q)}» — ноги некуда деть.`, q.item.id);
    }
    const mons = polys.filter((m) => /монитор/i.test(m.item.name) && Math.abs(m.item.pos.x - d.item.pos.x) < d.w && Math.abs(m.item.pos.y - d.item.pos.y) < d.w);
    if (d.item.h < 700 || d.item.h > 780) add("ERG-01", `Стол «${nm(d)}»: высота ${d.item.h} мм, для работы за компьютером нужно 720–760.`, d.item.id);
    if (d.d < 600) add("ERG-01", `Стол «${nm(d)}»: глубина ${d.d} мм, для монитора нужно не менее 600 (с двумя мониторами лучше 700).`, d.item.id);
    else if (mons.length > 1 && d.d < 700) add("ERG-01", `Стол «${nm(d)}»: два монитора на глубине ${d.d} мм — допустимо, но экраны будут ближе 500–600 мм; лучше 700 или кронштейны.`, d.item.id, "info");
    const behind = clearance({ x: ch.item.pos.x, y: ch.item.pos.y }, d.f, ch, 3000, (q) => q === d); const fromEdge = Math.round(desk.fwd - d.d / 2 + behind);
    if (fromEdge < 900) add("ERG-01", `За стулом «${nm(ch)}» от края стола свободно ${fromEdge} мм, нужно не менее 900, чтобы отодвинуться и встать.`, ch.item.id);
    const wins = p.openings.filter((o) => o.kind === "window"), wallM = new Map(p.walls.map((w) => [w.id, w]));
    for (const o of wins) {
      const w = wallM.get(o.wall), rmC = roomOf(ch.item.pos); if (!w || !rmC || !rmC.walls.includes(o.wall) || o.room !== rmC.id) continue;
      const L = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y), c = { x: w.a.x + ((w.b.x - w.a.x) / L) * (o.offset + o.width / 2), y: w.a.y + ((w.b.y - w.a.y) / L) * (o.offset + o.width / 2) }, v = { x: c.x - ch.item.pos.x, y: c.y - ch.item.pos.y }, dist = Math.hypot(v.x, v.y) || 1;
      if ((v.x * -d.f.x + v.y * -d.f.y) / dist > 0.85 && dist < 2500) add("ERG-01", `Окно ${o.id} почти точно за монитором: контровой свет и блики; лучше окно сбоку, шторы или жалюзи.`, ch.item.id, "info");
    }
  }
  // правила по типам комнат: кухня, спальня и детская, санузел, проходимость
  roomRules(p, { polys, roomOf, add, front });
  // несущие стены
  for (const w of p.walls) if (w.loadBearing === "yes" && w.stage === "demolition") add("SAFE-01", `Стена ${w.id} несущая, но помечена к демонтажу.`, w.id);
  // электрика и сантехника — из существующего набора правил
  for (const x of checkProject(p)) { const id = /Расчёт ввода/.test(x.rule) ? "EL-04" : /ГОСТ Р 50571.7|зон/.test(x.rule + x.message) ? "EL-01" : /СП 256/.test(x.rule) ? "EL-02" : /Диаметр|Канализ|СП 30/.test(x.rule + x.message) ? "PLUM-01" : /Практика \(900/.test(x.rule) ? "EL-03" : "EL-04"; const r0 = rules.get(id)!; f.push({ ruleId: id, topic: r0.topic, severity: x.severity, title: r0.title, message: x.message, ...(x.ref ? { ref: x.ref } : {}), fix: r0.fix, source: x.rule.includes("СП") || x.rule.includes("ГОСТ") || x.rule.includes("ПУЭ") ? x.rule : r0.source }); }
  const roomName = (ref?: string): string | undefined => {
    if (!ref) return undefined; const rm = p.rooms.find((r) => r.id === ref); if (rm) return rm.name;
    const it = p.items.find((x) => x.id === ref); if (it) return roomOf(it.pos)?.name;
    const op = p.openings.find((x) => x.id === ref); if (op) return p.rooms.find((r) => r.walls.includes(op.wall))?.name;
    const d = p.devices.find((x) => x.id === ref); if (d && "wall" in d.host) return d.host.room ? p.rooms.find((r) => r.id === (d.host as { room?: string }).room)?.name : p.rooms.find((r) => r.walls.includes((d.host as { wall: string }).wall))?.name;
    const w = p.walls.find((x) => x.id === ref); if (w) return p.rooms.find((r) => r.walls.includes(w.id))?.name; return undefined;
  };
  for (const x of f) { const rn = roomName(x.ref); if (rn) x.room = rn; }
  const hit = new Set(f.map((x) => x.ruleId));
  const counts: Record<Sev, number> = { error: 0, warn: 0, info: 0 }; for (const x of f) counts[x.severity]++;
  f.sort((a, b) => ({ error: 0, warn: 1, info: 2 })[a.severity] - ({ error: 0, warn: 1, info: 2 })[b.severity]);
  return { findings: f, manual: KB.filter((r) => !r.auto), rules: KB, counts, passed: KB.filter((r) => r.auto && !hit.has(r.id)).map((r) => r.id) };
}

const esc = (s: string) => s.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]!);
/** Печатный отчёт аудита: итоги, замечания по темам, пройденные проверки, ручной чек-лист и источники. */
export function auditHtml(p: Project): string {
  const a = audit(p), col = { error: "#c62828", warn: "#e08a00", info: "#2e6da4" }, lab = { error: "Ошибка", warn: "Предупреждение", info: "Рекомендация" };
  const topics = [...new Set(KB.map((r) => r.topic))];
  const body = topics.map((t) => { const fs = a.findings.filter((x) => x.topic === t); return `<h2>${esc(t)}</h2>${fs.length ? fs.map((x) => `<div class="f" style="border-left:6px solid ${col[x.severity]}"><b style="color:${col[x.severity]}">${lab[x.severity]}</b> · ${esc(x.title)} <small>(${x.ruleId})</small><br>${esc(x.message)}<br><i>Как исправить:</i> ${esc(x.fix)}<br><small>Источник: ${esc(x.source)}</small></div>`).join("") : "<p style='color:#2e7d32'>Замечаний по автоматическим проверкам нет.</p>"}`; }).join("");
  const manual = topics.map((t) => { const m = a.manual.filter((r) => r.topic === t); return m.length ? `<h3>${esc(t)}</h3><ul>${m.map((r) => `<li>☐ <b>${esc(r.title)}</b> — ${esc(r.requirement)} <small>(${esc(r.source)})</small></li>`).join("")}</ul>` : ""; }).join("");
  return `<!doctype html><html lang="ru"><meta charset="utf-8"><title>Аудит планировки — ${esc(p.name)}</title><style>body{font-family:Arial;max-width:900px;margin:20px auto;padding:0 16px}.f{background:#fafafa;margin:8px 0;padding:8px 12px}h2{border-bottom:1px solid #ccc;margin-top:28px}small{color:#666}</style><body><h1>Аудит планировки: ${esc(p.name)}</h1><p><b>Ошибок: ${a.counts.error}</b> · предупреждений: ${a.counts.warn} · рекомендаций: ${a.counts.info} · пройдено автоматических проверок: ${a.passed.length} из ${a.rules.filter((r) => r.auto).length}.</p><p style="background:#fff7e0;padding:8px"><b>Важно.</b> Это справочная проверка по набору правил. Числа и ссылки на своды правил сверяйте с действующими редакциями; отчёт не заменяет проект, расчёт и согласование перепланировки.</p>${body}<h2>Ручной чек-лист (код проверить не может)</h2>${manual}</body></html>`;
}
