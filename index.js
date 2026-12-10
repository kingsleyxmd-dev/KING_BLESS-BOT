'use strict';
// ============================================================
//  KING_BLESS BOT  |  Developed by KINGSLEY-XMD TECH
//  Light-weight Baileys WhatsApp bot | 84 commands | Groq AI
// ============================================================
const http = require('http');
const fs = require('fs');
const crypto = require('crypto');
const pino = require('pino');
const cfg = require('./config');

process.env.TZ = cfg.TZ;
const logger = pino({ level: 'silent' });
const log = (...a) => console.log(`[${new Date().toISOString()}]`, ...a);
const startedAt = Date.now();
const AUTH = './session';
const SF = './data/settings.json';
const OWNER_JID = `${cfg.OWNER_NUMBER}@s.whatsapp.net`;
let connected = false;

process.on('unhandledRejection', (e) => log('unhandledRejection', e && e.message));
process.on('uncaughtException', (e) => log('uncaughtException', e && e.message));

// ───────────── persistent settings ─────────────
let S = { mode: cfg.MODE, prefix: cfg.PREFIX, autochat: cfg.AUTO_CHATBOT, autotyping: false, antilink: [], welcome: [] };
try { Object.assign(S, JSON.parse(fs.readFileSync(SF, 'utf8'))); } catch {}
const saveS = () => { fs.mkdirSync('./data', { recursive: true }); fs.writeFileSync(SF, JSON.stringify(S)); };

// ───────────── helpers ─────────────
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const num = (j) => String(j || '').split('@')[0].split(':')[0];
const norm = (j) => String(j || '').replace(/:\d+@/, '@');
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const unesc = (s) => s.replace(/&quot;/g, '"').replace(/&#039;/g, "'").replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
const dur = (s) => {
  s = Math.floor(s);
  return `${Math.floor(s / 86400)}d ${Math.floor((s % 86400) / 3600)}h ${Math.floor((s % 3600) / 60)}m ${s % 60}s`;
};
const mimeOf = (u) => (/\.(ogg|opus)/i.test(u) ? 'audio/ogg; codecs=opus' : /\.(m4a|mp4)/i.test(u) ? 'audio/mp4' : 'audio/mpeg');
async function get(url, type = 'json', ms = 20000) {
  const r = await fetch(url, { signal: AbortSignal.timeout(ms), headers: { 'user-agent': 'Mozilla/5.0 KING_BLESS-BOT' } });
  if (!r.ok) throw new Error('Service returned HTTP ' + r.status);
  return type === 'json' ? r.json() : type === 'text' ? (await r.text()).trim() : Buffer.from(await r.arrayBuffer());
}

// ───────────── Groq AI ─────────────
async function groq(messages) {
  if (!cfg.GROQ_API_KEY) throw new Error('GROQ_API_KEY is not set. Add it in Render > Environment.');
  const r = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: 'Bearer ' + cfg.GROQ_API_KEY },
    body: JSON.stringify({ model: cfg.GROQ_MODEL, messages, temperature: 0.7, max_tokens: 1024 }),
    signal: AbortSignal.timeout(30000),
  });
  const j = await r.json();
  if (!r.ok) throw new Error((j.error && j.error.message) || 'Groq error');
  return j.choices[0].message.content.trim();
}
const ask = (system, user) => groq([{ role: 'system', content: system }, { role: 'user', content: user }]);
const PERSONA = `You are ${cfg.BOT_NAME}, a friendly, smart WhatsApp assistant created by ${cfg.DEVELOPER}. Keep answers clear and concise, use emojis sparingly, and reply in the user's language.`;
const mem = new Map();
async function chatAI(jid, text) {
  const h = mem.get(jid) || [];
  h.push({ role: 'user', content: text });
  const out = await groq([{ role: 'system', content: PERSONA }, ...h.slice(-10)]);
  h.push({ role: 'assistant', content: out });
  mem.set(jid, h.slice(-12));
  if (mem.size > 200) mem.delete(mem.keys().next().value);
  return out;
}

// ───────────── group metadata ─────────────
const metaCache = new Map();
async function getMeta(sock, jid) {
  const c = metaCache.get(jid);
  if (c && Date.now() - c.t < 60000) return c.m;
  const m = await sock.groupMetadata(jid);
  metaCache.set(jid, { t: Date.now(), m });
  return m;
}
const idsOf = (p) => [p.id, p.jid, p.lid, p.phoneNumber].filter(Boolean).map(norm);
const isAdminIn = (meta, j) => !!(meta && meta.participants.find((p) => p.admin && idsOf(p).includes(norm(j))));

// ───────────── command registry ─────────────
const CMDS = new Map();
const CATS = { main: ['🏠', 'MAIN'], ai: ['🤖', 'AI TOOLS'], group: ['👥', 'GROUP'], tools: ['🧰', 'UTILITIES'], fun: ['🎉', 'FUN & GAMES'], owner: ['👑', 'OWNER'] };
const cmd = (name, cat, fn, o = {}) => CMDS.set(name, { name, cat, fn, ...o });

