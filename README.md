# Aternos AFK Bot

Minecraft AFK bot for Aternos on mineflayer. Two self-contained builds:

- [`bot_ru/`](bot_ru/) — русская версия
- [`bot_eng/`](bot_eng/) — English version

Each folder has everything needed: `npm install`, copy `.env.example` to `.env`, then `npm start`.

License: MIT.



RU
Бот может выдавать такие ошибки
Желательно добавить

• grim.disabled — отключает проверки для игрока, но продолжает отслеживать его данные, поэтому право можно безопасно выдавать и забирать прямо во время игры без перезахода.

• grim.exempt — полностью исключает игрока из системы античита, но после снятия этого права игроку придется перезайти на сервер, чтобы проверки снова заработали.

ENG
The bot may trigger the following errors.
It is recommended to add:

• `grim.disabled` — disables checks for a player while continuing to track their data; this permission can be safely granted or revoked during gameplay without requiring the player to reconnect.

• `grim.exempt` — completely excludes a player from the anti-cheat system; if this permission is removed, the player must reconnect to the server for the checks to resume.

<img width="672" height="358" alt="2026-12-10_07 07 57" src="https://github.com/user-attachments/assets/338111bd-bc9d-419d-80d3-ffdb496b5cba" />
