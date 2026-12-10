/**
 * Aternos AFK-бот (mineflayer).
 * BY TELEGRAM @NEWS_aternos ~ @mc_SunWave
 *
 * Все настройки берутся из переменных окружения. См. .env.example и README.md.
 */

const fs = require('fs');
const http = require('http');
const path = require('path');
const mineflayer = require('mineflayer');

// Загрузка .env на ПК. На хостинге переменные из панели важнее.
(function loadEnvFile() {
  try {
    const file = path.join(process.cwd(), '.env');
    if (!fs.existsSync(file)) return;

    const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
    for (const line of lines) {
      const trimmed = line.trim().replace(/^\uFEFF/, '');
      if (!trimmed || trimmed.startsWith('#')) continue;

      const eq = trimmed.indexOf('=');
      if (eq === -1) continue;

      const key = trimmed.slice(0, eq).trim();
      let value = trimmed.slice(eq + 1).trim();

      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
        value = value.slice(1, -1);
      }

      if (key && process.env[key] === undefined) process.env[key] = value;
    }
  } catch (err) {
    console.log('[!] Не удалось прочитать .env:', err.message);
  }
})();

function envStr(name, fallback) {
  const value = process.env[name];
  return value === undefined || value === '' ? fallback : value;
}

function envInt(name, fallback) {
  const value = parseInt(process.env[name], 10);
  return Number.isFinite(value) ? value : fallback;
}

function envBool(name, fallback) {
  const value = process.env[name];
  if (value === undefined || value === '') return fallback;
  return ['1', 'true', 'yes', 'on', 'да'].includes(String(value).trim().toLowerCase());
}

const CONFIG = {
  host: envStr('MC_HOST', 'YouServer.aternos.me'), // Вот суда ваш айпи пишите 
  port: envInt('MC_PORT', 25565), // ваш порт 
  username: envStr('MC_USERNAME', 'aternos24bot'), // юзернейм
  version: envStr('MC_VERSION', '1.16.5'), // версия майнкрафта
  password: envStr('MC_PASSWORD', 'pass67word'), // пароль от акк типо /register pass67word
  auth: 'offline',
  registered: envBool('MC_REGISTERED', false),

  moveEnabled: envBool('MC_MOVE_ENABLED', true),
  chatEnabled: envBool('MC_CHAT_ENABLED', true),
  afkInterval: envInt('MC_AFK_INTERVAL', 4000),
  chatInterval: envInt('MC_CHAT_INTERVAL', 45000),
  loginDelay: envInt('MC_LOGIN_DELAY', 3000),
  reconnectDelay: envInt('MC_RECONNECT_DELAY', 10000),
  autoLoginRetry: envBool('MC_AUTO_LOGIN_RETRY', true),
  httpEnabled: envBool('MC_HTTP_ENABLED', Boolean(process.env.PORT || process.env.MC_HTTP_PORT))
};

// Встроенный короткий список; phrases.json рядом с файлом — полная база фраз.
const FALLBACK_TEXTS = [
  'привет всем',
  'кто тут',
  'норм сервер',
  'что делаете',
  'я просто гуляю',
  'лагов нет?',
  'крутой спавн',
  'пошёл исследовать',
  'ахах',
  'ничего не вижу'
];

let FILE_TEXTS = [];
try {
  const parsed = JSON.parse(fs.readFileSync(path.join(__dirname, 'phrases.json'), 'utf8'));
  if (Array.isArray(parsed)) FILE_TEXTS = parsed.map((text) => String(text).trim()).filter(Boolean);
} catch (err) {
  console.log('[!] Не удалось прочитать phrases.json, беру встроенные фразы:', err.message);
}

// MC_CHAT_TEXTS="привет|как дела" перекрывает всё, фразы через |.
const CUSTOM_TEXTS = envStr('MC_CHAT_TEXTS', '')
  .split('|')
  .map((text) => text.trim())
  .filter(Boolean);

const RANDOM_TEXTS = CUSTOM_TEXTS.length
  ? CUSTOM_TEXTS
  : (FILE_TEXTS.length ? FILE_TEXTS : FALLBACK_TEXTS);

