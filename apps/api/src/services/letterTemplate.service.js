import mongoose from 'mongoose';
import PDFDocument from 'pdfkit';
import { LetterTemplate } from '../models/letterTemplate.model.js';
import { Company } from '../models/company.model.js';
import { Employee } from '../models/employee.model.js';
import '../models/department.model.js';
import {
  TEMPLATE_TYPES,
  ALLOWED_PLACEHOLDERS,
  SYSTEM_DEFAULT_TEMPLATES,
} from '../constants/letterTemplate.constants.js';
import { ApiError } from '../utils/ApiError.js';
import { loadCompanyBrand } from './companyBrand.service.js';
import fs from 'fs';
import path from 'path';

const escapeHtml = (value) =>
  String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

const decodeEntities = (value) =>
  String(value || '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'");

export const htmlToLetterBlocks = (html) => {
  const text = decodeEntities(
    String(html || '')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(p|h[1-6]|div|li|tr)>/gi, '\n')
      .replace(/<li[^>]*>/gi, '• ')
      .replace(/<[^>]+>/g, '')
  );
  return text
    .split(/\n+/)
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
};

const formatLetterDate = (value) => {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
};

const renderLetterPdfBuffer = ({ title, companyName, companyAddress, logoBuffer, blocks }) =>
  new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 48 });
    const chunks = [];
    doc.on('data', (chunk) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const pageWidth = doc.page.width;
    let textX = 48;
    if (logoBuffer) {
      try {
        doc.image(logoBuffer, 48, 40, { fit: [52, 52] });
        textX = 112;
      } catch {
        textX = 48;
      }
    }

    doc.fillColor('#0B1220').font('Helvetica-Bold').fontSize(18).text(companyName, textX, 44, {
      width: pageWidth - textX - 48,
    });
    if (companyAddress) {
      doc.fillColor('#475467').font('Helvetica').fontSize(9).text(companyAddress, textX, doc.y + 3, {
        width: pageWidth - textX - 48,
      });
    }

    const ruleY = Math.max(doc.y + 14, 104);
    doc.moveTo(48, ruleY).lineTo(pageWidth - 48, ruleY).lineWidth(1.5).strokeColor('#1570EF').stroke();
    doc.y = ruleY + 18;

    doc.fillColor('#101828').font('Helvetica-Bold').fontSize(13).text(title, 48, doc.y, {
      width: pageWidth - 96,
    });
    doc.moveDown(0.8);

    const writeBlock = (block) => {
      if (doc.y > doc.page.height - 72) doc.addPage();
      doc.fillColor('#101828').font('Helvetica').fontSize(11).text(block, 48, doc.y, {
        width: pageWidth - 96,
        align: 'left',
        lineGap: 3,
      });
      doc.moveDown(0.55);
    };
    (blocks.length ? blocks : ['']).forEach(writeBlock);

    const footerY = doc.page.height - 36;
    doc.fontSize(8).fillColor('#475467').font('Helvetica').text(
      `${companyName}  ·  Official correspondence`,
      48,
      footerY,
      { width: pageWidth - 96, align: 'center' }
    );
    doc.end();
  });

export class LetterTemplateService {
  /**
   * Validate HTML content against allowed placeholder tags for given template type
   */
  static validatePlaceholders(templateType, bodyContent) {
    if (!TEMPLATE_TYPES.includes(templateType)) {
      throw new ApiError(400, `Invalid template type: ${templateType}`);
    }

    const allowed = ALLOWED_PLACEHOLDERS[templateType] || [];
    const placeholderRegex = /{{\s*([a-zA-Z0-9_]+)\s*}}/g;
    const foundTags = new Set();
    let match;

    while ((match = placeholderRegex.exec(bodyContent)) !== null) {
      foundTags.add(match[1]);
    }

    const invalidTags = Array.from(foundTags).filter((tag) => !allowed.includes(tag));

    if (invalidTags.length > 0) {
      throw new ApiError(
        400,
        `Invalid placeholder tag(s) detected: ${invalidTags.map((t) => `{{${t}}}`).join(', ')}. Allowed tags for ${templateType}: ${allowed.map((t) => `{{${t}}}`).join(', ')}`
      );
    }

    return { isValid: true, tags: Array.from(foundTags) };
  }

  /**
   * Fetch company template or fall back to system default
   */
  static async getEffectiveTemplate(companyId, templateType) {
    if (!TEMPLATE_TYPES.includes(templateType)) {
      throw new ApiError(400, `Unsupported template type: ${templateType}`);
    }

    const customTemplate = await LetterTemplate.findOne({ companyId, templateType });

    if (customTemplate) {
      return {
        isCustomized: true,
        template: customTemplate,
        allowedPlaceholders: ALLOWED_PLACEHOLDERS[templateType],
      };
    }

    const defaultTmpl = SYSTEM_DEFAULT_TEMPLATES[templateType];
    return {
      isCustomized: false,
      template: {
        companyId,
        templateType,
        title: defaultTmpl.title,
        bodyContent: defaultTmpl.bodyContent,
        isDefault: true,
      },
      allowedPlaceholders: ALLOWED_PLACEHOLDERS[templateType],
    };
  }

  /**
   * Replace placeholders in template with actual dataContext
   */
  static compileTemplate(bodyContent, dataContext) {
    return bodyContent.replace(/{{\s*([a-zA-Z0-9_]+)\s*}}/g, (match, key) => {
      return dataContext[key] !== undefined && dataContext[key] !== null
        ? String(dataContext[key])
        : '';
    });
  }

