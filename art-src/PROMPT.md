# Промт для раскадровок (Reve)

Шаблон под наш конвейер: то, что получается по нему, импортируется
`tools/import-sheet.js` без ручной подгонки. Каждая строка промта закрывает
грабли, на которые мы уже наступали — что именно, написано ниже.

Меняются только три места: `{N}`, `{ANIMATION}` и список поз.

---

## Сам промт

```
Pixel art sprite sheet of one capybara, {N} frames in a single horizontal row,
left to right, no gaps and no borders between frames.

Layout: {N} equal square cells side by side. The capybara is centred in every
cell and stands on the same ground line in every cell — her feet touch that
line at the same height in all frames (except frames that are airborne on
purpose).

Scale: identical in every frame. The head, body and legs are exactly the same
size in all frames — the animal must not grow, shrink or drift closer to the
viewer between frames. Standing, she is about 55% of the cell height. In poses
where she lies down, crouches or stretches out, keep exactly the same scale:
do not enlarge her to fill the cell, let the empty background stay empty.
Her head is always the same size, whatever the pose.

View: strict side view, facing right, in every single frame. Never mirror the
character, never turn her to the left, no three-quarter and no front view.

Animation ({ANIMATION}): {POSES}

Style: true pixel art, about 64x64 pixels per frame upscaled with hard square
pixels, nearest-neighbour edges. No anti-aliasing, no blur, no gradients, no
dithering, no soft shading, no drop shadow, no ground shadow, no glow, no
outline glow. One-pixel dark outline #0e0402 around the whole silhouette.

Palette: only these colours for the animal — fur light #cf8855, fur mid
#925b38, fur shade #774527, fur dark #3f2212, outline #0e0402, eye white
#fef4fb. Keep the muzzle a darker brown patch, the eye a single light pixel
with a dark pupil.

Background: completely flat, uniform pure magenta #FF00FF across the whole
image, including between the frames. Nothing else in the background: no
ground, no grass, no horizon line, no shadows, no frame numbers, no labels,
no text, no watermark, no grid.

Props: {PROPS}

The animation loops seamlessly: the last frame flows back into the first.
```

Для нецикличных анимаций (`land`, `wake`, `jump`) последнюю строку убрать.

---

## Готовый промт: groom (5 кадров, цикл)

Это единственная анимация, которой не хватает. Копировать целиком:

```
Pixel art sprite sheet of one capybara, 5 frames in a single horizontal row,
left to right, no gaps and no borders between frames.

Layout: 5 equal square cells side by side. The capybara is centred in every
cell and sits on the same ground line in every cell — her bottom and back paw
touch that line at the same height in all five frames.

Scale: identical in every frame. The head, body and legs are exactly the same
size in all frames — the animal must not grow, shrink or drift closer to the
viewer between frames. Sitting, she is about 55% of the cell height. Do not
enlarge her to fill the cell, let the empty background stay empty. Her head is
always the same size, whatever the pose.

View: strict side view, facing right, in every single frame. Never mirror the
character, never turn her to the left, no three-quarter and no front view.

Animation (a capybara washing herself, sitting in one place):
frame 1: sitting upright, head level, front paws on the ground;
frame 2: head bent down towards the raised front paw;
frame 3: tongue out, licking the front paw, eyes closed;
frame 4: head turned to the shoulder, licking the fur of the side, eyes closed;
frame 5: head coming back up to level, tongue in, eyes opening.
Her body and back legs stay in exactly the same place through all five frames:
only the head, the neck and one front paw move.

Style: true pixel art, about 64x64 pixels per frame upscaled with hard square
pixels, nearest-neighbour edges. No anti-aliasing, no blur, no gradients, no
dithering, no soft shading, no drop shadow, no ground shadow, no glow, no
outline glow. One-pixel dark outline #0e0402 around the whole silhouette.

Palette: only these colours for the animal — fur light #cf8855, fur mid
#925b38, fur shade #774527, fur dark #3f2212, outline #0e0402, eye white
#fef4fb. Keep the muzzle a darker brown patch, the eye a single light pixel
with a dark pupil. The tongue is a small pink #fb7a8d shape.

Background: completely flat, uniform pure magenta #FF00FF across the whole
image, including between the frames. Nothing else in the background: no
ground, no grass, no horizon line, no shadows, no frame numbers, no labels,
no text, no watermark, no grid.

Props: none. Only the capybara, nothing else in the frame.

The animation loops seamlessly: the last frame flows back into the first.
```

