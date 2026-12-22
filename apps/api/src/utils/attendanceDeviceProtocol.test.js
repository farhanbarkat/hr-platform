import {
  buildDeviceHandshake,
  extractJpeg,
  extractPhotoPin,
  parseAttLog,
  parseDeviceLocalTime,
  punchDirection,
} from './attendanceDeviceProtocol.js';

describe('attendance device protocol', () => {
  it('parses tab-separated gate attendance logs', () => {
    const rows = parseAttLog('1001\t2026-12-22 08:21:05\t0\t1\n1001\t2026-12-22 17:02:11\t1\t1\n');
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ pin: '1001', time: '2026-12-22 08:21:05', status: 0, verify: 1 });
    expect(rows[1].status).toBe(1);
  });

  it('treats auto status as check-in until a punch is open', () => {
    expect(punchDirection(255, false)).toBe('IN');
    expect(punchDirection(255, true)).toBe('OUT');
    expect(punchDirection(0, true)).toBe('IN');
    expect(punchDirection(1, false)).toBe('OUT');
  });

  it('reads device time in the company timezone', () => {
    const punchedAt = parseDeviceLocalTime('2026-12-22 08:21:00', 'Asia/Karachi');
    expect(punchedAt.toISOString()).toBe('2026-12-22T03:21:00.000Z');
  });

  it('extracts a jpeg and employee pin from a device photo body', () => {
    const jpeg = Buffer.from([0xff, 0xd8, 0x00, 0x01, 0xff, 0xd9]);
    const body = Buffer.concat([Buffer.from('PIN=1001\nSN=ABC\nCMD=uploadphoto\n', 'latin1'), jpeg]);
    expect(extractPhotoPin(body)).toBe('1001');
    expect(extractJpeg(body)).toEqual(jpeg);
  });

  it('builds a handshake for a registered serial', () => {
    const handshake = buildDeviceHandshake('ZK123', 'Asia/Karachi');
    expect(handshake).toContain('GET OPTION FROM: ZK123');
    expect(handshake).toContain('TimeZone=5');
    expect(handshake).toContain('Realtime=1');
  });
});
