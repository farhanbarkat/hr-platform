import PDFDocument from 'pdfkit';
import { Payslip } from '../models/payslip.model.js';
import { Employee } from '../models/employee.model.js';
import { ApiError } from '../utils/ApiError.js';
import fs from 'fs';
import path from 'path';
import {
  generatePresignedDownloadUrl,
  hasS3Credentials,
  putObjectBuffer,
} from '../utils/s3.js';

export class PayslipPdfService {
  static async buildPayslipPdfBuffer(payslip, employee, company) {
    return new Promise((resolve, reject) => {
      const doc = new PDFDocument({ margin: 40, size: 'A4' });
      const buffers = [];

      doc.on('data', buffers.push.bind(buffers));
      doc.on('end', () => resolve(Buffer.concat(buffers)));
      doc.on('error', reject);

      // Header Banner
      doc.fontSize(18).font('Helvetica-Bold').text(company?.name || 'CLOUDLOGIC TECHNOLOGIES', { align: 'center' });
      doc.fontSize(10).font('Helvetica').text(`Pay Period: ${payslip.period?.month || 8}/${payslip.period?.year || 2026}`, { align: 'center' });
      doc.moveDown(1.5);

      // Employee Info Grid
      doc.fontSize(11).font('Helvetica-Bold').text('EMPLOYEE DETAILS');
      doc.font('Helvetica').fontSize(9);
      const empName = employee ? `${employee.firstName || ''} ${employee.lastName || ''}`.trim() : 'N/A';
      doc.text(`Name: ${empName}`);
      doc.text(`Employee ID: ${employee?._id || payslip.employeeId}`);
      doc.text(`Status: ${payslip.status}`);
      doc.moveDown(1);

      doc.moveTo(40, doc.y).lineTo(555, doc.y).stroke('#E2E8F0');
      doc.moveDown(1);

      // Financials Breakdown Table
      doc.font('Helvetica-Bold').fontSize(11).text('EARNINGS & DEDUCTIONS BREAKDOWN', 40, doc.y);
      doc.moveDown(0.5);

      const tableTop = doc.y;
      doc.font('Helvetica-Bold').fontSize(9);
      doc.text('Description', 40, tableTop);
      doc.text('Amount (PKR)', 430, tableTop, { align: 'right' });

      doc.moveTo(40, tableTop + 14).lineTo(555, tableTop + 14).stroke('#CBD5E1');

      let currentY = tableTop + 20;

      const formatDecimal = (val) => {
        if (!val) return '0.00';
        if (typeof val === 'object' && val.$numberDecimal) return parseFloat(val.$numberDecimal).toFixed(2);
        return parseFloat(val.toString()).toFixed(2);
      };

      const printRow = (label, value) => {
        doc.font('Helvetica').fontSize(9).text(label, 40, currentY);
        // Design System Monospace typography for numeric values (IBM Plex Mono / Courier)
        doc.font('Courier-Bold').fontSize(9).text(formatDecimal(value), 430, currentY, { align: 'right' });
        currentY += 16;
      };

      printRow('Basic Salary', payslip.earnings?.basicSalary);
      printRow('Allowances', payslip.earnings?.allowances);
      printRow('Overtime Pay', payslip.earnings?.overtimePay);
      printRow('Gross Earnings', payslip.earnings?.grossPay);
      printRow('Days employed', payslip.payableDays);
      printRow('Days present', payslip.attendanceSummary?.presentDays);
      printRow('Days absent', payslip.attendanceSummary?.absentDays);
      printRow('Late Deductions', payslip.deductions?.lateDeductions);
      printRow('Absent day deductions', payslip.deductions?.absenceDeductions);
      printRow('Unpaid Leave Deductions', payslip.deductions?.unpaidLeaveDeductions);
      printRow('Tax Deductions', payslip.deductions?.taxPlaceholder);
      printRow('Loan EMI', payslip.deductions?.loanEmiPlaceholder);
      printRow('Expense reimbursement', payslip.expenseReimbursement);
      printRow('Total Deductions', payslip.deductions?.totalDeductions);

      doc.moveTo(40, currentY + 4).lineTo(555, currentY + 4).stroke('#0F172A');
      currentY += 10;

      // Net Pay
      doc.font('Helvetica-Bold').fontSize(11).text('NET SALARY PAYABLE:', 40, currentY);
      doc.font('Courier-Bold').fontSize(12).text(
        `PKR ${formatDecimal(payslip.netPay)}`,
        350,
        currentY,
        { align: 'right' }
      );

      doc.end();
    });
  }

