import { DateTime } from 'luxon';

const IN_STATUSES = new Set([0, 3, 4]);
const OUT_STATUSES = new Set([1, 2, 5]);

export function parseAttLog(body) {
  const text = Buffer.isBuffer(body) ? body.toString('utf8') : String(body || '');
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const tabParts = line.split('\t');
      const parts = tabParts.length >= 2 ? tabParts : line.split(/\s+/);
      const pin = String(parts[0] || '').trim();
      const time = String(parts[1] || '').trim();
      if (!pin || !time) return null;
      const statusRaw = parts[2];
      const verifyRaw = parts[3];
      return {
        pin,
        time,
        status: statusRaw === undefined || statusRaw === '' ? 255 : Number(statusRaw),
        verify: verifyRaw === undefined || verifyRaw === '' ? null : Number(verifyRaw),
      };
    })
    .filter(Boolean);
}

export function punchDirection(status, hasOpenPunch) {
  const code = Number(status);
  if (IN_STATUSES.has(code)) return 'IN';
  if (OUT_STATUSES.has(code)) return 'OUT';
  return hasOpenPunch ? 'OUT' : 'IN';
}

export function parseDeviceLocalTime(value, timezone = 'Asia/Karachi') {
  const raw = String(value || '').trim();
  const formats = ['yyyy-MM-dd HH:mm:ss', 'yyyy-MM-dd HH:mm'];
  for (const format of formats) {
    const parsed = DateTime.fromFormat(raw, format, { zone: timezone });
    if (parsed.isValid) return parsed.toJSDate();
  }
  return null;
}

export function deviceTimeZoneOffset(timezone = 'Asia/Karachi', now = new Date()) {
  const zoned = DateTime.fromJSDate(now, { zone: timezone });
  if (!zoned.isValid) return 5;
  return Math.round(zoned.offset / 60);
}

export function buildDeviceHandshake(serialNumber, timezone = 'Asia/Karachi') {
  const offset = deviceTimeZoneOffset(timezone);
  return [
    `GET OPTION FROM: ${serialNumber}`,
    'ATTLOGStamp=0',
    'OPERLOGStamp=0',
    'ATTPHOTOStamp=0',
    'ErrorDelay=60',
    'Delay=10',
    'TransTimes=00:00;14:00',
    'TransInterval=1',
    'TransFlag=TransData AttLog OpLog AttPhoto EnrollUser ChgUser EnrollFP ChgFP UserPic',
    `TimeZone=${offset}`,
    'Realtime=1',
    'Encrypt=0',
    '',
  ].join('\n');
}

export function extractJpeg(buffer) {
  if (!buffer || !buffer.length) return null;
  const bytes = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
  const start = bytes.indexOf(Buffer.from([0xff, 0xd8]));
  if (start < 0) return null;
  const end = bytes.lastIndexOf(Buffer.from([0xff, 0xd9]));
  if (end <= start) return null;
  return bytes.subarray(start, end + 2);
}

export function extractPhotoPin(buffer, query = {}) {
  if (query.PIN || query.pin) return String(query.PIN || query.pin).trim();
  const text = Buffer.isBuffer(buffer) ? buffer.toString('latin1') : String(buffer || '');
  const match = text.match(/(?:^|[\r\n])PIN=([^\r\n]+)/i);
  if (match) return match[1].trim();
  const fileMatch = text.match(/(\d{8,14})-([A-Za-z0-9_-]+)\.jpe?g/i);
  if (fileMatch) return fileMatch[2];
  return '';
}

export function decodeImagePayload(value) {
  if (!value) return null;
  const raw = String(value).trim();
  const comma = raw.indexOf(',');
  const base64 = raw.startsWith('data:') && comma >= 0 ? raw.slice(comma + 1) : raw;
  try {
    const buffer = Buffer.from(base64, 'base64');
    return buffer.length ? buffer : null;
  } catch {
    return null;
  }
}
