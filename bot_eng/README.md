[RU](../bot_ru/README.md) | **English**

# Aternos AFK Bot (mineflayer)

Joins a Minecraft server, runs `/login` or `/register`, moves around to avoid AFK kicks and writes in chat.

## Run on PC

Requires Node.js 18+.

```bash
npm install
cp .env.example .env     # Windows: copy .env.example .env
npm start
```

Fill in `.env` before starting. `Ctrl+C` stops the bot.

## Settings

| Variable | Default | Description |
|---|---|---|
| `MC_HOST` | `YouServer.aternos.me` | Server address |
| `MC_PORT` | `25565` | Server port (copy current value from Aternos) |
| `MC_USERNAME` | `aternos24bot` | Bot nickname |
| `MC_VERSION` | `1.16.5` | Must match the server version |
| `MC_PASSWORD` | `pass67word` | Password for `/login` and `/register` |
| `MC_REGISTERED` | `false` | `true` if the account already exists |
| `MC_AUTH` | `offline` | Only `offline` |

Chat phrases are in `phrases.json`. Set `MC_CHAT_TEXTS="hello|hi"` to replace them.

The rest are in `.env.example`. How the code works is described in [EXPLANATION.md](EXPLANATION.md).

## Hosting

- **Railway / Render:** set the variables in the panel, start command `npm start`.
- **VPS:** `npm install && npm start`, or keep it alive with `pm2`.
- **Vercel does not work:** it stops long-running processes, so the bot reconnects constantly.

## Reconnect loop

- Set `MC_REGISTERED=true` if the account already exists.
- `MC_VERSION` must match the server.
- Run only one bot with this nickname.
- Check the current port in Aternos after a restart — update `MC_PORT` if it changed.
- If the server is still starting, the bot will keep trying.