function buildMenu(only) {
  const p = S.prefix;
  let t = `╭━━〔 👑 *${cfg.BOT_NAME}* 〕━━⬣\n┃ 👨‍💻 Dev: ${cfg.DEVELOPER}\n┃ 👤 Owner: wa.me/${cfg.OWNER_NUMBER}\n┃ ⚙️ Prefix: ${p}  |  Mode: ${S.mode}\n┃ ⏱️ Uptime: ${dur((Date.now() - startedAt) / 1000)}\n┃ 📊 Commands: ${CMDS.size}\n╰━━━━━━━━━━━━━━⬣\n`;
  for (const [k, [ic, title]] of Object.entries(CATS)) {
    if (only && only !== k) continue;
    const list = [...CMDS.values()].filter((c) => c.cat === k);
    t += `\n╭─〔 ${ic} *${title}* (${list.length}) 〕\n${list.map((c) => `│ ${p}${c.name}`).join('\n')}\n╰──────────⬣\n`;
  }
  return t + `\n💡 ${p}menu <${Object.keys(CATS).join('|')}>\n_© ${cfg.DEVELOPER}_`;
}
async function sendMenu(c, only) {
  const caption = buildMenu(only);
  try { await c.send({ image: { url: cfg.BOT_IMAGE }, caption }); } catch (e) { log('menu image failed:', e.message); await c.reply(caption); }
  try { await c.send({ audio: { url: cfg.BOT_AUDIO }, mimetype: mimeOf(cfg.BOT_AUDIO), ptt: false }); } catch (e) { log('menu audio failed:', e.message); }
}

// ═══════════════ MAIN (10) ═══════════════
cmd('menu', 'main', (c) => { const k = c.args.toLowerCase().trim(); return sendMenu(c, CATS[k] ? k : null); });
cmd('ping', 'main', (c) => c.reply(`🏓 Pong! ${Math.max(0, Date.now() - Number(c.m.messageTimestamp) * 1000)}ms`));
cmd('alive', 'main', async (c) => {
  const caption = `✅ *${cfg.BOT_NAME}* is alive!\n⏱️ Uptime: ${dur((Date.now() - startedAt) / 1000)}\n📊 Commands: ${CMDS.size}\n👨‍💻 ${cfg.DEVELOPER}`;
  try { await c.send({ image: { url: cfg.BOT_IMAGE }, caption }); } catch { await c.reply(caption); }
});
cmd('uptime', 'main', (c) => c.reply(`⏱️ Running for ${dur((Date.now() - startedAt) / 1000)}`));
cmd('owner', 'main', (c) => c.send({ contacts: { displayName: cfg.DEVELOPER, contacts: [{ vcard: `BEGIN:VCARD\nVERSION:3.0\nFN:${cfg.DEVELOPER}\nORG:${cfg.BOT_NAME};\nTEL;type=CELL;type=VOICE;waid=${cfg.OWNER_NUMBER}:+${cfg.OWNER_NUMBER}\nEND:VCARD` }] } }));
cmd('about', 'main', (c) => c.reply(`🤖 *${cfg.BOT_NAME}*\nA light-weight multi-purpose WhatsApp bot with AI chat, group tools, utilities and games.\n\n👨‍💻 Developer: ${cfg.DEVELOPER}\n👤 Owner: wa.me/${cfg.OWNER_NUMBER}\n🧠 AI: Groq (${cfg.GROQ_MODEL})\n📊 Commands: ${CMDS.size}`));
cmd('time', 'main', (c) => c.reply(`🕒 ${new Date().toLocaleTimeString('en-GB', { timeZone: cfg.TZ })} (${cfg.TZ})`));
cmd('date', 'main', (c) => c.reply(`📅 ${new Date().toLocaleDateString('en-GB', { timeZone: cfg.TZ, dateStyle: 'full' })}`));
cmd('myid', 'main', (c) => c.reply(`🆔 Chat: ${c.jid}\n👤 You: ${c.sender}`));
cmd('feedback', 'main', async (c) => {
  if (!c.input) return c.reply(`Usage: ${c.p}feedback <your message>`);
  await c.sock.sendMessage(OWNER_JID, { text: `📨 *Feedback*\nFrom: wa.me/${num(c.sender)}\n\n${c.input}` });
  return c.reply('✅ Thanks! Your feedback was sent to the owner.');
});

