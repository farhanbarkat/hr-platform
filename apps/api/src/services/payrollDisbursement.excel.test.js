import { describe, expect, test } from '@jest/globals';
import ExcelJS from 'exceljs';
import {
  applyExcelTextCell,
  buildDisbursementWorkbook,
  maskAccount,
  accountTitleMatchesName,
} from './payrollDisbursement.service.js';

describe('disbursement Excel TEXT cells', () => {
  test('applyExcelTextCell stores long IDs as text with @ format (no scientific notation)', async () => {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('Bank');
    const row = sheet.addRow(['placeholder', 'placeholder', 'placeholder']);
    const cnic = '3520212345671';
    const account = '01234567890123456789';
    const iban = 'PK36SCBL0000001123456702';

    applyExcelTextCell(row.getCell(1), cnic);
    applyExcelTextCell(row.getCell(2), account);
    applyExcelTextCell(row.getCell(3), iban);

    expect(row.getCell(1).value).toBe(cnic);
    expect(row.getCell(1).numFmt).toBe('@');
    expect(row.getCell(2).value).toBe(account);
    expect(row.getCell(2).numFmt).toBe('@');
    expect(row.getCell(3).value).toBe(iban);
    expect(row.getCell(3).numFmt).toBe('@');

    // Round-trip through xlsx buffer — values must remain full digit strings.
    const buffer = Buffer.from(await workbook.xlsx.writeBuffer());
    const loaded = new ExcelJS.Workbook();
    await loaded.xlsx.load(buffer);
    const loadedRow = loaded.getWorksheet('Bank').getRow(1);
    expect(String(loadedRow.getCell(1).value)).toBe(cnic);
    expect(String(loadedRow.getCell(2).value)).toBe(account);
    expect(String(loadedRow.getCell(3).value)).toBe(iban);
    expect(String(loadedRow.getCell(1).value)).not.toMatch(/e\+/i);
  });

  test('buildDisbursementWorkbook writes CNIC/account/IBAN as text on each method sheet', async () => {
    const run = { _id: '507f1f77bcf86cd799439011', period: { year: 2026, month: 4 } };
    const rows = [
      {
        employeeCode: 'E-1',
        employeeName: 'Ali Khan',
        cnic: '3520212345671',
        departmentName: 'Eng',
        bankName: 'HBL',
        accountTitle: 'Ali Khan',
        accountNumber: '01234567890123456789',
        iban: 'PK36SCBL0000001123456702',
        netPay: 55000.5,
        paymentMethod: 'BANK',
        status: 'APPROVED',
      },
      {
        employeeCode: 'E-2',
        employeeName: 'Cash Worker',
        cnic: '4220111122233',
        departmentName: 'Ops',
        bankName: '',
        accountTitle: '',
        accountNumber: '',
        iban: '',
        netPay: 20000,
        paymentMethod: 'CASH',
        status: 'APPROVED',
      },
      {
        employeeCode: 'E-3',
        employeeName: 'Cheque Person',
        cnic: '6110119988776',
        departmentName: 'Sales',
        bankName: 'MCB',
        accountTitle: 'Cheque Person',
        accountNumber: '998877665544',
        iban: '',
        netPay: 30000,
        paymentMethod: 'CHEQUE',
        status: 'APPROVED',
      },
    ];

    const { workbook, periodLabel } = buildDisbursementWorkbook({
      companyName: 'Acme Corp',
      run,
      rows,
      generatedBy: 'HR Admin',
      generatedAt: new Date('2026-04-30T10:00:00.000Z'),
    });

    expect(periodLabel).toBe('Apr2026');
    expect(workbook.getWorksheet('Bank')).toBeTruthy();
    expect(workbook.getWorksheet('Cash')).toBeTruthy();
    expect(workbook.getWorksheet('Cheque')).toBeTruthy();

    const bankSheet = workbook.getWorksheet('Bank');
    expect(bankSheet.getCell('A1').value).toContain('Acme Corp');
    expect(String(bankSheet.getCell('A3').value)).toContain(String(run._id));

    // Header is row 6; first data row is 7.
    const dataRow = bankSheet.getRow(7);
    expect(dataRow.getCell(3).numFmt).toBe('@');
    expect(dataRow.getCell(7).numFmt).toBe('@');
    expect(dataRow.getCell(8).numFmt).toBe('@');
    expect(String(dataRow.getCell(3).value)).toBe('3520212345671');
    expect(String(dataRow.getCell(7).value)).toBe('01234567890123456789');
    expect(String(dataRow.getCell(8).value)).toBe('PK36SCBL0000001123456702');
  });

  test('maskAccount and title match helpers', () => {
    expect(maskAccount('PK36SCBL0000001123456702')).toBe('****6702');
    expect(accountTitleMatchesName('Ali Khan', 'Ali', 'Khan')).toBe(true);
    expect(accountTitleMatchesName('Khan Ali', 'Ali', 'Khan')).toBe(true);
    expect(accountTitleMatchesName('Someone Else', 'Ali', 'Khan')).toBe(false);
  });
});
