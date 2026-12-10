[RU](../bot_ru/EXPLANATION.md) | **English**

# How bot.js works

A short overview of the main parts.

## Settings

`loadEnvFile()` reads `.env` next to the bot and writes each key to `process.env`, but only if the variable is not set yet. That is why panel variables on Railway/Render override `.env`.

`envStr`, `envInt` and `envBool` read environment variables and fall back to the defaults in `CONFIG`. `MC_CHAT_TEXTS`, when set, replaces `phrases.json`; it is split by `|`.

## Connection

`connect()` does nothing if a bot already exists or a connection is in progress, so two logins never run at once.

Every connection gets a new `generation` number. Handlers check `isCurrent(gen)` and ignore events from an old, already dead bot.

`end` is the only event that schedules a reconnect. `error` and `kicked` only write to the log, otherwise the bot would reconnect several times for one disconnect.

`scheduleReconnect()` adds 0–3 random seconds to `MC_RECONNECT_DELAY` and never creates a second timer.

## Login

After `spawn` the bot waits `MC_LOGIN_DELAY` and sends:

- `/login <password>` if `MC_REGISTERED=true`;
- `/register <password> <password>` otherwise.

If `/register` gets no answer within 8 seconds, the bot tries `/login`. The same happens when the server says "already registered". This prevents the endless "register → kick → reconnect" loop. A wrong-password message stops further attempts.

Movement and chat start after a successful login message or 5 seconds after the login attempt, whichever comes first.

## Activity

`startActivity()` runs once per connection:

- anti-AFK: gentle turns and short calm walking for 0.5–1.2 seconds, with no jumps, sprint or sharp reversals, occasional arm swing every `MC_AFK_INTERVAL`;
- chat: a random phrase from `phrases.json`, or `MC_CHAT_TEXTS` if set, every `MC_CHAT_INTERVAL`.

Timers stop on disconnect so they do not touch a dead bot.

## HTTP server

Starts only when `PORT` or `MC_HTTP_PORT` is set. It answers any request with JSON: bot status, server, nickname, uptime and auth state. Hosting providers use it as a health check.

## Shutdown

On `SIGINT` or `SIGTERM` the bot cancels the reconnect, stops timers, closes the HTTP server, leaves the game and exits.

The `globalThis.__aternosBotStarted` flag prevents a second instance if the file is loaded twice in one process.
