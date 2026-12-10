/**
 * Aternos AFK bot (mineflayer).
 * BY TELEGRAM @NEWS_aternos ~ @mc_SunWave
 *
 * All settings come from environment variables. See .env.example and README.md.
 */

const fs = require('fs');
const http = require('http');
const path = require('path');
const mineflayer = require('mineflayer');

// Load .env on PC. On hosting, panel variables take priority.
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
    console.log('[!] Failed to read .env:', err.message);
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
  return ['1', 'true', 'yes', 'on'].includes(String(value).trim().toLowerCase());
}

const CONFIG = {
  host: envStr('MC_HOST', 'YouServer.aternos.me'), // you ip server
  port: envInt('MC_PORT', 25565), // server port 
  username: envStr('MC_USERNAME', 'aternos24bot'), //minecraft username
  version: envStr('MC_VERSION', '1.16.5'), //version minecraft 
  password: envStr('MC_PASSWORD', 'pass67word'), //password /register pass67word 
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

// Built-in short list; phrases.json next to this file holds the full base.
const FALLBACK_TEXTS = [
  'hello everyone',
  'anyone here',
  'nice server',
  'what are you doing',
  'just walking around',
  'any lag?',
  'cool spawn',
  'going exploring',
  'haha',
  'i cannot see anything'
];

let FILE_TEXTS = [];
try {
  const parsed = JSON.parse(fs.readFileSync(path.join(__dirname, 'phrases.json'), 'utf8'));
  if (Array.isArray(parsed)) FILE_TEXTS = parsed.map((text) => String(text).trim()).filter(Boolean);
} catch (err) {
  console.log('[!] Failed to read phrases.json, using built-in phrases:', err.message);
}

// MC_CHAT_TEXTS="hello|hi" overrides both, phrases separated by |.
const CUSTOM_TEXTS = envStr('MC_CHAT_TEXTS', '')
  .split('|')
  .map((text) => text.trim())
  .filter(Boolean);

const RANDOM_TEXTS = CUSTOM_TEXTS.length
  ? CUSTOM_TEXTS
  : (FILE_TEXTS.length ? FILE_TEXTS : FALLBACK_TEXTS);

const state = {
  bot: null,
  // Incremented on every connection, so events from old bots are ignored.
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
    console.log('[=] Already connected/connecting');
    return;
  }

  state.connecting = true;
  const gen = ++state.generation;

  console.log(`[~] Connecting to ${CONFIG.host}:${CONFIG.port} (nick: ${CONFIG.username})...`);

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
    console.log('[!] Failed to create the bot:', err.message);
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

    console.log('[+] Spawned on the server (playing)');

    setTimeout(() => {
      if (!isCurrent(gen) || !state.playing) return;
      sendAuth(gen);
    }, CONFIG.loginDelay);

    // Enable movement/chat even if the server never confirms the login.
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
    console.log('[!] Bot died, trying to respawn...');
    setTimeout(() => {
      if (!isCurrent(gen)) return;
      try {
        if (typeof bot.respawn === 'function') bot.respawn();
      } catch (err) {
        // The server usually respawns the player itself.
      }
    }, 1500);
  });

  bot.on('error', (err) => {
    if (!isCurrent(gen)) return;
    console.log('[!] Error:', err.message);
  });

  bot.on('kicked', (reason) => {
    if (!isCurrent(gen)) return;
    console.log('[!] Kicked:', formatReason(reason));
  });

  // The only place that schedules a reconnect.
  bot.once('end', (reason) => {
    if (state.bot !== bot) return;
    console.log('[!] Disconnected:', formatReason(reason) || 'no reason');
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
  console.log(`[~] Reconnecting in ${(delay / 1000).toFixed(1)} sec...`);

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
    console.log(`[+] Sent ${useLogin ? '/login' : '/register'}`);
  } catch (err) {
    console.log('[!] Failed to send the auth command:', err.message);
    return;
  }

  // If /register gets no answer, try /login, so an existing account does not
  // cause an endless "already registered -> kick -> reconnect" loop.
  if (!useLogin && CONFIG.autoLoginRetry) {
    setTimeout(() => {
      if (!isCurrent(gen) || !state.playing) return;
      if (state.authenticated || state.authBlocked) return;
      if (state.lastAuthMode !== 'register' || state.authAttempts > 1) return;

      console.log('[~] No response to /register, trying /login...');
      sendAuth(gen, 'login');
    }, 8000);
  }
}