// ═══════════════ AI TOOLS (17) ═══════════════
cmd('ai', 'ai', async (c) => {
  if (!c.input) return c.reply(`Usage: ${c.p}ai <your question>`);
  return c.reply(await chatAI(c.jid, c.input));
});
cmd('imagine', 'ai', async (c) => {
  if (!c.input) return c.reply(`Usage: ${c.p}imagine a lion wearing a crown`);
  const buf = await get('https://image.pollinations.ai/prompt/' + encodeURIComponent(c.input) + '?width=768&height=768&nologo=true', 'buffer', 60000);
  return c.send({ image: buf, caption: `🎨 ${c.input}` });
});
cmd('autochat', 'ai', async (c) => {
  const v = c.args.toLowerCase();
  if (!['on', 'off'].includes(v)) return c.reply(`Auto chatbot is *${S.autochat ? 'ON' : 'OFF'}*. Use ${c.p}autochat on|off`);
  S.autochat = v === 'on'; saveS();
  return c.reply(`🤖 Auto chatbot ${S.autochat ? 'enabled' : 'disabled'}.`);
}, { owner: true });
cmd('resetai', 'ai', (c) => { mem.delete(c.jid); return c.reply('🧹 AI memory for this chat cleared.'); });

const AI_TASKS = {
  translate: ['translate french | Good morning', 'You are a professional translator. The user writes "<target language> | <text>". Translate the text into that language. Output only the translation.'],
  summarize: ['summarize <long text>', 'Summarize the text in a few clear bullet points.'],
  explain: ['explain photosynthesis', 'Explain the topic simply, as to a beginner, with one example. Keep it short.'],
  grammar: ['grammar <text>', 'Correct grammar and spelling. Output the corrected text, then one short line listing the main fixes.'],
  rewrite: ['rewrite <text>', 'Rewrite the text to be clearer and more professional while keeping the meaning.'],
  code: ['code python function to reverse a string', 'You are an expert programmer. Write clean, working code for the request with a brief explanation. Use markdown code blocks.'],
  debug: ['debug <code or error>', 'Find the bug in the code or error, explain it briefly, and give the fixed code.'],
  essay: ['essay climate change', 'Write a well-structured short essay (introduction, body, conclusion) on the topic.'],
  story: ['story a brave fisherman', 'Write a short, engaging story (under 250 words) based on the prompt.'],
  email: ['email ask my teacher for extra time', 'Write a polite, professional email for the request, including a subject line.'],
  quiz: ['quiz cell biology', 'Create 5 multiple-choice questions (options A-D) on the topic, then an answer key at the end.'],
  solve: ['solve 2x + 5 = 17', 'Solve the math or science problem step by step and state the final answer clearly.'],
  study: ['study osmosis', 'You are a patient science and exam tutor (biology, chemistry, physics, maths) for secondary-school students preparing for exams like WASSCE/WAEC. Explain clearly, give key points to remember, and end with one short practice question.'],
};
for (const [n, [usage, sys]] of Object.entries(AI_TASKS)) {
  cmd(n, 'ai', async (c) => (c.input ? c.reply(await ask(sys, c.input)) : c.reply(`Usage: ${c.p}${usage}`)));
}

// ═══════════════ GROUP (16) ═══════════════
const G = { group: true };
const GA = { group: true, admin: true };
const GB = { group: true, admin: true, botAdmin: true };
const everyone = (c) => c.meta.participants.map((p) => p.id);
cmd('tagall', 'group', (c) => c.send({ text: `📢 *${c.args || 'Attention everyone!'}*\n\n` + c.meta.participants.map((p, i) => `${i + 1}. @${num(p.id)}`).join('\n'), mentions: everyone(c) }), GA);
cmd('hidetag', 'group', (c) => c.send({ text: c.input || '📢', mentions: everyone(c) }), GA);
const partCmd = (name, action, okMsg) => cmd(name, 'group', async (c) => {
  if (!c.target) return c.reply(`Usage: ${c.p}${name} @user  (or reply to their message${name === 'add' ? ', or give a number' : ''})`);
  if (num(c.target) === cfg.OWNER_NUMBER && action !== 'add') return c.reply('🚫 I will not do that to my owner.');
  await c.sock.groupParticipantsUpdate(c.jid, [c.target], action);
  metaCache.delete(c.jid);
  return c.send({ text: `${okMsg} @${num(c.target)}`, mentions: [c.target] });
}, GB);
partCmd('kick', 'remove', '👢 Removed');
partCmd('add', 'add', '➕ Added');
partCmd('promote', 'promote', '⬆️ Promoted');
partCmd('demote', 'demote', '⬇️ Demoted');
cmd('mute', 'group', async (c) => { await c.sock.groupSettingUpdate(c.jid, 'announcement'); return c.reply('🔇 Group muted. Only admins can send messages.'); }, GB);
cmd('unmute', 'group', async (c) => { await c.sock.groupSettingUpdate(c.jid, 'not_announcement'); return c.reply('🔊 Group unmuted.'); }, GB);
cmd('link', 'group', async (c) => c.reply('🔗 https://chat.whatsapp.com/' + (await c.sock.groupInviteCode(c.jid))), GB);
cmd('revoke', 'group', async (c) => { await c.sock.groupRevokeInvite(c.jid); return c.reply('♻️ Invite link has been reset.'); }, GB);
cmd('groupinfo', 'group', (c) => {
  const m = c.meta;
  return c.reply(`👥 *${m.subject}*\n👤 Members: ${m.participants.length}\n🛡️ Admins: ${m.participants.filter((p) => p.admin).length}\n📅 Created: ${new Date(m.creation * 1000).toDateString()}\n\n📝 ${m.desc || 'No description'}`);
}, G);
cmd('admins', 'group', (c) => {
  const a = c.meta.participants.filter((p) => p.admin);
  return c.send({ text: `🛡️ *Group admins (${a.length})*\n\n` + a.map((p, i) => `${i + 1}. @${num(p.id)}`).join('\n'), mentions: a.map((p) => p.id) });
}, G);
cmd('setname', 'group', async (c) => { if (!c.input) return c.reply(`Usage: ${c.p}setname <new name>`); await c.sock.groupUpdateSubject(c.jid, c.input); return c.reply('✅ Group name updated.'); }, GB);
cmd('setdesc', 'group', async (c) => { if (!c.input) return c.reply(`Usage: ${c.p}setdesc <description>`); await c.sock.groupUpdateDescription(c.jid, c.input); return c.reply('✅ Group description updated.'); }, GB);
const toggleList = (name, key, label) => cmd(name, 'group', (c) => {
  const v = c.args.toLowerCase();
  if (!['on', 'off'].includes(v)) return c.reply(`${label} is *${S[key].includes(c.jid) ? 'ON' : 'OFF'}* here. Use ${c.p}${name} on|off`);
  S[key] = S[key].filter((x) => x !== c.jid);
  if (v === 'on') S[key].push(c.jid);
  saveS();
  return c.reply(`✅ ${label} turned ${v.toUpperCase()}.`);
}, GA);
toggleList('antilink', 'antilink', 'Anti-link (deletes WhatsApp group links, removes sender)');
toggleList('welcome', 'welcome', 'Welcome message');

