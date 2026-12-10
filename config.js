'use strict';
// ============================================================
//  KING_BLESS BOT  |  Developed by KINGSLEY-XMD TECH
//  Everything can be overridden with environment variables
//  (on Render: Dashboard > your service > Environment).
// ============================================================
const env = (k, d = '') => (process.env[k] !== undefined && process.env[k] !== '' ? process.env[k] : d);
const digits = (s) => String(s || '').replace(/\D/g, '');

module.exports = {
  BOT_NAME: env('BOT_NAME', 'KING_BLESS BOT'),
  DEVELOPER: env('DEVELOPER', 'KINGSLEY-XMD TECH'),
  OWNER_NUMBER: digits(env('OWNER_NUMBER', '233535502036')),

  // WhatsApp number that will RUN the bot (with country code, digits only).
  // Defaults to the owner number.
  PAIRING_NUMBER: digits(env('PAIRING_NUMBER', env('OWNER_NUMBER', '233535502036'))),

  PREFIX: env('PREFIX', '.'),
  MODE: env('MODE', 'public'), // public | private
  TZ: env('TZ', 'Africa/Accra'),

  // ---- Groq AI (get a free key at https://console.groq.com/keys) ----
  // Best practice: set GROQ_API_KEY in Render's Environment tab, not here.
  GROQ_API_KEY: env('GROQ_API_KEY', ''),
  GROQ_MODEL: env('GROQ_MODEL', 'llama-3.3-70b-versatile'),
  AUTO_CHATBOT: env('AUTO_CHATBOT', 'true') === 'true',

  // ---- Menu media (replace with your own direct links) ----
  BOT_IMAGE: env('BOT_IMAGE', 'https://cdn.phototourl.com/anon/2026-12-10-38e7d769-5626-4040-af89-a2f2c812f7b5.jpg'),
  BOT_AUDIO: env('BOT_AUDIO', 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-1.mp3'),

  // ---- Session (keeps you logged in after Render restarts) ----
  // Paste the SESSION ID the bot sends you after first pairing.
  SESSION_DATA: env('SESSION_DATA', '').replace(/^KING_BLESS~/, ''),
};
