# BeatScope

Анализатор битов с русским интерфейсом. Сайт работает без сборки. Файлы до 80 МиБ и 10 минут декодируются локально через Web Audio. Экспорт MP3 320 кбит/с или WAV PCM 16 бит, 44,1 кГц. WAV не восстанавливает детали, потерянные при сжатии.

## Запуск
Для локального запуска нужны Python 3.12 и Node.js 22 в PATH. Можно также использовать Docker.

    python -m pip install -r requirements.txt
    python server.py

Открыть http://127.0.0.1:8080/ . Для Docker выполнить следующие команды.

    docker build -t beatscope .
    docker run --rm -p 127.0.0.1:8080:8080 beatscope

## Публикация
GitHub Pages раздаёт папку docs ветки main. Полную версию можно [развернуть на Render](https://render.com/deploy?repo=https://github.com/Dimedrill/beatscope) по render.yaml, план free. Страница https://dimedrill.github.io/beatscope/ обращается к https://beatscope-dimedrill.onrender.com только для импорта по ссылке. При смене домена обновите api в docs/app.js. На Render фронтенд и API работают вместе.

Импорт для собственных видео и разрешённых загрузок принимает ID одного YouTube-ролика, до 600 секунд, M4A до 32 МиБ. Сервер не использует cookies, хранит файл во временном каталоге на время запроса. YouTube может запрещать доступ из дата-центров. При ошибке используйте локальный оригинал. Для публичной нагрузки нужны внешний лимит запросов и мониторинг квот хостинга.

## Проверка
    node tests/audio.cjs

Тесты с тишиной и синтетическими трезвучиями проверяют лад, тонику и ритм с допуском октавной ошибки темпа. В анализе до пяти фрагментов по 28 секунд. RhythmExtractor2013 и Percival оценивают темп, сетка долей уточняется линейной регрессией. KeyExtractor с коррекцией расстройки использует профили bgate, edma, krumhansl. Веса и альтернативы эвристические. На сменах тональности, синкопах и ударных без гармонии возможны ошибки.

## Компоненты
Исходники BeatScope распространяются по AGPL-3.0 (docs/LICENSE). В docs/vendor входят готовые файлы npm [essentia.js 0.1.3](https://github.com/MTG/essentia.js) (AGPL-3.0), [@breezystack/lamejs 1.2.7](https://www.npmjs.com/package/@breezystack/lamejs) на основе [LAME](https://lame.sourceforge.net/) (LGPL) и Manrope (OFL, Manrope-LICENSE.txt).