const state = {
  bot: null,
  // Номер подключения: события старых ботов игнорируются.
  generation: 0,
  connecting: false,
  playing: false,
  shuttingDown: false,

  reconnectTimer: null,
  afkTimer: null,
  chatTimer: null,

  activityStarted: false,
  authAttempts: 0,
  lastAuthMode: null,
  authenticated: false,
  authBlocked: false,
  httpServer: null
};

function formatReason(reason) {
  if (typeof reason === 'string') return reason;
  try {
    return JSON.stringify(reason);
  } catch (err) {
    return String(reason);
  }
}

function isCurrent(gen) {
  return gen === state.generation && state.bot !== null;
}

function connect() {
  if (state.shuttingDown) return;
  if (state.bot || state.connecting) {
    console.log('[=] Уже подключён/подключаюсь');
    return;
  }

  state.connecting = true;
  const gen = ++state.generation;

  console.log(`[~] Подключаюсь к ${CONFIG.host}:${CONFIG.port} (ник: ${CONFIG.username})...`);

  let bot;
  try {
    bot = mineflayer.createBot({
      host: CONFIG.host,
      port: CONFIG.port,
      username: CONFIG.username,
      version: CONFIG.version,
      auth: CONFIG.auth
    });
  } catch (err) {
    state.connecting = false;
    console.log('[!] Не удалось создать бота:', err.message);
    scheduleReconnect();
    return;
  }

  state.bot = bot;

  bot.once('spawn', () => {
    if (!isCurrent(gen)) return;

    state.connecting = false;
    state.playing = true;
    state.authAttempts = 0;
    state.authenticated = false;
    state.authBlocked = false;

    console.log('[+] Зашёл на сервер (играю)');

    setTimeout(() => {
      if (!isCurrent(gen) || !state.playing) return;
      sendAuth(gen);
    }, CONFIG.loginDelay);

    // Включаем движение и чат, даже если сервер не подтвердил вход.
    setTimeout(() => {
      if (!isCurrent(gen) || !state.playing) return;
      startActivity(gen);
    }, CONFIG.loginDelay + 5000);
  });

  bot.on('messagestr', (message) => {
    if (!isCurrent(gen) || !state.playing) return;
    handleAuthMessage(gen, message);
  });

  bot.on('chat', (username, message) => {
    if (!isCurrent(gen)) return;
    if (username === bot.username) return;
    console.log(`[chat] <${username}> ${message}`);
  });

  bot.on('death', () => {
    if (!isCurrent(gen)) return;
    console.log('[!] Бот умер, пробую возродиться...');
    setTimeout(() => {
      if (!isCurrent(gen)) return;
      try {
        if (typeof bot.respawn === 'function') bot.respawn();
      } catch (err) {
        // Сервер обычно возрождает сам.
      }
    }, 1500);
  });

  bot.on('error', (err) => {
    if (!isCurrent(gen)) return;
    console.log('[!] Ошибка:', err.message);
  });

  bot.on('kicked', (reason) => {
    if (!isCurrent(gen)) return;
    console.log('[!] Кикнут:', formatReason(reason));
  });

  // Единственное место, где планируется переподключение.
  bot.once('end', (reason) => {
    if (state.bot !== bot) return;
    console.log('[!] Отключился:', formatReason(reason) || 'без причины');
    teardownBot();
    scheduleReconnect();
  });
}

function teardownBot() {
  state.bot = null;
  state.connecting = false;
  state.playing = false;
  state.authenticated = false;
  state.authAttempts = 0;
  state.lastAuthMode = null;
  state.authBlocked = false;
  stopActivity();
}

function scheduleReconnect() {
  if (state.shuttingDown || state.reconnectTimer) return;

  const delay = CONFIG.reconnectDelay + Math.floor(Math.random() * 3000);
  console.log(`[~] Переподключение через ${(delay / 1000).toFixed(1)} сек...`);

  state.reconnectTimer = setTimeout(() => {
    state.reconnectTimer = null;
    connect();
  }, delay);
}

