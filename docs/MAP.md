# Карта проекта

## Дерево

```
src/
  main.js              главный процесс: окна, трей, сенсоры, перезагрузка спрайтов, установка
  preload.cjs          единственный мост между окнами и главным процессом
  loop.js              цикл с фиксированным шагом и интерполяцией

  sense/               СЕНСОРЫ — только чтение, через koffi
    win32.js           объявления Win32: user32, kernel32, dwmapi, ole32 + вызов COM через vtable
    sensors.js         опрос: курсор со скоростью, кнопки, простой, окна, мониторы, ярлыки, место набора
    icons.js           координаты ярлыков: COM (IFolderView), при отказе — LVM через память explorer
    typing.js          каретка активного окна через GetGUIThreadInfo
    uia-caret.js       отдельный процесс: поле ввода через UI Automation (Chromium, Qt)

  world/
    world.js           полки, границы экранов, вопросы «где опора», «куда прыгнуть»

  behavior/            ПОВЕДЕНИЕ — чистый JS, работает без Electron
    pet.js             тело, физика, прерывания, выбор действия
    actions.js         таблица действий и сценарии-генераторы
    needs.js           четыре потребности
    rhythm.js          суточный ритм
    personality.js     розыгрыш характера при первом запуске
    states.js          список из 15 состояний
    rng.js             сеянный ГСЧ (mulberry32)

  render/
    manifest.js        чтение и проверка манифеста спрайтов
    animator.js        состояние → кадр: варианты, переходы next
    sprites.js         загрузка листов, непрозрачные рамки кадров
    renderer.js        canvas: рисование кадра, заглушки, отладочные полки

  overlay/             окно-оверлей: index.html + overlay.js (композиционный корень)
  preview/             окно предпросмотра анимаций: index.html + preview.js

test/                  28 тестов, node:test
tools/                 import-sheet.js, new-anim.js, palette.js, make-icon.js
sprites/               манифест и листы (то, что видно на экране)
art-src/               исходные раскадровки, палитра, PROMPT.md
build/icon.ico         иконка приложения, собирается из спрайта
dist/                  собранный установщик
docs/                  эти документы
```

## Хочу изменить — куда смотреть

| Что | Файл | Ориентир |
|---|---|---|
| характер поведения, новое действие | `src/behavior/actions.js` | таблица `ACTIONS` внизу файла |
| как часто она что делает | там же | поля `score`, `cooldown`, `can` |
| скорости, гравитация, дальность прыжка | `src/behavior/pet.js` | константы в начале файла |
| приоритеты прерываний | `src/behavior/pet.js` | `PRIORITY` |
| потребности и их скорость | `src/behavior/needs.js` | `updateNeeds` |
| суточный ритм | `src/behavior/rhythm.js` | таблица `CURVE` |
| что считается полкой | `src/world/world.js` | `update()` |
| ширина строки набора как полки | `src/world/world.js` | `CARET_SPAN` |
| какие окна попадают в полки | `src/sense/sensors.js` | `readWindows` |
| частота опроса сенсоров | `src/sense/sensors.js` | `schedule()` |
| поиск ярлыков | `src/sense/icons.js` | `ComIcons` / `LvmIcons` |
| поиск места набора | `src/sense/typing.js`, `src/sense/uia-caret.js` | |
| размер капибары на экране | `sprites/manifest.json` | `scale` (сейчас 2) |
| состав анимаций, fps, варианты | `sprites/manifest.json` | |
| проверки манифеста | `src/render/manifest.js` | `loadSprites` |
| выбор варианта анимации | `src/render/animator.js` | `pick()` |
| заглушка для ненарисованного | `src/render/renderer.js` | `drawPlaceholder` |
| область захвата мыши | `src/render/renderer.js` + `src/main.js` | `GRAB_PAD`, `slack` в `updateMousePass` |
| частота перерисовки | `src/overlay/overlay.js` | `schedule()` |
| меню в трее и жест «B + клик» | `src/main.js` | `trayMenu`, `holdingB`, `buildTray` |
| автозапуск | `src/main.js` | `setupAutostart` |
| куда ставится и что кладётся | `package.json` | секция `build` |
| импорт раскадровок | `tools/import-sheet.js` | ключи в шапке файла |

## Ключевые числа

| Что | Значение | Где |
|---|---|---|
| шаг симуляции | 60 Гц | `src/loop.js` |
| перерисовка | 40 / 20 / 8 кадров в секунду | `overlay.js`, `schedule` |
| гравитация | 2600 px/с² | `pet.js` |
| ходьба / бег / лазание | 70 / 290 / 110 px/с | `actions.js`, `SPEED` |
| прыжок | до 260 px вверх, 560 px вбок | `pet.js`, `JUMP_RISE` / `JUMP_RUN` |
| лазание вверх | до 750 px | `pet.js`, `MAX_CLIMB` |
| бросок мышью | до 1600 px/с | `pet.js`, `MAX_THROW` |
| запас области захвата | 12 px + 10 px гистерезиса | `renderer.js`, `main.js` |
| опрос курсора | 16 мс в движении, 60 в покое, 100 во сне | `sensors.js` |
| опрос окон | 200 мс, во сне 1000 | `sensors.js` |
| опрос ярлыков | 3 с, во сне 10 | `sensors.js` |
| опрос места набора | 150 мс, во сне 2 с | `sensors.js` |
| расход | около 4 % одного ядра | замер в README |

## Данные пользователя

`%APPDATA%\kapi\`:

- `personality.json` — характер, разыгрывается один раз;
- `autostart.json` — отметка, что автозапуск уже включали (чтобы не включать
  повторно, если его сняли);
- `sprites/` — рабочая копия спрайтов у установленной версии.