Если Reve принимает образец — дайте ему `sprites/sit.png`: там последний кадр
как раз сидящая поза, с которой начинается умывание.

### Что делать с готовым листом

```
node tools/import-sheet.js "art-src/<файл>.png" sprites/groom.png --frames 5 --even
```

Посмотрите на результат: сидящая капибара должна выйти около 28 пикселей в
высоту и совпасть с `sprites/sit.png`. Если вышла крупнее — умножьте `--grid`
на во столько же раз (например, вышла в 1.3 раза больше — берите
`--grid <определённая сетка × 1.3>`, число определённой сетки импортёр печатает
сам). Дальше строка в манифест:

```json
"groom": { "frames": 5, "fps": 8 }
```

и напоследок общая палитра с проверкой:

```
node tools/palette.js --apply
npm test
```

После этого заглушек не остаётся ни одной.

---

## Готовый промт: лист-референс

Его стоит сделать первым и потом подавать образцом ко всем остальным
раскадровкам — тогда зверь не будет менять облик от листа к листу. Четыре
канонические позы, из которых собраны все наши анимации:

```
Pixel art character reference sheet of one capybara, 4 poses in a single
horizontal row, left to right, no gaps and no borders between them.

Layout: 4 equal square cells side by side. One capybara per cell, centred,
standing on the same ground line in every cell.

Scale: exactly the same in all four cells. The head is the same size in every
pose — this sheet is the size reference for every other sheet, so the scale
must be unmistakable. Standing, she is about 55% of the cell height. Do not
enlarge any pose to fill its cell, let the empty background stay empty.

Poses:
cell 1: standing, strict side view facing right, neutral pose, all four legs
        visible, head level — this is the canonical pose;
cell 2: sitting on her back end, strict side view facing right, front legs
        straight, head level;
cell 3: standing, strict front view, symmetric, both eyes visible, facing the
        viewer;
cell 4: lying down on her belly, strict side view facing right, legs tucked,
        head up and awake.

Character: a rounded, barrel-bodied capybara. Blunt rectangular muzzle, small
rounded ears, tiny eye — a single light pixel with a dark pupil, short thick
legs, no visible tail. Calm, friendly, slightly sleepy expression.

Style: true pixel art, about 64x64 pixels per cell upscaled with hard square
pixels, nearest-neighbour edges. No anti-aliasing, no blur, no gradients, no
dithering, no soft shading, no drop shadow, no ground shadow, no glow. One
pixel dark outline #0e0402 around the whole silhouette. Flat shading: at most
three fur tones, no rendering.

Palette: only these colours for the animal — fur light #cf8855, fur mid
#925b38, fur shade #774527, fur dark #3f2212, outline #0e0402, eye white
#fef4fb. The muzzle is a darker brown patch.

Background: completely flat, uniform pure magenta #FF00FF across the whole
image, including between the cells. Nothing else: no ground, no grass, no
horizon line, no shadows, no colour swatches, no labels, no text, no
watermark, no grid, no arrows, no measurements.
```

### Что с ним делать

Сохранить в `art-src/` и дальше давать образцом к каждому новому промту,
добавляя к нему строку:

```
Match the reference image exactly: same capybara, same proportions, same head
size, same palette, same outline thickness, same pixel size.
```

Проверить, что размер совпал с уже нарисованным, можно тем же импортёром — он
ничего не портит, просто кладёт результат рядом:

```
node tools/import-sheet.js "art-src/<референс>.png" "%TEMP%/ref.png" --frames 4
```

В выводе он печатает размер кадра в родных пикселях. Смотреть надо на высоту:
она берётся по самой высокой позе и должна выйти около 26–30 пикселей — у
`sprites/idle_calm.png` кадр 44×26. Ширина будет больше, её задаёт лежачая
поза, это нормально. Если высота заметно другая, отношение и есть тот
множитель, который потом уйдёт в `--grid` для всех листов этой серии.

---

## Почему каждая строка именно такая