  static async employeeLetterContext(companyId, employeeId) {
    if (!employeeId || employeeId === 'PREVIEW_EMP' || !mongoose.Types.ObjectId.isValid(employeeId)) {
      return {};
    }
    const employee = await Employee.findOne({ _id: employeeId, companyId })
      .populate('departmentId', 'name')
      .populate('managerId', 'firstName lastName')
      .populate('reportingManagerId', 'firstName lastName')
      .lean();
    if (!employee) return {};
    const manager = employee.reportingManagerId || employee.managerId;
    const managerName = manager ? `${manager.firstName || ''} ${manager.lastName || ''}`.trim() : '';
    return {
      employeeName: `${employee.firstName || ''} ${employee.lastName || ''}`.trim(),
      employeeCode: employee.employeeId || '',
      designation: employee.designation || '',
      department: employee.departmentId?.name || '',
      joiningDate: formatLetterDate(employee.joiningDate || employee.dateOfJoining),
      reportingManager: managerName,
    };
  }

  /**
   * Shared entry point: compile the letter, write a branded PDF, and keep HTML for in-app use.
   */
  static async generateLetterPdf({
    templateType,
    companyId,
    dataContext = {},
    employeeId = null,
    generatedBy = null,
    bodyContent = null,
    title = null,
  }) {
    const { template } = await this.getEffectiveTemplate(companyId, templateType);
    const sourceBody = String(bodyContent || template.bodyContent || '');
    if (bodyContent) this.validatePlaceholders(templateType, sourceBody);

    const company = await Company.findById(companyId);
    const brand = await loadCompanyBrand(company);
    const employeeContext = await this.employeeLetterContext(companyId, employeeId);

    const enrichedContext = {
      ...employeeContext,
      ...dataContext,
      companyName: brand.name,
      companyAddress: brand.address || dataContext.companyAddress || '',
      currentDate: new Date().toLocaleDateString('en-US', {
        year: 'numeric',
        month: 'long',
        day: 'numeric',
      }),
    };
    if (!enrichedContext.lastWorkingDate && dataContext.relievingDate) {
      enrichedContext.lastWorkingDate = dataContext.relievingDate;
    }

    const compiledHtml = this.compileTemplate(sourceBody, enrichedContext);
    const letterTitle = String(title || template.title || 'Official letter').trim();
    const logoMime = brand.logoBuffer?.[0] === 0xff ? 'image/jpeg' : 'image/png';
    const logoMarkup = brand.logoBuffer
      ? `<img src="data:${logoMime};base64,${brand.logoBuffer.toString('base64')}" alt="" style="height:52px;width:52px;object-fit:contain;" />`
      : /^https?:\/\//i.test(String(brand.logoUrl || ''))
        ? `<img src="${escapeHtml(brand.logoUrl)}" alt="" style="height:52px;width:52px;object-fit:contain;" />`
        : '';

    const fullHtmlDocument = `
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="utf-8">
        <title>${escapeHtml(letterTitle)}</title>
        <style>
          body { font-family: 'Helvetica Neue', Arial, sans-serif; padding: 40px; color: #101828; line-height: 1.6; }
          .letterhead { display: flex; align-items: center; gap: 14px; border-bottom: 2px solid #1570EF; padding-bottom: 14px; margin-bottom: 24px; }
          .company { font-size: 22px; font-weight: 700; color: #0B1220; }
          .address { font-size: 12px; color: #475467; margin-top: 2px; }
          h2 { color: #101828; margin: 0 0 16px; }
          p { margin: 12px 0; }
          strong { color: #101828; }
          .footer { margin-top: 40px; font-size: 12px; color: #475467; border-top: 1px solid #E4E7EC; padding-top: 12px; }
        </style>
      </head>
      <body>
        <div class="letterhead">
          ${logoMarkup}
          <div>
            <div class="company">${escapeHtml(brand.name)}</div>
            ${brand.address ? `<div class="address">${escapeHtml(brand.address)}</div>` : ''}
          </div>
        </div>
        ${compiledHtml}
        <div class="footer">${escapeHtml(brand.name)} · Official correspondence</div>
      </body>
      </html>
    `;

    const pdfBuffer = await renderLetterPdfBuffer({
      title: letterTitle,
      companyName: brand.name,
      companyAddress: brand.address,
      logoBuffer: brand.logoBuffer,
      blocks: htmlToLetterBlocks(compiledHtml),
    });

    let fileUrl = '';
    try {
      const lettersDir = path.join(process.cwd(), 'public', 'letters', String(companyId));
      if (!fs.existsSync(lettersDir)) {
        fs.mkdirSync(lettersDir, { recursive: true });
      }
      const fileName = `${templateType}_${employeeId || 'doc'}_${Date.now()}.pdf`;
      const localFilePath = path.join(lettersDir, fileName);
      fs.writeFileSync(localFilePath, pdfBuffer);
      fileUrl = `/letters/${companyId}/${fileName}`;
    } catch (err) {
      throw new ApiError(500, `Failed to store the letter PDF: ${err.message}`);
    }

    return {
      success: true,
      templateType,
      title: letterTitle,
      html: fullHtmlDocument,
      fileUrl,
      generatedAt: new Date(),
      generatedBy,
    };
  }
}
