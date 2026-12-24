import PDFDocument from 'pdfkit';
import { Payslip } from '../models/payslip.model.js';
import { Employee } from '../models/employee.model.js';
import { ApiError } from '../utils/ApiError.js';
import { loadCompanyBrand } from './companyBrand.service.js';
import fs from 'fs';
import path from 'path';
import {
  generatePresignedDownloadUrl,
  hasS3Credentials,
  putObjectBuffer,
} from '../utils/s3.js';

const formatDecimal = (val) => {
  if (val === undefined || val === null || val === '') return '0.00';
  if (typeof val === 'object' && val.$numberDecimal) return parseFloat(val.$numberDecimal).toFixed(2);
  const amount = parseFloat(val.toString());
  return Number.isFinite(amount) ? amount.toFixed(2) : '0.00';
};

export class PayslipPdfService {
  static async buildPayslipPdfBuffer(payslip, employee, company) {
    const brand = await loadCompanyBrand(company);
    const currency = brand.currency || 'PKR';

    return new Promise((resolve, reject) => {
      const doc = new PDFDocument({ margin: 40, size: 'A4' });
      const buffers = [];

      doc.on('data', buffers.push.bind(buffers));
      doc.on('end', () => resolve(Buffer.concat(buffers)));
      doc.on('error', reject);

      let textX = 40;
      if (brand.logoBuffer) {
        try {
          doc.image(brand.logoBuffer, 40, 36, { fit: [48, 48] });
          textX = 98;
        } catch {
          textX = 40;
        }
      }

      doc.fillColor('#0B1220').font('Helvetica-Bold').fontSize(16).text(brand.name, textX, 38, { width: 400 });
      doc.fillColor('#475467').font('Helvetica').fontSize(9).text(
        payslip.payslipType === 'FINAL_SETTLEMENT' ? 'Final settlement payslip' : 'Salary slip',
        textX,
        doc.y + 2
      );
      if (brand.address) {
        doc.fontSize(8).text(brand.address, textX, doc.y + 1, { width: 400 });
      }

      const ruleY = Math.max(doc.y + 12, 92);
      doc.moveTo(40, ruleY).lineTo(555, ruleY).lineWidth(1.5).strokeColor('#1570EF').stroke();
      doc.y = ruleY + 14;

      doc.fillColor('#101828').fontSize(10).font('Helvetica').text(
        `Pay Period: ${payslip.period?.month || '--'}/${payslip.period?.year || '--'}`,
        { align: 'right' }
      );
      doc.moveDown(0.8);

      doc.fontSize(11).font('Helvetica-Bold').fillColor('#101828').text('EMPLOYEE DETAILS');
      doc.font('Helvetica').fontSize(9).fillColor('#101828');
      const empName = employee ? `${employee.firstName || ''} ${employee.lastName || ''}`.trim() : 'N/A';
      doc.text(`Name: ${empName}`);
      doc.text(`Employee ID: ${employee?.employeeId || '—'}`);
      if (employee?.designation) doc.text(`Designation: ${employee.designation}`);
      doc.text(`Status: ${payslip.status}`);
      doc.moveDown(1);

      doc.moveTo(40, doc.y).lineTo(555, doc.y).strokeColor('#E2E8F0').lineWidth(1).stroke();
      doc.moveDown(1);

      doc.font('Helvetica-Bold').fontSize(11).text('EARNINGS & DEDUCTIONS BREAKDOWN', 40, doc.y);
      doc.moveDown(0.5);

      const tableTop = doc.y;
      doc.font('Helvetica-Bold').fontSize(9);
      doc.text('Description', 40, tableTop);
      doc.text(`Amount (${currency})`, 400, tableTop, { width: 155, align: 'right' });

      doc.moveTo(40, tableTop + 14).lineTo(555, tableTop + 14).strokeColor('#CBD5E1').stroke();

      let currentY = tableTop + 20;

      const printRow = (label, value) => {
        doc.font('Helvetica').fontSize(9).fillColor('#101828').text(label, 40, currentY);
        doc.font('Courier-Bold').fontSize(9).text(formatDecimal(value), 400, currentY, { width: 155, align: 'right' });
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

      doc.moveTo(40, currentY + 4).lineTo(555, currentY + 4).strokeColor('#0F172A').stroke();
      currentY += 10;

      doc.font('Helvetica-Bold').fontSize(11).text('NET SALARY PAYABLE:', 40, currentY);
      doc.font('Courier-Bold').fontSize(12).text(
        `${currency} ${formatDecimal(payslip.netPay)}`,
        300,
        currentY,
        { width: 255, align: 'right' }
      );

      doc.font('Helvetica').fontSize(8).fillColor('#475467').text(
        `${brand.name}  ·  Confidential salary slip`,
        40,
        780,
        { width: 515, align: 'center' }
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
      const uploadsDir = path.resolve('public', 'temp', 'payslips');
      if (!fs.existsSync(uploadsDir)) {
        fs.mkdirSync(uploadsDir, { recursive: true });
      }
      const localFilePath = path.join(uploadsDir, `${payslip._id}.pdf`);
      fs.writeFileSync(localFilePath, pdfBuffer);
      pdfUrl = `/temp/payslips/${payslip._id}.pdf`;
    }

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
        bypassImmutability: true,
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

    await PayslipPdfService.generateAndUploadPayslip(payslipId, companyId);
    const refreshed = await Payslip.findOne({ _id: payslipId, companyId });
    payslip.pdfS3Key = refreshed?.pdfS3Key;
    payslip.pdfUrl = refreshed?.pdfUrl;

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