  static async generateAndUploadPayslip(payslipId, companyId) {
    const payslip = await Payslip.findOne({ _id: payslipId, companyId })
      .populate('employeeId')
      .populate('companyId');

    if (!payslip) throw new ApiError(404, 'Payslip not found');

    const pdfBuffer = await this.buildPayslipPdfBuffer(
      payslip,
      payslip.employeeId,
      payslip.companyId
    );

    const s3Key = `payslips/${payslip.companyId?._id || payslip.companyId}/${payslip._id}.pdf`;

    let pdfUrl = '';
    if (hasS3Credentials) {
      const uploaded = await putObjectBuffer(s3Key, pdfBuffer, 'application/pdf');
      pdfUrl = uploaded.s3Url;
    } else {
      // Local fallback storage for development environment
      const uploadsDir = path.resolve('public', 'temp', 'payslips');
      if (!fs.existsSync(uploadsDir)) {
        fs.mkdirSync(uploadsDir, { recursive: true });
      }
      const localFilePath = path.join(uploadsDir, `${payslip._id}.pdf`);
      fs.writeFileSync(localFilePath, pdfBuffer);
      pdfUrl = `/temp/payslips/${payslip._id}.pdf`;
    }

    // Atomic update targeting only whitelisted PDF fields with clean bypass option
    const updatedPayslip = await Payslip.findByIdAndUpdate(
      payslipId,
      {
        $set: {
          pdfS3Key: s3Key,
          pdfUrl: pdfUrl,
          pdfGeneratedAt: new Date(),
        },
      },
      { 
        new: true, 
        bypassImmutability: true // High-priority system bypass context passed here
      }
    );

    return updatedPayslip;
  }

  static async getDownloadUrl(payslipId, user, companyId) {
    const payslip = await Payslip.findOne({ _id: payslipId, companyId });
    if (!payslip) throw new ApiError(404, 'Payslip not found');

    let ownerEmployeeId = user.employeeId;
    if (!ownerEmployeeId && user._id) {
      const owner = await Employee.findOne({
        companyId,
        $or: [{ userId: user._id }, { email: user.email ? String(user.email).toLowerCase() : '' }],
      }).select('_id');
      ownerEmployeeId = owner?._id;
    }
    const slipEmployeeId = payslip.employeeId?._id || payslip.employeeId;
    const isOwner = ownerEmployeeId && slipEmployeeId && slipEmployeeId.toString() === ownerEmployeeId.toString();
    const isHrOrAdmin = ['COMPANY_ADMIN', 'HR', 'SUPER_ADMIN', 'ADMIN'].includes(user.role);

    if (!isOwner && !isHrOrAdmin) {
      throw new ApiError(403, 'Forbidden: You can only download your own payslip.');
    }

    if (!payslip.pdfS3Key || !payslip.pdfUrl) {
      await PayslipPdfService.generateAndUploadPayslip(payslipId, companyId);
      const refreshed = await Payslip.findOne({ _id: payslipId, companyId });
      payslip.pdfS3Key = refreshed?.pdfS3Key;
      payslip.pdfUrl = refreshed?.pdfUrl;
    }

    if (hasS3Credentials && payslip.pdfS3Key) {
      const presignedUrl = await generatePresignedDownloadUrl(payslip.pdfS3Key, 300, `payslip-${payslipId}.pdf`);
      return { downloadUrl: presignedUrl, s3Key: payslip.pdfS3Key };
    }

    return {
      downloadUrl: payslip.pdfUrl || `/temp/payslips/${payslipId}.pdf`,
      s3Key: payslip.pdfS3Key,
    };
  }
}