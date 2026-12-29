'use strict';
// Use the same timestamp matching and repeat rules as the studio button.
global.window = {};
require('./one/lyrics.js');
const api = window.SmartLyrics;
const payload = JSON.parse(require('node:fs').readFileSync(0, 'utf8'));
const {lines} = api.parseResponse(payload);
function stamp(seconds) {
  const ms = Math.round(seconds * 1000);
  const pad = n => String(n).padStart(2, '0');
  return pad(Math.floor(ms / 60000)) + ':' + pad(Math.floor(ms / 1000) % 60)
    + '.' + String(ms % 1000).padStart(3, '0');
}
const rows = ['[netease id:' + payload.songId + ']'];
for (const line of lines) {
  const prefix = '[' + stamp(line.time) + ']';
  const chars = Array.from(line.original);
  for (const cue of [...line.cues].reverse()) {
    chars.splice(cue.index, 0, '<' + stamp(cue.time) + '>');
  }
  rows.push(prefix + chars.join(''));
  if (line.translation) rows.push(prefix + line.translation);
}
let comparison;
if (typeof payload.reference === 'string') {
  const ref = api.parseLrc(payload.reference).lyrics;
  const exact = lines.filter((l,i) => l.time === ref[i]?.time && l.original === ref[i].original).length;
  comparison = {local_lines:ref.length, candidate_lines:lines.length, matched_lines:exact,
    identical:exact === lines.length && exact === ref.length};
}
process.stdout.write(JSON.stringify({
  comparison,
  text: rows.join('\n') + '\n',
  lyrics: lines.length,
  translated: lines.filter(line => line.translation).length,
  chinese_lines: lines.filter(line => /\p{Script=Han}/u.test(line.translation)).length,
  missing: api.missing(lines).length,
  language: api.language(lines),
  first_time: lines[0].time,
  last_time: lines.at(-1).time
}));
