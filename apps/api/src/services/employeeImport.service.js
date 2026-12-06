import { Readable } from 'stream';
import csv from 'csv-parser';
import { Employee } from '../models/employee.model.js';
import { User } from '../models/user.model.js';
import { Company } from '../models/company.model.js';
import { SalaryStructure } from '../models/salaryStructure.model.js';
import mongoose from 'mongoose';
import { issueInvite } from './invite.service.js';
import ExcelJS from 'exceljs';

/**
 * Parses raw CSV buffer into an array of row objects
 */
export const parseCsvBuffer = (buffer) => {
  return new Promise((resolve, reject) => {
    const rows = [];
    const stream = Readable.from(buffer);

    stream
      .pipe(
        csv({
          mapHeaders: ({ header }) => header.trim().replace(/^[\uFEFF]/, ''), // Strip BOM & spaces
        })
      )
      .on('data', (row) => rows.push(row))
      .on('end', () => resolve(rows))
      .on('error', (err) => reject(err));
  });
};

export const parseXlsxBuffer = async (buffer) => {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer);
  const sheet = workbook.worksheets[0];
  if (!sheet) return [];
  const headers = [];
  sheet.getRow(1).eachCell((cell, index) => {
    headers[index - 1] = String(cell.value || '').trim();
  });
  const rows = [];
  sheet.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return;
    const data = {};
    row.eachCell((cell, index) => {
      let value = cell.value;
      if (value && typeof value === 'object' && value instanceof Date) value = value.toISOString().slice(0, 10);
      if (typeof value === 'string' && /^[=+\-@]/.test(value)) value = `'${value}`;
      data[headers[index - 1]] = value == null ? '' : String(value);
    });
    if (Object.values(data).some(Boolean)) rows.push(data);
  });
  return rows;
};

/**
 * Validates and processes employee rows with per-row failure isolation
 */
