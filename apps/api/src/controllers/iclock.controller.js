import { AttendanceDevice } from '../models/attendanceDevice.model.js';
import { Company } from '../models/company.model.js';
import { companyTimeZone } from '../utils/companyCalendar.js';
import {
  buildDeviceHandshake,
  extractJpeg,
  extractPhotoPin,
  parseAttLog,
  parseDeviceLocalTime,
  punchDirection,
} from '../utils/attendanceDeviceProtocol.js';
import {
  attachDevicePhoto,
  findEmployeeByDevicePin,
  hasOpenBiometricPunch,
  recordBiometricPunch,
} from '../services/biometricAttendance.service.js';

const plain = (res, body, status = 200) => {
  res.status(status).type('text/plain').send(body);
};

async function resolveDevice(req) {
  const serialNumber = String(req.query.SN || req.query.sn || '').trim().toUpperCase();
  if (!serialNumber) return { error: 'MISSING SN' };
  const device = await AttendanceDevice.findOne({ serialNumber, isActive: true });
  if (!device) return { error: 'UNKNOWN DEVICE' };
  const suppliedKey = String(req.query.pushcommkey || req.query.CommKey || '').trim();
  if (device.commKey && device.commKey !== suppliedKey) return { error: 'INVALID KEY' };
  device.lastSeenAt = new Date();
  device.lastError = '';
  await device.save();
  return { device };
}

export async function deviceHandshake(req, res) {
  try {
    const resolved = await resolveDevice(req);
    if (resolved.error) return plain(res, resolved.error, 401);
    const company = await Company.findById(resolved.device.companyId).select('timezone defaultTimezone').lean();
    return plain(res, buildDeviceHandshake(resolved.device.serialNumber, companyTimeZone(company)));
  } catch (error) {
    console.error('[iclock] handshake failed:', error.message);
    return plain(res, 'ERROR', 500);
  }
}

export async function deviceHeartbeat(req, res) {
  try {
    const resolved = await resolveDevice(req);
    if (resolved.error) return plain(res, resolved.error, 401);
    return plain(res, 'OK');
  } catch (error) {
    console.error('[iclock] heartbeat failed:', error.message);
    return plain(res, 'ERROR', 500);
  }
}

async function ingestAttendanceLogs(device, body) {
  const company = await Company.findById(device.companyId);
  if (!company) return 0;
  const timezone = companyTimeZone(company);
  const rows = parseAttLog(body);
  let accepted = 0;

  for (const row of rows) {
    const employee = await findEmployeeByDevicePin(device.companyId, row.pin);
    const punchedAt = parseDeviceLocalTime(row.time, timezone);
    if (!employee || !punchedAt) {
      device.lastError = !employee
        ? `Unknown employee code ${row.pin}`
        : `Invalid device time ${row.time}`;
      continue;
    }

    const open = await hasOpenBiometricPunch(device.companyId, employee._id, punchedAt, company);
    const direction = punchDirection(row.status, open);
    try {
      await recordBiometricPunch({
        company,
        employee,
        punchedAt,
        direction,
        deviceId: device._id,
        source: 'GATE_DEVICE',
        skipIfDuplicate: true,
      });
      accepted += 1;
    } catch (error) {
      device.lastError = error.message;
    }
  }

  await device.save();
  return accepted;
}

async function ingestAttendancePhoto(device, req) {
  const buffer = Buffer.isBuffer(req.body) ? req.body : Buffer.from(req.body || '');
  const pin = extractPhotoPin(buffer, req.query);
  const jpeg = extractJpeg(buffer);
  if (!pin || !jpeg) {
    device.lastError = 'Attendance photo was missing a PIN or JPEG image.';
    await device.save();
    return;
  }
  const employee = await findEmployeeByDevicePin(device.companyId, pin);
  if (!employee) {
    device.lastError = `Unknown employee code ${pin} on attendance photo.`;
    await device.save();
    return;
  }
  await attachDevicePhoto({
    companyId: device.companyId,
    employee,
    photoBuffer: jpeg,
    capturedAt: new Date(),
  });
}

export async function devicePush(req, res) {
  try {
    const resolved = await resolveDevice(req);
    if (resolved.error) return plain(res, resolved.error, 401);
    const table = String(req.query.table || '').toUpperCase();
    const body = req.body;

    if (table === 'ATTPHOTO') {
      await ingestAttendancePhoto(resolved.device, req);
      return plain(res, 'OK');
    }

    if (!table || table === 'ATTLOG') {
      const accepted = await ingestAttendanceLogs(resolved.device, body);
      return plain(res, `OK:${accepted}`);
    }

    return plain(res, 'OK');
  } catch (error) {
    console.error('[iclock] push failed:', error.message);
    return plain(res, 'ERROR', 500);
  }
}