// ═══════════════ UTILITIES (16) ═══════════════
cmd('calc', 'tools', (c) => {
  const e = c.input.replace(/\^/g, '**').replace(/×/g, '*').replace(/÷/g, '/');
  if (!e || !/^[\d+\-*/().%\s]+$/.test(e)) return c.reply(`Usage: ${c.p}calc 12*(3+4)`);
  return c.reply(`🧮 ${e} = *${Function(`"use strict";return(${e})`)()}*`);
});
cmd('weather', 'tools', async (c) => {
  if (!c.input) return c.reply(`Usage: ${c.p}weather Accra`);
  return c.reply('🌦️ ' + (await get('https://wttr.in/' + encodeURIComponent(c.input) + '?format=%l:+%c+%t+(feels+%f),+%h+humidity,+wind+%w', 'text')));
});
cmd('define', 'tools', async (c) => {
  if (!c.input) return c.reply(`Usage: ${c.p}define serendipity`);
  const e = (await get('https://api.dictionaryapi.dev/api/v2/entries/en/' + encodeURIComponent(c.input)))[0];
  return c.reply(`📖 *${e.word}*\n` + e.meanings.slice(0, 3).map((m) => `• _${m.partOfSpeech}_: ${m.definitions[0].definition}`).join('\n'));
});
cmd('wiki', 'tools', async (c) => {
  if (!c.input) return c.reply(`Usage: ${c.p}wiki Kwame Nkrumah`);
  const j = await get('https://en.wikipedia.org/api/rest_v1/page/summary/' + encodeURIComponent(c.input.replace(/ /g, '_')));
  return c.reply(`📚 *${j.title}*\n\n${j.extract}\n\n${(j.content_urls && j.content_urls.mobile.page) || ''}`);
});
cmd('shorten', 'tools', async (c) => {
  if (!/^https?:\/\//i.test(c.input)) return c.reply(`Usage: ${c.p}shorten https://example.com/long-link`);
  return c.reply('🔗 ' + (await get('https://tinyurl.com/api-create.php?url=' + encodeURIComponent(c.input), 'text')));
});
cmd('qr', 'tools', (c) => (c.input ? c.send({ image: { url: 'https://api.qrserver.com/v1/create-qr-code/?size=500x500&data=' + encodeURIComponent(c.input) }, caption: '📱 Your QR code' }) : c.reply(`Usage: ${c.p}qr <text or link>`)));
cmd('password', 'tools', (c) => {
  const n = Math.min(64, Math.max(8, parseInt(c.args) || 16));
  const cs = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%&*?';
  let p = ''; for (let i = 0; i < n; i++) p += cs[crypto.randomInt(cs.length)];
  return c.reply(`🔐 \`${p}\`\n_Do not share it in a group._`);
});
cmd('b64enc', 'tools', (c) => (c.input ? c.reply(Buffer.from(c.input).toString('base64')) : c.reply(`Usage: ${c.p}b64enc <text>`)));
cmd('b64dec', 'tools', (c) => (c.input ? c.reply(Buffer.from(c.input, 'base64').toString('utf8')) : c.reply(`Usage: ${c.p}b64dec <base64>`)));
cmd('sha256', 'tools', (c) => (c.input ? c.reply(crypto.createHash('sha256').update(c.input).digest('hex')) : c.reply(`Usage: ${c.p}sha256 <text>`)));
cmd('currency', 'tools', async (c) => {
  const [a, f, t] = c.args.split(/\s+/);
  if (!a || !f || !t || isNaN(a)) return c.reply(`Usage: ${c.p}currency 100 USD GHS`);
  const j = await get('https://open.er-api.com/v6/latest/' + f.toUpperCase());
  const r = j.rates && j.rates[t.toUpperCase()];
  if (!r) throw new Error('Unknown currency code');
  return c.reply(`💱 ${a} ${f.toUpperCase()} = *${(a * r).toFixed(2)} ${t.toUpperCase()}*`);
});
cmd('ipinfo', 'tools', async (c) => {
  if (!c.input) return c.reply(`Usage: ${c.p}ipinfo 8.8.8.8`);
  const j = await get('http://ip-api.com/json/' + encodeURIComponent(c.input));
  if (j.status !== 'success') throw new Error('Invalid IP or domain');
  return c.reply(`🌐 *${j.query}*\n📍 ${j.city}, ${j.regionName}, ${j.country}\n🏢 ${j.isp}\n🕒 ${j.timezone}`);
});
cmd('country', 'tools', async (c) => {
  if (!c.input) return c.reply(`Usage: ${c.p}country Ghana`);
  const j = (await get('https://restcountries.com/v3.1/name/' + encodeURIComponent(c.input) + '?fields=name,capital,region,population,currencies,languages'))[0];
  return c.reply(`🌍 *${j.name.common}*\n🏛️ Capital: ${(j.capital || []).join(', ')}\n🗺️ Region: ${j.region}\n👥 Population: ${j.population.toLocaleString()}\n💰 Currency: ${Object.values(j.currencies || {}).map((x) => x.name).join(', ')}\n🗣️ Languages: ${Object.values(j.languages || {}).join(', ')}`);
});
cmd('reverse', 'tools', (c) => (c.input ? c.reply([...c.input].reverse().join('')) : c.reply(`Usage: ${c.p}reverse <text>`)));
cmd('wordcount', 'tools', (c) => (c.input ? c.reply(`🔢 Words: ${c.input.split(/\s+/).filter(Boolean).length}\nCharacters: ${c.input.length}`) : c.reply(`Usage: ${c.p}wordcount <text>`)));
cmd('remind', 'tools', (c) => {
  const m = c.args.match(/^(\d+)([smh])\s+([\s\S]+)/i);
  if (!m) return c.reply(`Usage: ${c.p}remind 10m take my medicine`);
  const ms = Number(m[1]) * { s: 1e3, m: 6e4, h: 36e5 }[m[2].toLowerCase()];
  if (ms > 6 * 36e5) return c.reply('⚠️ Maximum is 6 hours.');
  setTimeout(() => c.send({ text: `⏰ *Reminder*\n${m[3]}\n\n@${num(c.sender)}`, mentions: [c.sender] }).catch(() => {}), ms);
  return c.reply(`✅ I will remind you in ${m[1]}${m[2]}.`);
});

// ═══════════════ FUN & GAMES (15) ═══════════════
cmd('joke', 'fun', async (c) => { const j = await get('https://official-joke-api.appspot.com/random_joke'); return c.reply(`😂 ${j.setup}\n\n👉 ${j.punchline}`); });
cmd('fact', 'fun', async (c) => c.reply('🧠 ' + (await get('https://uselessfacts.jsph.pl/api/v2/facts/random')).text));
cmd('quote', 'fun', async (c) => { const j = (await get('https://zenquotes.io/api/random'))[0]; return c.reply(`💬 _"${j.q}"_\n— *${j.a}*`); });
cmd('advice', 'fun', async (c) => c.reply('💡 ' + (await get('https://api.adviceslip.com/advice')).slip.advice));
cmd('dog', 'fun', async (c) => c.send({ image: { url: (await get('https://dog.ceo/api/breeds/image/random')).message }, caption: '🐶' }));
cmd('cat', 'fun', (c) => c.send({ image: { url: 'https://cataas.com/cat?t=' + Date.now() }, caption: '🐱' }));
cmd('meme', 'fun', async (c) => { const j = await get('https://meme-api.com/gimme'); return c.send({ image: { url: j.url }, caption: `🤣 ${j.title}` }); });
cmd('trivia', 'fun', async (c) => {
  const q = (await get('https://opentdb.com/api.php?amount=1&type=multiple')).results[0];
  const opts = [...q.incorrect_answers, q.correct_answer].sort(() => Math.random() - 0.5).map(unesc);
  await c.reply(`🎯 *Trivia* (${unesc(q.category)})\n\n${unesc(q.question)}\n\n` + opts.map((o, i) => `${'ABCD'[i]}. ${o}`).join('\n') + '\n\n_Answer in 20 seconds..._');
  setTimeout(() => c.send({ text: `✅ Answer: *${unesc(q.correct_answer)}*` }).catch(() => {}), 20000);
});
cmd('dice', 'fun', (c) => c.reply(`🎲 You rolled a *${1 + crypto.randomInt(6)}*`));
cmd('flip', 'fun', (c) => c.reply(`🪙 *${pick(['Heads', 'Tails'])}*`));
cmd('8ball', 'fun', (c) => (c.input ? c.reply(`🎱 ${pick(['Yes, definitely!', 'It is certain.', 'Most likely.', 'Ask again later.', 'Cannot predict now.', "Don't count on it.", 'My sources say no.', 'Very doubtful.'])}`) : c.reply(`Usage: ${c.p}8ball will I pass my exam?`)));
cmd('truth', 'fun', (c) => c.reply('🫣 *Truth:* ' + pick(['What is your biggest fear?', 'What is the most embarrassing thing you have done?', 'Who was your first crush?', 'What is a secret talent you have?', 'What is the last lie you told?', 'What habit do you wish you could quit?'])));
cmd('dare', 'fun', (c) => c.reply('😈 *Dare:* ' + pick(['Send a voice note singing your favourite song.', 'Change your status to "I love homework" for 1 hour.', 'Text your best friend "I miss you" right now.', 'Do 15 push-ups and send proof.', 'Speak only in rhymes for the next 5 minutes.', 'Send your most recent selfie.'])));
cmd('ship', 'fun', (c) => {
  const [a, b] = c.input.split('|').map((s) => s.trim());
  if (!a || !b) return c.reply(`Usage: ${c.p}ship Ama | Kofi`);
  const pct = [...(a + b).toLowerCase()].reduce((s, ch) => s + ch.charCodeAt(0), 0) % 101;
  return c.reply(`💘 *${a}* ❤️ *${b}*\nCompatibility: *${pct}%*\n${'█'.repeat(Math.round(pct / 10))}${'░'.repeat(10 - Math.round(pct / 10))}`);
});
cmd('roast', 'fun', async (c) => (c.input ? c.reply(await ask('You are a witty comedian. Write one short, playful, harmless roast (max 2 sentences). No insults about race, religion, disability or appearance.', c.input)) : c.reply(`Usage: ${c.p}roast <name>`)));

// ═══════════════ OWNER (10) ═══════════════
const O = { owner: true };
cmd('mode', 'owner', (c) => {
  const v = c.args.toLowerCase();
  if (!['public', 'private'].includes(v)) return c.reply(`Mode: *${S.mode}*. Use ${c.p}mode public|private`);
  S.mode = v; saveS(); return c.reply(`✅ Mode set to *${v}*.`);
}, O);
cmd('setprefix', 'owner', (c) => {
  if (!c.args || c.args.length > 3) return c.reply(`Usage: ${c.p}setprefix !`);
  S.prefix = c.args.trim(); saveS(); return c.reply(`✅ Prefix is now *${S.prefix}*`);
}, O);
cmd('block', 'owner', async (c) => { if (!c.target) return c.reply('Reply to / mention / give a number.'); await c.sock.updateBlockStatus(c.target, 'block'); return c.reply('🚫 Blocked.'); }, O);
cmd('unblock', 'owner', async (c) => { if (!c.target) return c.reply('Reply to / mention / give a number.'); await c.sock.updateBlockStatus(c.target, 'unblock'); return c.reply('✅ Unblocked.'); }, O);
cmd('join', 'owner', async (c) => {
  const code = c.args.match(/chat\.whatsapp\.com\/([A-Za-z0-9]+)/);
  if (!code) return c.reply(`Usage: ${c.p}join https://chat.whatsapp.com/xxxx`);
  await c.sock.groupAcceptInvite(code[1]); return c.reply('✅ Joined.');
}, O);
cmd('leave', 'owner', async (c) => { await c.reply('👋 Goodbye!'); await c.sock.groupLeave(c.jid); }, { owner: true, group: true });
cmd('restart', 'owner', async (c) => { await c.reply('♻️ Restarting...'); setTimeout(() => process.exit(0), 1000); }, O);
cmd('bcgc', 'owner', async (c) => {
  if (!c.input) return c.reply(`Usage: ${c.p}bcgc <message>`);
  const ids = Object.keys(await c.sock.groupFetchAllParticipating());
  await c.reply(`📢 Broadcasting to ${ids.length} groups...`);
  for (const id of ids) { await c.sock.sendMessage(id, { text: `📢 *BROADCAST*\n\n${c.input}\n\n_— ${cfg.BOT_NAME}_` }).catch(() => {}); await sleep(2500); }
  return c.reply('✅ Broadcast finished.');
}, O);
cmd('setbio', 'owner', async (c) => { if (!c.input) return c.reply(`Usage: ${c.p}setbio <text>`); await c.sock.updateProfileStatus(c.input); return c.reply('✅ Bio updated.'); }, O);
cmd('autotyping', 'owner', (c) => {
  const v = c.args.toLowerCase();
  if (!['on', 'off'].includes(v)) return c.reply(`Auto-typing is *${S.autotyping ? 'ON' : 'OFF'}*. Use ${c.p}autotyping on|off`);
  S.autotyping = v === 'on'; saveS(); return c.reply(`✅ Auto-typing ${v.toUpperCase()}.`);
}, O);

// ───────────── message handler ─────────────
const unwrap = (x) => (x && (x.ephemeralMessage?.message || x.viewOnceMessage?.message || x.documentWithCaptionMessage?.message)) || x;
const textOf = (x) => (x && (x.conversation || x.extendedTextMessage?.text || x.imageMessage?.caption || x.videoMessage?.caption)) || '';

async function handle(sock, m) {
  const jid = m.key.remoteJid;
  if (!m.message || !jid || jid === 'status@broadcast' || jid.endsWith('@newsletter')) return;
  if (m.message.protocolMessage || m.message.reactionMessage) return;

  const isGroup = jid.endsWith('@g.us');
  const sender = norm(isGroup ? m.key.participant || m.participant : m.key.fromMe ? sock.user.id : jid);
  const content = unwrap(m.message);
  const text = textOf(content).trim();
  if (!text) return;
  const ci = content.extendedTextMessage?.contextInfo || content.imageMessage?.contextInfo || content.videoMessage?.contextInfo || {};
  const qm = unwrap(ci.quotedMessage);
  const quotedText = qm ? textOf(qm) : '';
  const isOwner = !!m.key.fromMe || num(sender) === cfg.OWNER_NUMBER;
  const botIds = [sock.user.id, sock.user.lid].filter(Boolean).map(norm);
  const p = S.prefix;
  const send = (content2) => sock.sendMessage(jid, content2, { quoted: m });
  const reply = (t) => send({ text: String(t).slice(0, 60000) });

  // Anti-link
  if (isGroup && !m.key.fromMe && S.antilink.includes(jid) && /chat\.whatsapp\.com\/[A-Za-z0-9]{10,}/i.test(text)) {
    const meta = await getMeta(sock, jid).catch(() => null);
    const botAdmin = !!(meta && meta.participants.find((x) => x.admin && idsOf(x).some((i) => botIds.includes(i))));
    if (botAdmin && !isOwner && !isAdminIn(meta, sender)) {
      await sock.sendMessage(jid, { delete: m.key }).catch(() => {});
      await sock.groupParticipantsUpdate(jid, [sender], 'remove').catch(() => {});
      return sock.sendMessage(jid, { text: `🚫 @${num(sender)} was removed for posting a group link.`, mentions: [sender] });
    }
  }

  if (S.autotyping) sock.sendPresenceUpdate('composing', jid).catch(() => {});

  // ── commands
  if (text.startsWith(p)) {
    const mt = text.slice(p.length).match(/^(\S+)\s*([\s\S]*)$/);
    if (!mt) return;
    const c0 = CMDS.get(mt[1].toLowerCase());
    if (!c0) return;
    if (S.mode === 'private' && !isOwner) return;
    const args = mt[2].trim();
    const target =
      (ci.mentionedJid && ci.mentionedJid[0]) ||
      (qm ? ci.participant : null) ||
      (/\d{7,15}/.test(args) ? args.match(/\d{7,15}/)[0] + '@s.whatsapp.net' : null) ||
      (!isGroup ? jid : null);
    const c = { sock, m, jid, sender, isGroup, isOwner, p, args, quotedText, input: args || quotedText, target, meta: null, send, reply };
    try {
      if (c0.owner && !isOwner) return reply('👑 This command is for the bot owner only.');
      if (c0.group && !isGroup) return reply('👥 This command works in groups only.');
      if (isGroup && (c0.group || c0.admin || c0.botAdmin)) c.meta = await getMeta(sock, jid);
      if (c0.admin && !isOwner && !isAdminIn(c.meta, sender)) return reply('🛡️ Only group admins can use this.');
      if (c0.botAdmin && !c.meta.participants.find((x) => x.admin && idsOf(x).some((i) => botIds.includes(i)))) return reply('🤖 Please make me a group admin first.');
      await c0.fn(c);
    } catch (e) {
      log(`cmd ${c0.name} error:`, e.message);
      await reply('⚠️ ' + (e.message || 'Something went wrong.')).catch(() => {});
    }
    return;
  }

  // ── auto chatbot (private chats, or groups when mentioned / replied to)
  if (S.autochat && cfg.GROQ_API_KEY && !m.key.fromMe) {
    const mentioned = (ci.mentionedJid || []).some((j) => botIds.includes(norm(j))) || botIds.includes(norm(ci.participant || ''));
    if (!isGroup || mentioned) {
      try { await reply(await chatAI(jid, text.replace(/@\d+/g, '').trim() || text)); } catch (e) { log('autochat error:', e.message); }
    }
  }
}

// ───────────── connection ─────────────
async function start() {
  const B = await import('@whiskeysockets/baileys');
  const g = (n) => B[n] ?? (B.default && B.default[n]);
  const makeWASocket = B.makeWASocket || (B.default && B.default.makeWASocket) || (typeof B.default === 'function' ? B.default : B.default && B.default.default);
  const useMultiFileAuthState = g('useMultiFileAuthState');
  const makeCacheableSignalKeyStore = g('makeCacheableSignalKeyStore');
  const fetchLatestBaileysVersion = g('fetchLatestBaileysVersion');
  const DisconnectReason = g('DisconnectReason');
  const Browsers = g('Browsers');

  if (cfg.SESSION_DATA && !fs.existsSync(AUTH + '/creds.json')) {
    fs.mkdirSync(AUTH, { recursive: true });
    fs.writeFileSync(AUTH + '/creds.json', Buffer.from(cfg.SESSION_DATA, 'base64'));
    log('Session restored from SESSION_DATA');
  }

  const { state, saveCreds } = await useMultiFileAuthState(AUTH);
  const { version } = await fetchLatestBaileysVersion().catch(() => ({}));
  const sock = makeWASocket({
    version,
    logger,
    auth: { creds: state.creds, keys: makeCacheableSignalKeyStore(state.keys, logger) },
    browser: Browsers.ubuntu('Chrome'),
    printQRInTerminal: false,
    markOnlineOnConnect: false,
    syncFullHistory: false,
    generateHighQualityLinkPreview: false,
  });

  if (!sock.authState.creds.registered) {
    setTimeout(async () => {
      try {
        const code = await sock.requestPairingCode(cfg.PAIRING_NUMBER);
        console.log('\n==============================================');
        console.log(`  PAIRING CODE for +${cfg.PAIRING_NUMBER}:  ${code.match(/.{1,4}/g).join('-')}`);
        console.log('  WhatsApp > Linked devices > Link with phone number');
        console.log('==============================================\n');
      } catch (e) { log('Pairing code error:', e.message); }
    }, 4000);
  }

  sock.ev.on('creds.update', saveCreds);

  sock.ev.on('connection.update', async ({ connection, lastDisconnect }) => {
    if (connection === 'open') {
      connected = true;
      log(`✅ ${cfg.BOT_NAME} connected as ${num(sock.user.id)}`);
      if (!cfg.SESSION_DATA && !fs.existsSync(AUTH + '/.sent')) {
        try {
          const raw = fs.readFileSync(AUTH + '/creds.json');
          await sock.sendMessage(OWNER_JID, { text: `🔐 *${cfg.BOT_NAME} SESSION ID*\n\nCopy the long text below into Render > Environment > *SESSION_DATA* so the bot stays logged in after restarts. Then DELETE this message and never share it.\n\nKING_BLESS~${raw.toString('base64')}` });
          fs.writeFileSync(AUTH + '/.sent', '1');
        } catch (e) { log('Could not send session id:', e.message); }
      }
      sock.sendMessage(OWNER_JID, { text: `✅ *${cfg.BOT_NAME}* is online!\nSend *${S.prefix}menu* to see all ${CMDS.size} commands.` }).catch(() => {});
    }
    if (connection === 'close') {
      connected = false;
      const code = lastDisconnect && lastDisconnect.error && lastDisconnect.error.output && lastDisconnect.error.output.statusCode;
      log('Connection closed, code:', code);
      if (code === DisconnectReason.loggedOut) {
        log('Logged out. Clearing session; a new pairing code will be generated.');
        fs.rmSync(AUTH, { recursive: true, force: true });
      }
      setTimeout(() => start().catch((e) => log('restart error:', e.message)), 4000);
    }
  });

  sock.ev.on('messages.upsert', async ({ messages, type }) => {
    if (type !== 'notify') return;
    for (const m of messages) handle(sock, m).catch((e) => log('handle error:', e.message));
  });

  sock.ev.on('group-participants.update', async (ev) => {
    metaCache.delete(ev.id);
    if (ev.action !== 'add' || !S.welcome.includes(ev.id)) return;
    const meta = await getMeta(sock, ev.id).catch(() => null);
    for (const x of ev.participants) {
      const id = typeof x === 'string' ? x : x.id;
      await sock.sendMessage(ev.id, { text: `👋 Welcome @${num(id)} to *${(meta && meta.subject) || 'the group'}*!\nPlease read the rules and enjoy. 🎉`, mentions: [id] }).catch(() => {});
    }
  });
}

// ───────────── web server (Render health check + keep-alive) ─────────────
http.createServer((req, res) => {
  res.writeHead(200, { 'content-type': 'application/json' });
  res.end(JSON.stringify({ bot: cfg.BOT_NAME, developer: cfg.DEVELOPER, status: connected ? 'online' : 'connecting', commands: CMDS.size, uptime: dur((Date.now() - startedAt) / 1000) }));
}).listen(process.env.PORT || 3000, () => log('Web server up on port', process.env.PORT || 3000));
if (process.env.RENDER_EXTERNAL_URL) setInterval(() => fetch(process.env.RENDER_EXTERNAL_URL).catch(() => {}), 10 * 60 * 1000);

log(`Starting ${cfg.BOT_NAME} by ${cfg.DEVELOPER} with ${CMDS.size} commands...`);
start().catch((e) => { log('Fatal start error:', e.message); process.exit(1); });