export const processEmployeeRows = async (rows, companyId, uploadedBy) => {
  const company = await Company.findById(companyId).select(
    'plan tier subscriptionPlan maxEmployees maxSeats monthlyPricePkr enabledModules'
  );
  if (!company) throw new Error('Company subscription record not found.');
  company.normalizeSaasEntitlements();
  if (company.isModified()) await company.save();
  let activeEmployeeCount = await Employee.countDocuments({
    companyId,
    employmentStatus: { $nin: ['TERMINATED', 'RESIGNED'] },
  });

  const summary = {
    totalRows: rows.length,
    successfulCount: 0,
    failedCount: 0,
    successful: [],
    failed: [],
  };

  // In-memory sets to catch duplicates within the same CSV upload
  const seenCnicsInCsv = new Set();
  const seenEmailsInCsv = new Set();
  const seenEmpIdsInCsv = new Set();

  for (let index = 0; index < rows.length; index++) {
    const rowNumber = index + 1;
    const row = rows[index];

    const firstName = row.firstName?.trim();
    const lastName = row.lastName?.trim();
    const email = row.email?.trim().toLowerCase();
    const cnic = row.cnic?.trim();
    const employeeId = row.employeeId?.trim();
    const department = row.department?.trim();
    const designation = row.designation?.trim();
    const phone = row.phone?.trim() || '';
    const dateOfJoining = row.dateOfJoining ? new Date(row.dateOfJoining.trim()) : null;
    const employmentStatus = row.employmentStatus?.trim().toUpperCase() || 'PROBATION';
    const basicPay = Number(String(row.basic || row.basicPay || '').replace(/,/g, ''));

    // 1. Mandatory Field Validations
    if (!firstName || !lastName || !email || !cnic || !employeeId || !department || !designation) {
      summary.failedCount++;
      summary.failed.push({
        rowNumber,
        data: row,
        error: 'Missing required fields (firstName, lastName, email, cnic, employeeId, department, designation are mandatory).',
      });
      continue;
    }

    if (!dateOfJoining || isNaN(dateOfJoining.getTime())) {
      summary.failedCount++;
      summary.failed.push({
        rowNumber,
        data: row,
        error: 'Invalid or missing dateOfJoining (Format: YYYY-MM-DD).',
      });
      continue;
    }

    if (!Number.isFinite(basicPay) || basicPay <= 0 || !uploadedBy) {
      summary.failedCount++;
      summary.failed.push({
        rowNumber,
        data: row,
        error: 'A positive basic salary and importing user are required to create a payroll-ready employee.',
      });
      continue;
    }

    // 2. Intra-CSV Duplicate Checks
    if (seenCnicsInCsv.has(cnic)) {
      summary.failedCount++;
      summary.failed.push({
        rowNumber,
        data: row,
        error: `Duplicate CNIC '${cnic}' found within the same CSV file.`,
      });
      continue;
    }

    if (seenEmailsInCsv.has(email)) {
      summary.failedCount++;
      summary.failed.push({
        rowNumber,
        data: row,
        error: `Duplicate Email '${email}' found within the same CSV file.`,
      });
      continue;
    }

    if (seenEmpIdsInCsv.has(employeeId)) {
      summary.failedCount++;
      summary.failed.push({
        rowNumber,
        data: row,
        error: `Duplicate Employee ID '${employeeId}' found within the same CSV file.`,
      });
      continue;
    }

    // 3. Database Company-Scoped Uniqueness Checks
    const existingEmployee = await Employee.findOne({
      companyId,
      $or: [{ cnic }, { email }, { employeeId }],
    });

    if (existingEmployee) {
      let duplicateField = 'Record';
      if (existingEmployee.cnic === cnic) duplicateField = `CNIC '${cnic}'`;
      else if (existingEmployee.email === email) duplicateField = `Email '${email}'`;
      else if (existingEmployee.employeeId === employeeId) duplicateField = `Employee ID '${employeeId}'`;

      summary.failedCount++;
      summary.failed.push({
        rowNumber,
        data: row,
        error: `${duplicateField} already exists in your company.`,
      });
      continue;
    }

    // Check globally unique User account
    const existingUser = await User.findOne({ email });
    if (existingUser) {
      summary.failedCount++;
      summary.failed.push({
        rowNumber,
        data: row,
        error: `User account with email '${email}' already exists.`,
      });
      continue;
    }

    const consumesSeat = !['TERMINATED', 'RESIGNED'].includes(employmentStatus);
    if (consumesSeat && activeEmployeeCount >= company.maxEmployees) {
      summary.failedCount++;
      summary.failed.push({
        rowNumber,
        data: row,
        error: `Employee seat limit reached (${company.maxEmployees}). Upgrade your subscription to add more employees.`,
      });
      continue;
    }

    // 4. Create User & Employee atomically per row
    let newUser;
    let newEmployee;
    try {
      newUser = await User.create({
        firstName,
        lastName,
        email,
        role: 'EMPLOYEE',
        companyId,
        status: 'invited',
      });

      newEmployee = await Employee.create({
        companyId,
        userId: newUser._id,
        firstName,
        lastName,
        email,
        cnic,
        phone,
        employeeId,
        department,
        designation,
        dateOfJoining,
        employmentStatus,
      });

      await SalaryStructure.create({
        companyId,
        employeeId: newEmployee._id,
        effectiveFrom: dateOfJoining,
        basicPay: mongoose.Types.Decimal128.fromString(basicPay.toFixed(2)),
        allowances: [],
        createdBy: uploadedBy,
      });
      await issueInvite(newUser, { invitedBy: uploadedBy });

      if (consumesSeat) activeEmployeeCount++;

      // Record in local de-dup trackers
      seenCnicsInCsv.add(cnic);
      seenEmailsInCsv.add(email);
      seenEmpIdsInCsv.add(employeeId);

      summary.successfulCount++;
      summary.successful.push({
        rowNumber,
        employeeId: newEmployee.employeeId,
        email: newEmployee.email,
        name: `${newEmployee.firstName} ${newEmployee.lastName}`,
        department: newEmployee.department,
        designation: newEmployee.designation,
      });
    } catch (err) {
      if (newEmployee?._id) await Employee.findByIdAndDelete(newEmployee._id);
      if (newUser?._id) await User.findByIdAndDelete(newUser._id);
      summary.failedCount++;
      summary.failed.push({
        rowNumber,
        data: row,
        error: err.message || 'Database error during record insertion.',
      });
    }
  }

  return summary;
};