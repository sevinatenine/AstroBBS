const MONTHS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const DAYS = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
const pad = (n) => String(n).padStart(2, '0');

function parts(date, tz = 'UTC') {
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone: tz, hourCycle: 'h23',
    year: 'numeric', month: 'numeric', day: 'numeric',
    hour: 'numeric', minute: 'numeric', second: 'numeric',
    weekday: 'short',
  });
  const p = {};
  for (const { type, value } of fmt.formatToParts(date)) p[type] = value;
  return {
    y: +p.year, mo: +p.month - 1, d: +p.day,
    h: +p.hour, mi: +p.minute, s: +p.second, wd: p.weekday,
  };
}

function bbsDate(ts, tz) {
  const t = parts(new Date(ts), tz);
  return `${t.wd} ${MONTHS[t.mo]} ${pad(t.d)} ${t.y} ${pad(t.h)}:${pad(t.mi)}`;
}

function bbsShort(ts, tz) {
  const t = parts(new Date(ts), tz);
  return `${pad(t.d)}-${MONTHS[t.mo]}-${String(t.y).slice(2)} ${pad(t.h)}:${pad(t.mi)}`;
}

module.exports = { bbsDate, bbsShort };