function sendAuth(gen, forcedMode) {
  const bot = state.bot;
  if (!bot || !isCurrent(gen) || !state.playing || state.authBlocked) return;

  const useLogin = forcedMode === 'login' || (forcedMode !== 'register' && CONFIG.registered);

  state.lastAuthMode = useLogin ? 'login' : 'register';
  state.authAttempts += 1;

  const command = useLogin
    ? `/login ${CONFIG.password}`
    : `/register ${CONFIG.password} ${CONFIG.password}`;

  try {
    bot.chat(command);
    console.log(`[+] Отправлен ${useLogin ? '/login' : '/register'}`);
  } catch (err) {
    console.log('[!] Не удалось отправить команду входа:', err.message);
    return;
  }

  // Если /register остался без ответа, пробуем /login, чтобы существующий
  // аккаунт не вызывал цикл «уже зарегистрирован -> кик -> перезаход».
  if (!useLogin && CONFIG.autoLoginRetry) {
    setTimeout(() => {
      if (!isCurrent(gen) || !state.playing) return;
      if (state.authenticated || state.authBlocked) return;
      if (state.lastAuthMode !== 'register' || state.authAttempts > 1) return;

      console.log('[~] Сервер не ответил на /register, пробую /login...');
      sendAuth(gen, 'login');
    }, 8000);
  }
}

function handleAuthMessage(gen, message) {
  const text = String(message || '').toLowerCase();
  if (!text) return;

  if (/(already\s*registered|уже\s*зарегистр|ник\w*\s*уже\s*занят|этот\s*ник\w*\s*занят)/.test(text)) {
    if (state.lastAuthMode === 'register' && CONFIG.autoLoginRetry && state.authAttempts < 4) {
      console.log('[~] Аккаунт уже зарегистрирован -> пробую /login');
      sendAuth(gen, 'login');
    }
    return;
  }

  if (/(incorrect\s*password|wrong\s*password|invalid\s*password|неверн\w*\s*парол|неправильн\w*\s*парол)/.test(text)) {
    if (!state.authBlocked) {
      state.authBlocked = true;
      console.log('[!] Сервер: неверный пароль. Проверь MC_PASSWORD.');
    }
    return;
  }

  if (/(success|logged\s*in|login\s*successful|успешн|вы\s*вошли|вход\s*выполнен|авторизован|добро\s*пожаловать)/.test(text)) {
    if (!state.authenticated) {
      state.authenticated = true;
      console.log('[+] Авторизация прошла');
      startActivity(gen);
    }
  }
}

function startActivity(gen) {
  if (!isCurrent(gen) || !state.playing) return;
  if (state.activityStarted) return;

  state.activityStarted = true;
  console.log('[+] Включаю анти-афк и чат');
  startAntiAfk(gen);
  startRandomChat(gen);
}

function stopActivity() {
  state.activityStarted = false;
  if (state.afkTimer) {
    clearInterval(state.afkTimer);
    state.afkTimer = null;
  }
  if (state.chatTimer) {
    clearInterval(state.chatTimer);
    state.chatTimer = null;
  }
}

function startAntiAfk(gen) {
  if (!CONFIG.moveEnabled) {
    console.log('[=] Движение отключено (MC_MOVE_ENABLED=false)');
    return;
  }
  if (state.afkTimer) return;

  // Движение намеренно «скучное»: античиты вроде Grim сравнивают пакеты
  // движения с собственной физикой, и рывки/прыжки/спринт дают ложные флаги.
  let moving = false;

  const tick = () => {
    const bot = state.bot;
    if (!bot || !isCurrent(gen) || !state.playing || !bot.entity) return;
    if (moving || !bot.entity.onGround) return;

    // Иногда просто стоим: непрерывное движение выглядит подозрительнее.
    if (Math.random() < 0.2) return;

    try {
      // Поворот небольшими шагами, без резкого броска камеры.
      const yaw = (bot.entity.yaw || 0) + (Math.random() - 0.5) * (Math.PI / 3);
      const pitch = (Math.random() - 0.5) * 0.2;
      bot.look(yaw, pitch, true);

      // Без «назад»: мгновенная смена направления ловится античитом.
      const directions = ['forward', 'forward', 'forward', 'left', 'right'];
      const dir = directions[Math.floor(Math.random() * directions.length)];
      const walkTime = 500 + Math.random() * 700;

      moving = true;
      bot.setControlState(dir, true);

      setTimeout(() => {
        moving = false;
        const active = state.bot;
        if (!active || active !== bot) return;
        try {
          active.setControlState(dir, false);
        } catch (err) {
          // Бот уже отключился.
        }
      }, walkTime);

      if (Math.random() > 0.9) bot.swingArm('right');
    } catch (err) {
      moving = false;
      console.log('[afk] Ошибка:', err.message);
    }
  };

  state.afkTimer = setInterval(tick, CONFIG.afkInterval);
  tick();
}

