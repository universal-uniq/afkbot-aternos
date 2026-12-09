**Русский** | [EN](../bot_eng/README.md)

# Aternos AFK-бот (mineflayer)

Заходит на Minecraft-сервер, проходит `/login` или `/register`, двигается, чтобы не было кика за AFK, и иногда пишет в чат.

## Запуск на ПК

Нужен Node.js 18+.

```bash
npm install
copy .env.example .env     # Linux/macOS: cp .env.example .env
npm start
```

Перед запуском заполни `.env`. Остановить — `Ctrl+C`.

## Настройки

| Переменная | По умолчанию | Что это |
|---|---|---|
| `MC_HOST` | `YouServer.aternos.me` | Адрес сервера |
| `MC_PORT` | `25565` | Порт сервера (в Aternos меняется иногда) |
| `MC_USERNAME` | `aternos24bot` | Ник бота |
| `MC_VERSION` | `1.16.5` | Должна совпадать с версией сервера |
| `MC_PASSWORD` | `pass67word` | Пароль для `/login` и `/register` |
| `MC_REGISTERED` | `false` | `true`, если аккаунт уже создан |
| `MC_AUTH` | `offline` | `offline`, `microsoft` или `mojang` |

Фразы для чата — в `phrases.json`. `MC_CHAT_TEXTS="привет|как дела"` заменит их.

Остальные — в `.env.example`. Как устроен код — в [EXPLANATION.md](EXPLANATION.md).

## Хостинг

- **Railway / Render:** задай переменные в панели, команда запуска `npm start`.
- **VPS:** `npm install && npm start` или держи процесс через `pm2`.
- **Vercel не подходит:** он останавливает долгие процессы, поэтому бот постоянно перезаходит.

## Если бот переподключается по кругу

- Поставь `MC_REGISTERED=true`, если аккаунт уже создан.
- `MC_VERSION` должна совпадать с сервером.
- Запускай только одну копию с этим ником.
- После перезапуска Aternos меняет порт — обнови `MC_PORT`.
- Если сервер ещё грузится, бот будет пробовать до победного.