function handleAuthMessage(gen, message) {
  const text = String(message || '').toLowerCase();
  if (!text) return;

  if (/(already\s*registered|already\s*taken)/.test(text)) {
    if (state.lastAuthMode === 'register' && CONFIG.autoLoginRetry && state.authAttempts < 4) {
      console.log('[~] Account is already registered -> trying /login');
      sendAuth(gen, 'login');
    }
    return;
  }

  if (/(incorrect\s*password|wrong\s*password|invalid\s*password)/.test(text)) {
    if (!state.authBlocked) {
      state.authBlocked = true;
      console.log('[!] Server: wrong password. Check MC_PASSWORD.');
    }
    return;
  }

  if (/(success|logged\s*in|login\s*successful|welcome)/.test(text)) {
    if (!state.authenticated) {
      state.authenticated = true;
      console.log('[+] Authenticated');
      startActivity(gen);
    }
  }
}

function startActivity(gen) {
  if (!isCurrent(gen) || !state.playing) return;
  if (state.activityStarted) return;

  state.activityStarted = true;
  console.log('[+] Enabling anti-AFK and chat');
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
    console.log('[=] Movement is disabled (MC_MOVE_ENABLED=false)');
    return;
  }
  if (state.afkTimer) return;

  // Movement is deliberately "boring": anticheats like Grim compare movement
  // packets with their own physics, and jerks/jumps/sprint cause false flags.
  let moving = false;

  const tick = () => {
    const bot = state.bot;
    if (!bot || !isCurrent(gen) || !state.playing || !bot.entity) return;
    if (moving || !bot.entity.onGround) return;

    // Sometimes just stand still: non-stop movement looks more suspicious.
    if (Math.random() < 0.2) return;

    try {
      // Turn in small steps, no sudden camera snap.
      const yaw = (bot.entity.yaw || 0) + (Math.random() - 0.5) * (Math.PI / 3);
      const pitch = (Math.random() - 0.5) * 0.2;
      bot.look(yaw, pitch, true);

      // No "back": instant direction reversal is what anticheats flag.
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
          // The bot has already disconnected.
        }
      }, walkTime);

      if (Math.random() > 0.9) bot.swingArm('right');
    } catch (err) {
      moving = false;
      console.log('[afk] Error:', err.message);
    }
  };

  state.afkTimer = setInterval(tick, CONFIG.afkInterval);
  tick();
}

function startRandomChat(gen) {
  if (!CONFIG.chatEnabled) {
    console.log('[=] Chat is disabled (MC_CHAT_ENABLED=false)');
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
      console.log('[chat] Failed to send the message:', err.message);
    }
  };

  state.chatTimer = setInterval(send, CONFIG.chatInterval);
  setTimeout(send, 5000);
}

// Hosting providers often provide PORT and expect an open port.
// On a regular PC without PORT the server does not start.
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
    console.log('[!] HTTP server:', err.message);
  });

  state.httpServer.listen(port, () => {
    console.log(`[+] Status HTTP server: http://localhost:${port}/`);
  });
}

function printStartupHints() {
  console.log('[+] Hints:');
  console.log('    - Settings: edit .env or hosting variables.');
  console.log('    - Check MC_HOST, MC_PORT, MC_USERNAME, MC_PASSWORD.');
  console.log('    - MC_VERSION must match; check current MC_PORT/MC_HOST in Aternos if connection fails.');
  console.log('    - MC_REGISTERED=true if the account already exists.');
  console.log('    - Chat phrases: edit phrases.json. MC_CHAT_TEXTS="a|b" replaces it.');
  console.log('    - Run only one bot copy with this nickname.');
}

function shutdown(signal) {
  if (state.shuttingDown) return;
  state.shuttingDown = true;
  console.log(`[~] Received ${signal}, shutting down...`);

  if (state.reconnectTimer) {
    clearTimeout(state.reconnectTimer);
    state.reconnectTimer = null;
  }
  stopActivity();

  if (state.httpServer) {
    try {
      state.httpServer.close();
    } catch (err) {
      // Ignore.
    }
    state.httpServer = null;
  }

  const bot = state.bot;
  state.bot = null;
  if (bot) {
    try {
      bot.quit('shutdown');
    } catch (err) {
      // Ignore.
    }
  }

  setTimeout(() => process.exit(0), 500);
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

process.on('unhandledRejection', (reason) => {
  console.log('[!] Unhandled promise rejection:', formatReason(reason));
});

process.on('uncaughtException', (err) => {
  console.log('[!] Uncaught exception:', err.message);
});

// Do not create a second instance if the file is loaded twice in one process.
if (globalThis.__aternosBotStarted) {
  console.log('[=] The bot is already running in this process');
} else {
  globalThis.__aternosBotStarted = true;
  printStartupHints();
  startHealthServer();
  connect();
}