function startRandomChat(gen) {
  if (!CONFIG.chatEnabled) {
    console.log('[=] Чат отключён (MC_CHAT_ENABLED=false)');
    return;
  }
  if (state.chatTimer) return;

  const send = () => {
    const bot = state.bot;
    if (!bot || !isCurrent(gen) || !state.playing) return;

    const text = RANDOM_TEXTS[Math.floor(Math.random() * RANDOM_TEXTS.length)];
    if (!text) return;

    try {
      bot.chat(text);
      console.log('[chat] ->', text);
    } catch (err) {
      console.log('[chat] Не удалось отправить сообщение:', err.message);
    }
  };

  state.chatTimer = setInterval(send, CONFIG.chatInterval);
  setTimeout(send, 5000);
}

// Хостинги часто выдают PORT и ждут открытый порт.
// На обычном ПК без PORT сервер не запускается.
function startHealthServer() {
  if (!CONFIG.httpEnabled || state.httpServer) return;

  const port = envInt('PORT', envInt('MC_HTTP_PORT', 0));
  if (!port) return;

  state.httpServer = http.createServer((req, res) => {
    const body = JSON.stringify({
      ok: true,
      bot: state.playing ? 'online' : (state.connecting ? 'connecting' : 'offline'),
      server: `${CONFIG.host}:${CONFIG.port}`,
      username: CONFIG.username,
      uptime: Math.floor(process.uptime()),
      auth: state.authenticated ? 'yes' : 'no'
    });

    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(body);
  });

  state.httpServer.on('error', (err) => {
    console.log('[!] HTTP-сервер:', err.message);
  });

  state.httpServer.listen(port, () => {
    console.log(`[+] HTTP-сервер статуса: http://localhost:${port}/`);
  });
}

function printStartupHints() {
  console.log('[+] Подсказки:');
  console.log('    - Настройки: .env или переменные хостинга.');
  console.log('    - Проверь MC_HOST, MC_PORT, MC_USERNAME, MC_PASSWORD.');
  console.log('    - MC_VERSION должна совпадать; проверь текущие MC_PORT/MC_HOST в Aternos, если не подключается.');
  console.log('    - MC_REGISTERED=true, если аккаунт уже создан.');
  console.log('    - Фразы: phrases.json. MC_CHAT_TEXTS="а|б" заменит их.');
  console.log('    - Запускай только одну копию с этим ником.');
}

function shutdown(signal) {
  if (state.shuttingDown) return;
  state.shuttingDown = true;
  console.log(`[~] Получен ${signal}, отключаюсь...`);

  if (state.reconnectTimer) {
    clearTimeout(state.reconnectTimer);
    state.reconnectTimer = null;
  }
  stopActivity();

  if (state.httpServer) {
    try {
      state.httpServer.close();
    } catch (err) {
      // Игнорируем.
    }
    state.httpServer = null;
  }

  const bot = state.bot;
  state.bot = null;
  if (bot) {
    try {
      bot.quit('shutdown');
    } catch (err) {
      // Игнорируем.
    }
  }

  setTimeout(() => process.exit(0), 500);
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

process.on('unhandledRejection', (reason) => {
  console.log('[!] Необработанная ошибка (promise):', formatReason(reason));
});

process.on('uncaughtException', (err) => {
  console.log('[!] Необработанная ошибка:', err.message);
});

// Защита от второго экземпляра, если файл загрузят дважды в одном процессе.
if (globalThis.__aternosBotStarted) {
  console.log('[=] Бот уже запущен в этом процессе');
} else {
  globalThis.__aternosBotStarted = true;
  printStartupHints();
  startHealthServer();
  connect();
}