| Строка промта | Что чинит |
|---|---|
| «{N} equal square cells, no gaps» | импортёр режет лист на равные ячейки; неровная раскладка ломает нарезку |
| «same ground line, feet at the same height» | у листа «игра с мячом» лапы в последних кадрах висели на 6 пикселей над землёй, и капибара на ходу подпрыгивала |
| «identical scale in every frame» | внутри листа зверь «рос» до 12 % от кадра к кадру |
| «55% of the cell height» + «do not enlarge her to fill the cell» | это главная беда: нейросеть растягивает зверя на всю ячейку, поэтому лежачая капибара выходила крупнее стоячей, а между листами масштаб расходился почти втрое |
| «her head is always the same size» | голова — самая заметная мера: если она совпадает, размер читается как одинаковый, даже когда поза меняет габариты |
| «facing right, never mirror» | в листе «висит за шкирку» второй кадр был зеркальным: движок отражает влево сам, зеркальные кадры ему только мешают |
| «no anti-aliasing, no gradients» | мягкие края мешают определить сетку пикселей, и рисунок при сведении к родному разрешению мылится |
| «one-pixel dark outline» | при уменьшении рвётся именно обводка; чем она чётче в исходнике, тем меньше приходится чинить |
| «pure magenta #FF00FF background» | розовый фон прошлых листов почти совпал с мякотью арбуза, и её вырезало вместе с фоном — получилась дыра. Маджента не встречается ни в шерсти, ни в еде |
| «no drop shadow, no ground shadow» | тень под мячом уезжала в спрайт отдельным пятном |
| «props must not touch» | мяч касался носа, и при вырезании предметов он уезжал вместе с капибарой в анимацию ходьбы |
| «no text, no frame numbers» | подписи попадают в кадр как посторонние фигуры |

---

## Чем заполнять

**`{PROPS}`** — если предметов нет:

```
Props: none. Only the capybara, nothing else in the frame.
```

Если предмет нужен (еда, мяч, мандарин):

```
Props: a {ПРЕДМЕТ} of the same pixel size in every frame. It never touches
and never overlaps the capybara — always a clear gap of at least three
pixels of background between them. It has the same one-pixel dark outline
and casts no shadow.
```

**`{POSES}`** — по кадру на строку, коротко и конкретно. Примеры:

- **groom** — единственное, чего не хватает; полный готовый промт выше.
- **scared** (4 кадра, цикл) — сейчас один кадр приседания:
  ```
  frame 1: standing, ears up, body braced low;
  frame 2: crouched lower, eyes wide, leaning back;
  frame 3: crouched lowest, trembling, head pulled in;
  frame 4: starting to rise back up.
  ```
- **walk** (6 кадров, цикл) — если захочется свою ходьбу вместо вырезанной из
  листа с мячом:
  ```
  a four-legged walk cycle: frame 1 contact pose left front leg forward,
  frame 2 passing pose, frame 3 contact pose right front leg forward,
  frame 4 passing pose, frames 5 and 6 continue the same cycle. The body
  stays at the same height, only the legs move.
  ```

---

## Если Reve принимает картинку-образец

Дайте ему готовый спрайт как референс — так проще всего удержать один и тот
же вид зверя от листа к листу. Годятся `sprites/idle_calm.png` (стоит боком) и
`art-src/Capybara Character Reference Sheet.png`. К промту добавьте:

```
Match the reference image exactly: same capybara, same proportions, same head
size, same palette, same outline thickness, same pixel size.
```

## Что проверить в готовой картинке

До импорта, глазами, тридцать секунд:

1. Фон везде одинаковый, ровная маджента, и **между** кадрами тоже.
2. Все капибары одного размера, голова везде одинаковая.
3. Все смотрят вправо.
4. Лапы на одной линии.
5. Предметы не касаются зверя.
6. Нет подписей, рамок, теней.

Пункты 2 и 4 импортёр умеет чинить (`--even`, `--feet`), 5 — тоже (`--main`),
но лучше, когда чинить нечего.

## Как импортировать

```
node tools/import-sheet.js "art-src/<файл>.png" sprites/<имя>.png --frames N
```

Дальше — по обстоятельствам: `--grid` подбирается так, чтобы зверь совпал по
размеру с остальными (таблица подобранных значений — в README), `--even`
выравнивает размер между кадрами, `--feet` ставит лапы на землю, `--main`
выкидывает предметы, `--align` задаёт, по чему ровнять кадры.

После импорта — общая палитра и проверка:

```
node tools/palette.js --apply
npm test
```
