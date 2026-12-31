import { useState, useEffect, useCallback, useRef } from 'react';
import { apiClient } from '../../lib/apiClient.js';
import { brandSrc } from '../../lib/brandSrc.js';
import { useAuth } from '../../context/AuthContext.jsx';
import WorksiteMapPicker from './WorksiteMapPicker.jsx';
import SearchableSelect from '../../components/SearchableSelect.jsx';
import CompanyPoliciesPanel from './CompanyPoliciesPanel.jsx';

const PREVIEW_SAMPLES = {
  offerLetter: {
    employeeName: 'Ayesha Khan',
    designation: 'Operations Lead',
    department: 'Operations',
    joiningDate: 'January 5, 2027',
    ctc: 'PKR 1,800,000',
    reportingManager: 'Omar Siddiqui',
    workLocation: 'Head office',
  },
  promotionLetter: {
    employeeName: 'Ayesha Khan',
    currentDesignation: 'Operations Specialist',
    newDesignation: 'Operations Lead',
    department: 'Operations',
    effectiveDate: 'January 5, 2027',
    newCtc: 'PKR 1,800,000',
  },
  resignationAcceptance: {
    employeeName: 'Ayesha Khan',
    designation: 'Operations Lead',
    department: 'Operations',
    resignationDate: 'December 1, 2026',
    lastWorkingDate: 'December 31, 2026',
  },
  relievingLetter: {
    employeeName: 'Ayesha Khan',
    employeeCode: 'EMP-1042',
    designation: 'Operations Lead',
    department: 'Operations',
    joiningDate: 'March 12, 2022',
    lastWorkingDate: 'December 31, 2026',
  },
  experienceLetter: {
    employeeName: 'Ayesha Khan',
    employeeCode: 'EMP-1042',
    designation: 'Operations Lead',
    department: 'Operations',
    joiningDate: 'March 12, 2022',
    lastWorkingDate: 'December 31, 2026',
  },
  warningLetter: {
    employeeName: 'Ayesha Khan',
    designation: 'Operations Lead',
    department: 'Operations',
    incidentDetails: 'Repeated late arrival without notice',
    correctiveAction: 'Arrive on time and notify the manager before a late start',
    issueDate: 'December 25, 2026',
  },
};

export default function OrganizationSettings() {
  const { user, refreshUser } = useAuth();
  const role = String(user?.role || '').toUpperCase();
  const isHrViewer = role === 'HR';
  const companyName = user?.company?.name || user?.companyName || 'Company';
  const companyId = user?.companyId || user?.company?._id;
  const companyLogo = brandSrc(user?.company?.logo || '', companyId);
  const [logoUploading, setLogoUploading] = useState(false);
  const [activeTab, setActiveTab] = useState(isHrViewer ? 'policies' : 'templates'); // 'templates' | 'tax' | 'hours' | 'policies' | 'announcements' | 'location'
  const [loading, setLoading] = useState(false);
  const [actionLoading, setActionLoading] = useState(false);
  const [actionStatus, setActionStatus] = useState('');
  const [actionError, setActionError] = useState('');

  // -------------------------------------------------------------
  // TAB 1: WORD-STYLE DOCUMENT EDITOR STATE
  // -------------------------------------------------------------
  const [templates, setTemplates] = useState([]);
  const [selectedType, setSelectedType] = useState('offerLetter');
  const [activeTemplate, setActiveTemplate] = useState(null);
  const [templateTitle, setTemplateTitle] = useState('');
  
  // Word Canvas Ref
  const editorRef = useRef(null);

  // -------------------------------------------------------------
  // TAB 2: TAX SLABS STATE
  // -------------------------------------------------------------
  const [slabs, setSlabs] = useState([]);
  const [countryCode] = useState('PK');
  const [taxYear, setTaxYear] = useState('2026-2027');
  const [sampleSalary, setSampleSalary] = useState(250000);
  const [simulationResult, setSimulationResult] = useState(null);
  const [simulating, setSimulating] = useState(false);

  // -------------------------------------------------------------
  // TAB 3: OPERATING PARAMETERS
  // -------------------------------------------------------------
  const [operatingParams, setOperatingParams] = useState({
    workingHoursStart: '09:00',
    workingHoursEnd: '18:00',
    gracePeriodMinutes: 15,
    annualQuota: 14,
    casualQuota: 10,
    sickQuota: 8,
    currency: 'PKR',
    timezone: 'Asia/Karachi',
    allowUnpaidNegativeBalance: true,
    salaryCalculationBasis: 'CALENDAR_DAYS',
    weeklyOffDays: [0],
    holidays: [],
    missingAttendancePolicy: 'warn',
    unpaidLeaveFineType: 'PER_DAY_SALARY',
    unpaidLeaveFixedFine: 0,
    requireStaffTwoFactor: false,
  });
  const [originalTimezone, setOriginalTimezone] = useState('Asia/Karachi');

  // -------------------------------------------------------------
  // TAB 4: ANNOUNCEMENTS
  // -------------------------------------------------------------
  const [announcements, setAnnouncements] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [announcementForm, setAnnouncementForm] = useState({
    title: '',
    targetAudience: 'all',
    targetDepartmentId: '',
    body: '',
  });

  const [worksiteSettings, setWorksiteSettings] = useState({
    address: '',
    latitude: '',
    longitude: '',
    allowedRadiusMeters: 150,
    redisQueuePrefix: 'hr-platform:attendance',
    worksites: [],
    officeConfigured: false,
  });

  // 1. Load Letter Templates
  const loadTemplates = useCallback(async () => {
    try {
      setLoading(true);
      const res = await apiClient.get('/letter-templates');
      if (!res?.data) throw new Error('Access denied or data unavailable');
      const list = res.data?.data?.templates || res.data?.data || [];
      setTemplates(Array.isArray(list) ? list : []);

      const current = (Array.isArray(list) ? list : []).find((t) => t.templateType === selectedType) || list[0];
      if (current) {
        setActiveTemplate(current);
        setSelectedType(current.templateType);
        setTemplateTitle(current.title || '');
        if (editorRef.current) {
          editorRef.current.innerHTML = current.bodyContent || '';
        }
      }
    } catch (err) {
      console.error('Letter templates could not be loaded. Refresh the page and try again.', err);
    } finally {
      setLoading(false);
    }
  }, [selectedType]);

  // Sync editor content whenever active template changes
  useEffect(() => {
    if (editorRef.current && activeTemplate) {
      editorRef.current.innerHTML = activeTemplate.bodyContent || '';
    }
  }, [activeTemplate]);

  // 2. Load Tax Slabs
  const loadTaxSlabs = useCallback(async () => {
    try {
      setLoading(true);
      const res = await apiClient.get(`/tax-slabs?country=${countryCode}&all=false`);
      if (!res?.data) {
        throw new Error('Access denied or data unavailable');
      }
      if (!res?.data) throw new Error('Access denied or data unavailable');
      const payload = res.data?.data;
      if (payload?.slabs && payload.slabs.length > 0) {
        const activeSlabDoc = payload.slabs[0];
        setTaxYear(activeSlabDoc.taxYear || '2026-2027');
        const sorted = (activeSlabDoc.slabs || []).map((s) => ({
          minIncome: s.minIncome || 0,
          maxIncome: s.maxIncome !== undefined && s.maxIncome !== null ? s.maxIncome : '',
          baseTax: s.fixedAmount ?? s.baseTax ?? s.fixedTax ?? 0,
          rate: s.rate !== undefined ? s.rate : 0,
        }));
        setSlabs(sorted);
      } else {
        setSlabs([]);
      }
    } catch (err) {
      console.error('Tax slabs could not be loaded. Refresh the page and try again.', err);
    } finally {
      setLoading(false);
    }
  }, [countryCode]);

  const applyCompanyOperatingParams = useCallback((company = {}) => {
    const settings = company.settings || {};
    const attendance = settings.attendance || {};
    const workingHours = settings.workingHours || {};
    const policy = company.activePolicy || {};
    const policyAttendance = policy.attendance || {};
    const buckets = Array.isArray(policy.leaveBuckets) ? policy.leaveBuckets : [];
    const quota = (code, fallback) => {
      const match = buckets.find((bucket) => String(bucket.code || '').toUpperCase() === code);
      return match?.annualQuota ?? fallback;
    };
    const timezone = company.defaultTimezone || 'Asia/Karachi';

    setOperatingParams((prev) => ({
      ...prev,
      workingHoursStart: workingHours.start || attendance.shiftStart || prev.workingHoursStart,
      workingHoursEnd: workingHours.end || attendance.shiftEnd || prev.workingHoursEnd,
      gracePeriodMinutes: policyAttendance.graceMinutes ?? prev.gracePeriodMinutes,
      annualQuota: quota('ANNUAL', prev.annualQuota),
      casualQuota: quota('CASUAL', prev.casualQuota),
      sickQuota: quota('SICK', prev.sickQuota),
      salaryCalculationBasis: policy.payrollPolicy?.prorationBasis === 'WORKING_DAYS'
        ? 'WORKING_DAYS'
        : (policy.payrollPolicy?.prorationBasis === 'CALENDAR' ? 'CALENDAR_DAYS' : prev.salaryCalculationBasis),
      weeklyOffDays: settings.weeklyOffDays || prev.weeklyOffDays,
      holidays: (settings.holidays || []).map((date) => String(date).slice(0, 10)),
      missingAttendancePolicy: settings.missingAttendancePolicy || 'warn',
      unpaidLeaveFineType: settings.unpaidLeaveFineType || prev.unpaidLeaveFineType,
      unpaidLeaveFixedFine: settings.unpaidLeaveFixedFine ?? prev.unpaidLeaveFixedFine,
      allowUnpaidNegativeBalance: settings.allowUnpaidNegativeBalance ?? prev.allowUnpaidNegativeBalance,
      requireStaffTwoFactor: Boolean(settings.requireStaffTwoFactor),
      currency: company.currency || prev.currency,
      timezone,
    }));
    setOriginalTimezone(timezone);
  }, []);

  // 3. Load Operating Parameters
  const loadOperatingParams = useCallback(async () => {
    try {
      const res = await apiClient.get('/companies/me');
      applyCompanyOperatingParams(res.data?.data || res.data || {});
    } catch (err) {
      setActionError(err.response?.data?.message || 'Company settings could not be loaded. Refresh the page and try again.');
    }
  }, [applyCompanyOperatingParams]);

  // 4. Load Announcements
  const loadAnnouncements = useCallback(async () => {
    try {
      setLoading(true);
      const [annRes, deptRes] = await Promise.allSettled([
        apiClient.get('/announcements'),
        apiClient.get('/departments'),
      ]);

      if (annRes.status === 'fulfilled') {
        const list = annRes.value.data?.data || [];
        setAnnouncements(Array.isArray(list) ? list : []);
      }

      if (deptRes.status === 'fulfilled') {
        const depts = deptRes.value.data?.data || [];
        setDepartments(Array.isArray(depts) ? depts : []);
      }
    } catch (err) {
      console.error('Announcements feed could not be loaded. Refresh the page and try again.', err);
    } finally {
      setLoading(false);
    }
  }, []);

  const loadWorksiteSettings = useCallback(async () => {
    try {
      setLoading(true);
      const res = await apiClient.get('/companies/me');
      if (!res?.data?.data) {
        throw new Error('Access denied or data unavailable');
      }
      const company = res.data.data;
      const latitude = company.worksiteLocation?.latitude;
      const longitude = company.worksiteLocation?.longitude;
      const officeConfigured = latitude !== null && latitude !== undefined && latitude !== ''
        && longitude !== null && longitude !== undefined && longitude !== ''
        && Number.isFinite(Number(latitude)) && Number.isFinite(Number(longitude));
      setWorksiteSettings({
        address: company.worksiteLocation?.address || company.officialAddress || '',
        latitude: officeConfigured ? Number(latitude) : '',
        longitude: officeConfigured ? Number(longitude) : '',
        allowedRadiusMeters: company.allowedRadiusMeters ?? 150,
        redisQueuePrefix: company.settings?.attendance?.redisQueuePrefix || 'hr-platform:attendance',
        worksites: Array.isArray(company.worksites) ? company.worksites : [],
        officeConfigured,
      });
    } catch (err) {
      setActionError(err.response?.data?.message || 'Worksite settings could not be loaded. Refresh the page and try again.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isHrViewer) setActiveTab('policies');
  }, [isHrViewer]);

  useEffect(() => {
    setActionError('');
    setActionStatus('');
    if (activeTab === 'templates') loadTemplates();
    if (activeTab === 'tax') loadTaxSlabs();
    if (activeTab === 'hours') loadOperatingParams();
    if (activeTab === 'announcements') loadAnnouncements();
    if (activeTab === 'location') loadWorksiteSettings();
  }, [activeTab, loadTemplates, loadTaxSlabs, loadOperatingParams, loadAnnouncements, loadWorksiteSettings]);

  // -------------------------------------------------------------
  // WORD-STYLE RICH TEXT COMMAND DISPATCHER
  // -------------------------------------------------------------
  const executeCommand = (command, value = null) => {
    if (!editorRef.current) return;
    editorRef.current.focus();
    document.execCommand(command, false, value);
  };

  const handleInsertVariable = (tag) => {
    if (!editorRef.current) return;
    editorRef.current.focus();
    const tagHtml = `<span contenteditable="false" style="background-color: #EFF4FF; color: #1570EF; border: 1px solid #E4E7EC; padding: 2px 6px; border-radius: 4px; font-family: monospace; font-size: 12px; font-weight: 600; display: inline-block; margin: 0 2px;">{{${tag}}}</span>&nbsp;`;
    document.execCommand('insertHTML', false, tagHtml);
  };

  const handleInsertTable = () => {
    const tableHtml = `
      <table style="width: 100%; border-collapse: collapse; margin: 12px 0; font-size: 13px;">
        <thead>
          <tr style="background-color: #F8FAFC; border-bottom: 2px solid #E4E7EC;">
            <th style="border: 1px solid #E4E7EC; padding: 8px; text-align: left;">Item / Description</th>
            <th style="border: 1px solid #E4E7EC; padding: 8px; text-align: right;">Details / Value</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td style="border: 1px solid #E4E7EC; padding: 8px;">Base Compensation</td>
            <td style="border: 1px solid #E4E7EC; padding: 8px; text-align: right;">{{basicSalary}}</td>
          </tr>
          <tr>
            <td style="border: 1px solid #E4E7EC; padding: 8px;">Effective Appointment</td>
            <td style="border: 1px solid #E4E7EC; padding: 8px; text-align: right;">{{effectiveDate}}</td>
          </tr>
        </tbody>
      </table><p><br></p>
    `;
    executeCommand('insertHTML', tableHtml);
  };

  const handleSelectTemplateType = (typeKey) => {
    setSelectedType(typeKey);
    const found = templates.find((t) => t.templateType === typeKey);
    if (found) {
      setActiveTemplate(found);
      setTemplateTitle(found.title || '');
      if (editorRef.current) {
        editorRef.current.innerHTML = found.bodyContent || '';
      }
    }
  };

  const handleSaveTemplate = async () => {
    try {
      setActionLoading(true);
      const finalHtml = editorRef.current ? editorRef.current.innerHTML : '';
      
      await apiClient.put(`/letter-templates/${selectedType}`, {
        title: templateTitle || activeTemplate?.title || selectedType,
        bodyContent: finalHtml,
      });
      setActionStatus('The letter template was saved.');
      loadTemplates();
    } catch (err) {
      setActionError(err.response?.data?.message || 'Template could not be saved. Check the details and try again.');
    } finally {
      setActionLoading(false);
    }
  };

  const handleResetTemplate = async () => {
    if (!window.confirm(`Reset ${selectedType} back to system default layout?`)) return;
    try {
      setActionLoading(true);
      const res = await apiClient.delete(`/letter-templates/${selectedType}`);
      if (!res?.data) throw new Error('Access denied or data unavailable');
      const def = res.data?.data;
      if (def && editorRef.current) {
        editorRef.current.innerHTML = def.bodyContent || '';
        setTemplateTitle(def.title || '');
      }
      setActionStatus('Template reset to system default.');
      loadTemplates();
    } catch (err) {
      setActionError(err.response?.data?.message || 'The letter template could not be reset. Try again.');
    } finally {
      setActionLoading(false);
    }
  };

  const handlePreviewPdf = async () => {
    try {
      setActionLoading(true);
      const res = await apiClient.post(`/letter-templates/${selectedType}/preview`, {
        title: templateTitle || activeTemplate?.title,
        bodyContent: editorRef.current?.innerHTML || activeTemplate?.bodyContent || '',
        sampleData: PREVIEW_SAMPLES[selectedType] || {},
      });
      if (!res?.data) throw new Error('Access denied or data unavailable');
      const fileUrl = res.data?.data?.fileUrl || res.data?.data?.url;
      if (fileUrl) window.open(brandSrc(fileUrl), '_blank', 'noopener,noreferrer');
      else setActionError('The letter PDF was not returned.');
    } catch (err) {
      setActionError(err.response?.data?.message || 'The letter preview could not be opened. Save the template and try again.');
    } finally {
      setActionLoading(false);
    }
  };

  // Tax Slabs Handlers
  const handleSyncTaxTables = async () => {
    try {
      setActionLoading(true);
      const res = await apiClient.post('/tax-slabs/apply-preset', { country: countryCode, force: true });
      if (!res?.data) throw new Error('Access denied or data unavailable');
      setActionStatus(res.data?.message || 'Tax tables synchronized from official FBR presets.');
      await loadTaxSlabs();
    } catch (err) {
      setActionError(err.response?.data?.message || 'Tax tables could not be synced. Try again.');
    } finally {
      setActionLoading(false);
    }
  };

  const handleSaveSlabs = async () => {
    try {
      setActionLoading(true);
      await apiClient.post('/tax-slabs', {
        country: countryCode.toUpperCase(),
        taxYear: taxYear,
        frequency: 'ANNUAL',
        slabs: slabs.map((s) => ({
          minIncome: Number(s.minIncome),
          maxIncome: s.maxIncome !== '' ? Number(s.maxIncome) : null,
          baseTax: Number(s.baseTax || 0),
          fixedAmount: Number(s.baseTax || 0),
          rate: Number(s.rate || 0),
        })),
        isActive: true,
      });
      setActionStatus('Tax slabs were saved. Future payroll will use these rates.');
      loadTaxSlabs();
    } catch (err) {
      setActionError(err.response?.data?.message || 'Tax slabs could not be saved. Check the details and try again.');
    } finally {
      setActionLoading(false);
    }
  };

  const handleRunSimulation = async () => {
    try {
      setSimulating(true);
      const res = await apiClient.post('/tax-slabs/simulate', {
        monthlyGross: Number(sampleSalary),
        country: countryCode,
        taxYear: taxYear,
      });
      if (!res?.data) throw new Error('Access denied or data unavailable');
      setSimulationResult(res.data?.data || null);
    } catch (err) {
      alert(err.response?.data?.message || 'The tax simulation could not run. Save the slabs and try again.');
    } finally {
      setSimulating(false);
    }
  };

  // Operating Hours Handler
  const handleSaveOperatingParameters = async () => {
    try {
      setActionLoading(true);
      setActionStatus('');
      setActionError('');
      const [startHour, startMinute] = operatingParams.workingHoursStart.split(':').map(Number);
      const [endHour, endMinute] = operatingParams.workingHoursEnd.split(':').map(Number);
      let standardShiftMinutes = (endHour * 60 + endMinute) - (startHour * 60 + startMinute);
      if (standardShiftMinutes <= 0) standardShiftMinutes += 24 * 60;

      const res = await apiClient.put('/companies/settings', {
        currency: operatingParams.currency,
        defaultTimezone: operatingParams.timezone,
        settings: {
          workingHours: {
            start: operatingParams.workingHoursStart,
            end: operatingParams.workingHoursEnd,
          },
          attendance: {
            shiftStart: operatingParams.workingHoursStart,
            shiftEnd: operatingParams.workingHoursEnd,
            standardShiftMinutes,
          },
          weeklyOffDays: operatingParams.weeklyOffDays,
          holidays: operatingParams.holidays,
          missingAttendancePolicy: operatingParams.missingAttendancePolicy,
          unpaidLeaveFineType: operatingParams.unpaidLeaveFineType,
          unpaidLeaveFixedFine: Number(operatingParams.unpaidLeaveFixedFine),
          allowUnpaidNegativeBalance: Boolean(operatingParams.allowUnpaidNegativeBalance),
          requireStaffTwoFactor: Boolean(operatingParams.requireStaffTwoFactor),
        },
      });
      applyCompanyOperatingParams(res.data?.data || res.data || {});
      setOriginalTimezone(operatingParams.timezone);
      setActionStatus('Company attendance and weekly-off settings were saved.');
    } catch (err) {
      setActionError(err.response?.data?.message || 'Operating parameters could not be updated. Check the details and try again.');
    } finally {
      setActionLoading(false);
    }
  };

  const uploadCompanyLogo = async (file) => {
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 2 * 1024 * 1024) {
      setActionError('Logo must be a PNG, JPEG or WebP image up to 2 MB.');
      return;
    }
    try {
      setLogoUploading(true);
      setActionError('');
      const form = new FormData();
      form.append('logo', file);
      await apiClient.post('/company/setup/logo', form);
      await refreshUser();
      setActionStatus('Company logo updated.');
    } catch (err) {
      setActionError(err.response?.data?.message || 'The logo could not be uploaded. Use a PNG or JPG and try again.');
    } finally {
      setLogoUploading(false);
    }
  };

  const handleSaveWorksiteSettings = async (event) => {
    event?.preventDefault();
    const latitude = worksiteSettings.latitude === '' ? NaN : Number(worksiteSettings.latitude);
    const longitude = worksiteSettings.longitude === '' ? NaN : Number(worksiteSettings.longitude);
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
      setActionError('Pin the office on the map before saving. Attendance cannot use a blank location.');
      return;
    }
    if (!worksiteSettings.address.trim()) {
      setActionError('Office address is required before saving the worksite.');
      return;
    }
    for (const site of worksiteSettings.worksites || []) {
      const siteLat = site.latitude === '' || site.latitude == null ? NaN : Number(site.latitude);
      const siteLng = site.longitude === '' || site.longitude == null ? NaN : Number(site.longitude);
      if (!String(site.name || '').trim() || !Number.isFinite(siteLat) || !Number.isFinite(siteLng)) {
        setActionError('Each extra office needs a name and its own map pin before saving.');
        return;
      }
    }
    try {
      setActionLoading(true);
      setActionError('');
      setActionStatus('');
      await apiClient.put('/companies/settings', {
        worksiteLocation: {
          address: worksiteSettings.address.trim(),
          latitude,
          longitude,
        },
        allowedRadiusMeters: Number(worksiteSettings.allowedRadiusMeters),
        worksites: worksiteSettings.worksites,
        settings: {
          attendance: {
            redisQueuePrefix: worksiteSettings.redisQueuePrefix.trim(),
          },
        },
      });
      setActionStatus('Office location and punch radius were saved.');
      await loadWorksiteSettings();
    } catch (err) {
      setActionError(err.response?.data?.message || 'Worksite settings could not be updated. Check the details and try again.');
    } finally {
      setActionLoading(false);
    }
  };

  // Announcements Handlers
  const handlePublishAnnouncement = async (e) => {
    e.preventDefault();
    if (!announcementForm.title.trim() || !announcementForm.body.trim()) {
      setActionError('Announcement Title and Message Body are required.');
      return;
    }

    try {
      setActionLoading(true);
      setActionError('');
      setActionStatus('');

      await apiClient.post('/announcements', {
        title: announcementForm.title.trim(),
        body: announcementForm.body.trim(),
        targetAudience: announcementForm.targetAudience,
        targetDepartmentId: announcementForm.targetAudience === 'department' ? announcementForm.targetDepartmentId : undefined,
        priority: 'urgent',
      });

      setAnnouncementForm({
        title: '',
        targetAudience: 'all',
        targetDepartmentId: '',
        body: '',
      });
      setActionStatus('Announcement published and notification dispatched.');
      loadAnnouncements();
    } catch (err) {
      setActionError(err.response?.data?.message || 'The announcement could not be published. Check the title and message, then try again.');
    } finally {
      setActionLoading(false);
    }
  };

  const handleArchiveAnnouncement = async (id) => {
    try {
      setActionLoading(true);
      await apiClient.patch(`/announcements/${id}/archive`);
      loadAnnouncements();
    } catch {
      try {
        await apiClient.delete(`/announcements/${id}`);
        loadAnnouncements();
      } catch (archiveErr) {
        alert(archiveErr.response?.data?.message || 'The announcement could not be archived. Try again.');
      }
    } finally {
      setActionLoading(false);
    }
  };

  const categoryMenu = [
    { key: 'offerLetter', label: 'Offer Letter', status: 'ACTIVE' },
    { key: 'promotionLetter', label: 'Promotion Letter', status: 'Custom' },
    { key: 'resignationAcceptance', label: 'Resignation Acceptance', status: 'Default' },
    { key: 'relievingLetter', label: 'Relieving Letter', status: 'ACTIVE' },
    { key: 'experienceLetter', label: 'Experience Letter', status: 'Default' },
    { key: 'warningLetter', label: 'Warning Letter', status: 'Custom' },
  ];

  const allowedTags = activeTemplate?.allowedPlaceholders || [
    'employeeName',
    'designation',
    'newDesignation',
    'effectiveDate',
    'companyName',
    'lastWorkingDate',
    'basicSalary',
  ];

  return (
    <div className="space-y-4 max-w-[1440px] mx-auto select-none font-sans text-[#101828] pb-20">
      
      {/* Top Banner Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 bg-white p-4 px-6 rounded-lg border border-[#E4E7EC] shadow-xs">
        <div>
          <span className="text-[10px] font-mono text-[#1570EF] tracking-wider uppercase font-semibold">
            ORGANIZATION ARCHITECTURE // TENANT POLICY & DOCUMENTS
          </span>
          <h1 className="text-lg font-bold text-[#101828] mt-0.5">
            Organization Policies & Document Configuration
          </h1>
          <p className="text-[11px] text-[#475467]">
            Design word-processed dynamic PDF letterheads, statutory tax slabs, working hours, and broadcast updates.
          </p>
        </div>

        <div className="flex items-center gap-2.5 font-mono text-xs">
          {!isHrViewer && (
          <a
            href="/onboarding"
            className="px-3 py-1.5 rounded border border-[#1570EF] text-[#1570EF] font-bold hover:bg-[#F0F7FF]"
            title="Edit company identity, schedule, departments, designations, salary types and pay components"
          >
            Edit setup basics
          </a>
          )}
          <button
            onClick={() => {
              if (activeTab === 'templates') loadTemplates();
              if (activeTab === 'tax') loadTaxSlabs();
              if (activeTab === 'hours') loadOperatingParams();
              if (activeTab === 'announcements') loadAnnouncements();
              if (activeTab === 'location') loadWorksiteSettings();
            }}
            className="px-3.5 py-1.5 bg-[#F8FAFC] hover:bg-[#F2F4F7] border border-[#E4E7EC] rounded text-[#475467] flex items-center gap-1.5 cursor-pointer transition-all"
          >
            <span>↺</span>
            <span>Discard Changes</span>
          </button>
          {!isHrViewer && (
          <button
            onClick={() => {
              if (activeTab === 'templates') handleSaveTemplate();
              if (activeTab === 'tax') handleSaveSlabs();
              if (activeTab === 'hours') handleSaveOperatingParameters();
              if (activeTab === 'location') handleSaveWorksiteSettings();
            }}
            disabled={actionLoading}
            className="px-4 py-1.5 bg-[#1570EF] hover:bg-[#175CD3] text-white rounded font-semibold flex items-center gap-1.5 cursor-pointer shadow-xs transition-all disabled:opacity-50"
          >
            <span>💾</span>
            <span>Save All Policies</span>
          </button>
          )}
        </div>
      </div>

      {/* Global Status Alerts */}
      {actionError && (
        <div className="p-3 bg-[#F7D4D6] border border-[#F7D4D6] text-[#EE0000] rounded font-mono text-xs">
          ⚠️ {actionError}
        </div>
      )}
      {actionStatus && (
        <div className="p-3 bg-[#EFF4FF] border border-[#EFF4FF] text-[#1570EF] rounded font-mono text-xs">
          ✓ {actionStatus}
        </div>
      )}

      {/* Main Tabs Navigation */}
      <div className="flex items-center gap-6 border-b border-[#E4E7EC] px-1 text-xs font-mono">
        {!isHrViewer && (
        <>
        <button
          onClick={() => setActiveTab('templates')}
          className={`pb-2.5 flex items-center gap-2 cursor-pointer transition-all ${
            activeTab === 'templates'
              ? 'border-b-2 border-[#1570EF] text-[#101828] font-bold'
              : 'text-[#475467] hover:text-[#101828]'
          }`}
        >
          <span>📄</span>
          <span>Microsoft Word-Style Letter Designer</span>
        </button>

        <button
          onClick={() => setActiveTab('tax')}
          className={`pb-2.5 flex items-center gap-2 cursor-pointer transition-all ${
            activeTab === 'tax'
              ? 'border-b-2 border-[#1570EF] text-[#101828] font-bold'
              : 'text-[#475467] hover:text-[#101828]'
          }`}
        >
          <span>⚖️</span>
          <span>Income Tax Slabs & Presets</span>
        </button>

        <button
          onClick={() => {
            setActiveTab('hours');
            loadOperatingParams();
          }}
          className={`pb-2.5 flex items-center gap-2 cursor-pointer transition-all ${
            activeTab === 'hours'
              ? 'border-b-2 border-[#1570EF] text-[#101828] font-bold'
              : 'text-[#475467] hover:text-[#101828]'
          }`}
        >
          <span>⏱️</span>
          <span>Working Hours</span>
        </button>

        <button
          onClick={() => setActiveTab('announcements')}
          className={`pb-2.5 flex items-center gap-2 cursor-pointer transition-all ${
            activeTab === 'announcements'
              ? 'border-b-2 border-[#1570EF] text-[#101828] font-bold'
              : 'text-[#475467] hover:text-[#101828]'
          }`}
        >
          <span>📢</span>
          <span>Broadcast Announcements Feed</span>
        </button>

        <button
          onClick={() => setActiveTab('location')}
          className={`pb-2.5 flex items-center gap-2 cursor-pointer transition-all ${
            activeTab === 'location'
              ? 'border-b-2 border-[#1570EF] text-[#101828] font-bold'
              : 'text-[#475467] hover:text-[#101828]'
          }`}
        >
          <span>⌖</span>
          <span>Worksite &amp; Geofence Location</span>
        </button>
        </>
        )}

        <button
          onClick={() => setActiveTab('policies')}
          className={`pb-2.5 flex items-center gap-2 cursor-pointer transition-all ${
            activeTab === 'policies'
              ? 'border-b-2 border-[#1570EF] text-[#101828] font-bold'
              : 'text-[#475467] hover:text-[#101828]'
          }`}
        >
          <span>Policies</span>
        </button>
      </div>

      {!isHrViewer && activeTab === 'location' && (
        <form onSubmit={handleSaveWorksiteSettings} className="bg-white rounded-lg border border-[#E4E7EC] p-6 space-y-6 shadow-xs">
          <div className="space-y-1 border-b border-[#F2F4F7] pb-3">
            <div className="flex items-center gap-2 text-sm font-bold text-[#101828]">
              <span className="w-5 h-5 rounded-full bg-[#EFF4FF] border border-[#EFF4FF] text-[#1570EF] flex items-center justify-center text-xs">
                ⌖
              </span>
              <h2>Worksite &amp; Geofence Location</h2>
            </div>
            <p className="text-[11px] text-[#475467]">
              Configure the office coordinates used for GPS attendance validation and the queue namespace used by attendance workers.
            </p>
            {!worksiteSettings.officeConfigured && (
              <p className="text-[11px] font-semibold text-amber-800">
                Office location is not saved yet. The map is only a starting view until you click a pin and save.
              </p>
            )}
          </div>

          {loading ? (
            <div className="py-10 text-center text-[#475467] font-mono text-xs">
              Loading company worksite settings...
            </div>
          ) : (
            <>
              <div className="space-y-1.5">
                <label htmlFor="worksite-address" className="text-[10px] font-mono uppercase text-[#475467] font-bold block">
                  OFFICE BUILDING / LOCATION NAME
                </label>
                <input
                  id="worksite-address"
                  type="text"
                  required
                  value={worksiteSettings.address}
                  onChange={(e) => setWorksiteSettings({ ...worksiteSettings, address: e.target.value })}
                  placeholder="Main Office HQ, 12th Floor, Lahore"
                  className="w-full bg-[#F8FAFC] border border-[#E4E7EC] rounded px-3 py-2 text-xs text-[#101828] outline-none focus:border-[#1570EF]"
                />
              </div>

              <div className="space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <span className="text-[10px] font-mono uppercase text-[#475467] font-bold block">OFFICE MAP LOCATION</span>
                    <p className="text-[10.5px] text-[#475467]">The marker and boundary update as you choose a location or radius.</p>
                  </div>
                  <span className="text-[10px] font-mono text-[#1570EF] whitespace-nowrap">OpenStreetMap</span>
                </div>
                <WorksiteMapPicker
                  idPrefix="primary-worksite"
                  latitude={worksiteSettings.latitude}
                  longitude={worksiteSettings.longitude}
                  radius={worksiteSettings.allowedRadiusMeters}
                  onChange={([latitude, longitude]) => setWorksiteSettings({ ...worksiteSettings, latitude, longitude })}
                />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                <div className="space-y-1.5">
                  <label htmlFor="worksite-latitude" className="text-[10px] font-mono uppercase text-[#475467] font-bold block">
                    SELECTED LATITUDE
                  </label>
                  <input
                    id="worksite-latitude"
                    type="text"
                    readOnly
                    value={worksiteSettings.latitude === '' || worksiteSettings.latitude === null ? 'Not set' : Number(worksiteSettings.latitude).toFixed(6)}
                    className="w-full bg-[#F2F4F7] border border-[#E4E7EC] rounded px-3 py-2 text-xs font-mono text-[#475467] outline-none"
                  />
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="worksite-longitude" className="text-[10px] font-mono uppercase text-[#475467] font-bold block">
                    SELECTED LONGITUDE
                  </label>
                  <input
                    id="worksite-longitude"
                    type="text"
                    readOnly
                    value={worksiteSettings.longitude === '' || worksiteSettings.longitude === null ? 'Not set' : Number(worksiteSettings.longitude).toFixed(6)}
                    className="w-full bg-[#F2F4F7] border border-[#E4E7EC] rounded px-3 py-2 text-xs font-mono text-[#475467] outline-none"
                  />
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="allowed-radius" className="text-[10px] font-mono uppercase text-[#475467] font-bold block">
                    ALLOWED GEOFENCE RADIUS
                  </label>
                  <div className="flex items-center gap-3">
                    <input
                      id="allowed-radius"
                      type="number"
                      required
                      min="1"
                      max="100000"
                      value={worksiteSettings.allowedRadiusMeters}
                      onChange={(e) => setWorksiteSettings({ ...worksiteSettings, allowedRadiusMeters: e.target.value })}
                      className="w-full bg-[#F8FAFC] border border-[#E4E7EC] rounded px-3 py-2 text-xs font-mono text-[#101828] outline-none focus:border-[#1570EF]"
                    />
                    <span className="text-xs font-mono text-[#475467] whitespace-nowrap">Meters</span>
                  </div>
                </div>
              </div>

              <div className="space-y-3 rounded border border-[#E4E7EC] p-3">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-mono font-bold uppercase text-[#475467]">Additional offices</span>
                  <button
                    type="button"
                    onClick={() => setWorksiteSettings({
                      ...worksiteSettings,
                      worksites: [...(worksiteSettings.worksites || []), { name: '', address: '', latitude: '', longitude: '', allowedRadiusMeters: 150 }],
                    })}
                    className="text-[10px] font-bold text-[#1570EF]"
                  >
                    Add office
                  </button>
                </div>
                {(worksiteSettings.worksites || []).map((site, index) => (
                  <div key={site._id || index} className="space-y-2 rounded border border-[#E4E7EC] p-3">
                    <div className="grid gap-2 md:grid-cols-2">
                      <input value={site.name} placeholder="Office name" onChange={(e) => {
                        const worksites = [...worksiteSettings.worksites];
                        worksites[index] = { ...site, name: e.target.value };
                        setWorksiteSettings({ ...worksiteSettings, worksites });
                      }} className="rounded border border-[#E4E7EC] px-3 py-2 text-xs" />
                      <input value={site.address || ''} placeholder="Address" onChange={(e) => {
                        const worksites = [...worksiteSettings.worksites];
                        worksites[index] = { ...site, address: e.target.value };
                        setWorksiteSettings({ ...worksiteSettings, worksites });
                      }} className="rounded border border-[#E4E7EC] px-3 py-2 text-xs" />
                    </div>
                    <WorksiteMapPicker
                      idPrefix={`extra-worksite-${site._id || index}`}
                      latitude={site.latitude}
                      longitude={site.longitude}
                      radius={site.allowedRadiusMeters || 150}
                      onChange={([latitude, longitude]) => {
                        const worksites = [...worksiteSettings.worksites];
                        worksites[index] = { ...site, latitude, longitude };
                        setWorksiteSettings({ ...worksiteSettings, worksites });
                      }}
                    />
                    <div className="flex items-center gap-3">
                      <input
                        type="number"
                        min="1"
                        max="100000"
                        value={site.allowedRadiusMeters || 150}
                        onChange={(e) => {
                          const worksites = [...worksiteSettings.worksites];
                          worksites[index] = { ...site, allowedRadiusMeters: Number(e.target.value) };
                          setWorksiteSettings({ ...worksiteSettings, worksites });
                        }}
                        className="w-full rounded border border-[#E4E7EC] px-3 py-2 text-xs font-mono"
                      />
                      <span className="whitespace-nowrap text-xs text-[#475467]">Meters</span>
                      <button
                        type="button"
                        onClick={() => setWorksiteSettings({
                          ...worksiteSettings,
                          worksites: worksiteSettings.worksites.filter((_, siteIndex) => siteIndex !== index),
                        })}
                        className="whitespace-nowrap text-[10px] font-bold text-[#EE0000]"
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              <div className="space-y-1.5">
                <label htmlFor="redis-queue-prefix" className="text-[10px] font-mono uppercase text-[#475467] font-bold block">
                  ATTENDANCE REDIS / QUEUE IDENTIFIER
                </label>
                <input
                  id="redis-queue-prefix"
                  type="text"
                  required
                  maxLength="100"
                  pattern="[a-zA-Z0-9:_-]+"
                  value={worksiteSettings.redisQueuePrefix}
                  onChange={(e) => setWorksiteSettings({ ...worksiteSettings, redisQueuePrefix: e.target.value })}
                  placeholder="hr-platform:attendance"
                  className="w-full bg-[#F8FAFC] border border-[#E4E7EC] rounded px-3 py-2 text-xs font-mono text-[#101828] outline-none focus:border-[#1570EF]"
                />
                <p className="text-[10.5px] text-[#475467]">Use letters, numbers, colon, underscore, or hyphen only.</p>
              </div>

              <div className="flex justify-end pt-2">
                <button
                  type="submit"
                  disabled={actionLoading}
                  className="px-5 py-2 bg-[#1570EF] hover:bg-[#175CD3] text-white rounded font-mono font-semibold text-xs flex items-center gap-2 cursor-pointer shadow-xs transition-all disabled:opacity-50"
                >
                  <span>💾</span>
                  <span>{actionLoading ? 'Saving...' : 'Save Worksite Settings'}</span>
                </button>
              </div>
            </>
          )}
        </form>
      )}

      {/* ============================================================= */}
      {/* TAB 1: MICROSOFT WORD-STYLE LETTER TEMPLATES DESIGNER         */}
      {/* ============================================================= */}
      {!isHrViewer && activeTab === 'templates' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          
          {/* Left Categories Menu */}
          <div className="lg:col-span-3 bg-white rounded-lg border border-[#E4E7EC] p-4 space-y-4 shadow-xs">
            <div className="text-[10px] font-mono uppercase tracking-wider text-[#475467] font-bold px-1">
              DOCUMENT CATEGORIES
            </div>
            <div className="space-y-1">
              {categoryMenu.map((item) => {
                const isSelected = selectedType === item.key;
                return (
                  <button
                    key={item.key}
                    onClick={() => handleSelectTemplateType(item.key)}
                    className={`w-full text-left p-2.5 px-3 rounded flex items-center justify-between transition-all cursor-pointer text-xs ${
                      isSelected ? 'bg-[#101828] text-white font-medium shadow-xs' : 'hover:bg-[#F8FAFC] text-[#101828]'
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <span>📄</span>
                      <span className="truncate">{item.label}</span>
                    </div>
                    <span
                      className={`text-[8.5px] font-mono px-1.5 py-0.2 rounded uppercase border ${
                        isSelected
                          ? 'bg-[#1570EF] text-white border-[#1570EF]'
                          : item.status === 'ACTIVE'
                          ? 'bg-[#EFF4FF] text-[#1570EF] border-[#EFF4FF]'
                          : 'bg-[#F8FAFC] text-[#475467] border-[#E4E7EC]'
                      }`}
                    >
                      {item.status}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Variable Tags List */}
            <div className="pt-2 border-t border-[#E4E7EC] space-y-2">
              <span className="text-[10px] font-mono font-bold uppercase text-[#475467] block">
                INSERT MERGE VARIABLES
              </span>
              <p className="text-[10.5px] text-[#475467] leading-tight">
                Click any tag to inject dynamic employee data directly into your document canvas:
              </p>
              <div className="flex flex-wrap gap-1">
                {allowedTags.map((tag) => (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => handleInsertVariable(tag)}
                    className="px-2 py-1 bg-[#EFF4FF] hover:bg-[#F2F4F7] border border-[#E4E7EC] rounded text-[#1570EF] font-mono text-[10px] font-semibold cursor-pointer transition-all active:scale-95"
                  >
                    +{tag}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Right Word Document Studio */}
          <div className="lg:col-span-9 bg-[#F2F4F7] p-4 md:p-6 rounded-lg border border-[#E4E7EC] shadow-inner space-y-3">
            
            {/* Microsoft Word Top Ribbon Controls */}
            <div className="bg-white border border-[#E4E7EC] rounded-lg p-2.5 shadow-xs space-y-2">
              
              {/* Top Row: Font Family, Size, Style & Alignment */}
              <div className="flex flex-wrap items-center gap-1.5 text-xs select-none">
                
                {/* Font Selector */}
                <SearchableSelect
                  onChange={(e) => executeCommand('fontName', e.target.value)}
                  className="px-2 py-1 bg-[#F8FAFC] border border-[#E4E7EC] rounded text-xs text-[#101828] cursor-pointer outline-none font-sans"
                >
                  <option value="Calibri">Calibri (Body)</option>
                  <option value="Arial">Arial</option>
                  <option value="Times New Roman">Times New Roman</option>
                  <option value="Georgia">Georgia</option>
                  <option value="Courier New">Courier New (Mono)</option>
                </SearchableSelect>

                {/* Font Size */}
                <SearchableSelect
                  onChange={(e) => executeCommand('fontSize', e.target.value)}
                  className="px-2 py-1 bg-[#F8FAFC] border border-[#E4E7EC] rounded text-xs text-[#101828] cursor-pointer outline-none"
                >
                  <option value="3">11 pt (Normal)</option>
                  <option value="2">9 pt (Small)</option>
                  <option value="4">14 pt (Subheading)</option>
                  <option value="5">18 pt (Heading)</option>
                  <option value="6">24 pt (Title)</option>
                </SearchableSelect>

                <span className="w-px h-5 bg-[#E4E7EC] mx-1"></span>

                {/* Bold, Italic, Underline, Strikethrough */}
                <button
                  type="button"
                  title="Bold"
                  onClick={() => executeCommand('bold')}
                  className="w-7 h-7 flex items-center justify-center bg-[#F8FAFC] hover:bg-[#F2F4F7] border border-[#E4E7EC] rounded font-bold text-sm text-[#101828] cursor-pointer"
                >
                  B
                </button>
                <button
                  type="button"
                  title="Italic"
                  onClick={() => executeCommand('italic')}
                  className="w-7 h-7 flex items-center justify-center bg-[#F8FAFC] hover:bg-[#F2F4F7] border border-[#E4E7EC] rounded italic font-serif text-sm text-[#101828] cursor-pointer"
                >
                  I
                </button>
                <button
                  type="button"
                  title="Underline"
                  onClick={() => executeCommand('underline')}
                  className="w-7 h-7 flex items-center justify-center bg-[#F8FAFC] hover:bg-[#F2F4F7] border border-[#E4E7EC] rounded underline text-sm text-[#101828] cursor-pointer"
                >
                  U
                </button>
                <button
                  type="button"
                  title="Strikethrough"
                  onClick={() => executeCommand('strikeThrough')}
                  className="w-7 h-7 flex items-center justify-center bg-[#F8FAFC] hover:bg-[#F2F4F7] border border-[#E4E7EC] rounded line-through text-sm text-[#101828] cursor-pointer"
                >
                  S
                </button>

                <span className="w-px h-5 bg-[#E4E7EC] mx-1"></span>

                {/* Alignment */}
                <button
                  type="button"
                  title="Align Left"
                  onClick={() => executeCommand('justifyLeft')}
                  className="w-7 h-7 flex items-center justify-center bg-[#F8FAFC] hover:bg-[#F2F4F7] border border-[#E4E7EC] rounded text-xs text-[#101828] cursor-pointer"
                >
                  ⫷
                </button>
                <button
                  type="button"
                  title="Align Center"
                  onClick={() => executeCommand('justifyCenter')}
                  className="w-7 h-7 flex items-center justify-center bg-[#F8FAFC] hover:bg-[#F2F4F7] border border-[#E4E7EC] rounded text-xs text-[#101828] cursor-pointer"
                >
                  ≡
                </button>
                <button
                  type="button"
                  title="Align Right"
                  onClick={() => executeCommand('justifyRight')}
                  className="w-7 h-7 flex items-center justify-center bg-[#F8FAFC] hover:bg-[#F2F4F7] border border-[#E4E7EC] rounded text-xs text-[#101828] cursor-pointer"
                >
                  ⫸
                </button>
                <button
                  type="button"
                  title="Justify"
                  onClick={() => executeCommand('justifyFull')}
                  className="w-7 h-7 flex items-center justify-center bg-[#F8FAFC] hover:bg-[#F2F4F7] border border-[#E4E7EC] rounded text-xs text-[#101828] cursor-pointer"
                >
                  ☰
                </button>

                <span className="w-px h-5 bg-[#E4E7EC] mx-1"></span>

                {/* Lists & Indent */}
                <button
                  type="button"
                  title="Bulleted List"
                  onClick={() => executeCommand('insertUnorderedList')}
                  className="w-7 h-7 flex items-center justify-center bg-[#F8FAFC] hover:bg-[#F2F4F7] border border-[#E4E7EC] rounded text-xs text-[#101828] cursor-pointer"
                >
                  •≡
                </button>
                <button
                  type="button"
                  title="Numbered List"
                  onClick={() => executeCommand('insertOrderedList')}
                  className="w-7 h-7 flex items-center justify-center bg-[#F8FAFC] hover:bg-[#F2F4F7] border border-[#E4E7EC] rounded text-xs text-[#101828] cursor-pointer"
                >
                  1≡
                </button>
                <button
                  type="button"
                  title="Indent"
                  onClick={() => executeCommand('indent')}
                  className="w-7 h-7 flex items-center justify-center bg-[#F8FAFC] hover:bg-[#F2F4F7] border border-[#E4E7EC] rounded text-xs text-[#101828] cursor-pointer"
                >
                  ⇥
                </button>
                <button
                  type="button"
                  title="Outdent"
                  onClick={() => executeCommand('outdent')}
                  className="w-7 h-7 flex items-center justify-center bg-[#F8FAFC] hover:bg-[#F2F4F7] border border-[#E4E7EC] rounded text-xs text-[#101828] cursor-pointer"
                >
                  ⇤
                </button>

                <span className="w-px h-5 bg-[#E4E7EC] mx-1"></span>

                {/* Colors: Text & Highlight */}
                <div className="flex items-center gap-1" title="Font Color">
                  <span className="text-[10px] font-bold text-[#101828]">A</span>
                  <input
                    type="color"
                    defaultValue="#101828"
                    onChange={(e) => executeCommand('foreColor', e.target.value)}
                    className="w-6 h-6 border-0 bg-transparent cursor-pointer"
                  />
                </div>

                <div className="flex items-center gap-1" title="Highlight Marker">
                  <span className="text-[10px] font-bold text-[#1570EF]">🖌</span>
                  <input
                    type="color"
                    defaultValue="#FFEFCF"
                    onChange={(e) => executeCommand('hiliteColor', e.target.value)}
                    className="w-6 h-6 border-0 bg-transparent cursor-pointer"
                  />
                </div>

                <span className="w-px h-5 bg-[#E4E7EC] mx-1"></span>

                {/* Insert Components */}
                <button
                  type="button"
                  onClick={handleInsertTable}
                  className="px-2 py-1 bg-[#F8FAFC] hover:bg-[#F2F4F7] border border-[#E4E7EC] rounded text-[10.5px] font-medium text-[#101828] cursor-pointer flex items-center gap-1"
                >
                  <span>▦</span>
                  <span>Table</span>
                </button>
                <button
                  type="button"
                  onClick={() => executeCommand('insertHorizontalRule')}
                  className="px-2 py-1 bg-[#F8FAFC] hover:bg-[#F2F4F7] border border-[#E4E7EC] rounded text-[10.5px] font-medium text-[#101828] cursor-pointer"
                >
                  ― Line
                </button>
              </div>

            </div>

            {/* Simulated Microsoft Word A4 Page Sheet */}
            <div className="max-w-[850px] mx-auto bg-white min-h-[650px] rounded shadow-md border border-[#E4E7EC] p-8 md:p-12 transition-all">
              
              {/* Formal Letterhead Top Header */}
              <div className="border-b-2 border-[#1570EF] pb-3 mb-6 flex justify-between items-end gap-4">
                <div className="flex items-center gap-3">
                  {companyLogo ? (
                    <img src={companyLogo} alt="" className="h-12 w-12 rounded border border-[#E4E7EC] bg-white object-contain" />
                  ) : null}
                  <label className="text-[10px] font-mono text-[#1570EF]">
                    {logoUploading ? 'Uploading logo...' : 'Replace logo'}
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      className="sr-only"
                      disabled={logoUploading}
                      onChange={(event) => uploadCompanyLogo(event.target.files?.[0])}
                    />
                  </label>
                  <div>
                    <h2 className="text-xl font-serif font-bold text-[#101828] tracking-tight">
                      {companyName}
                    </h2>
                    <span className="text-[10px] font-mono text-[#475467] uppercase tracking-wider">
                      {activeTemplate?.title || selectedType}
                    </span>
                  </div>
                </div>
                <div className="text-right text-[10px] font-mono text-[#475467]">
                  <div>Date: {new Date().toLocaleDateString()}</div>
                  <div className="text-[#1570EF] font-semibold">Official letter</div>
                </div>
              </div>

              {/* The Actual Word Canvas */}
              <div
                ref={editorRef}
                contentEditable
                suppressContentEditableWarning
                className="outline-none min-h-[450px] text-sm text-[#101828] font-sans leading-relaxed select-text space-y-3"
                style={{ wordBreak: 'break-word' }}
              />

              {/* Formal Letterhead Bottom Footer */}
              <div className="border-t border-[#E4E7EC] pt-4 mt-8 flex justify-between items-center text-[10px] font-mono text-[#475467]">
                <span>{companyName} · Official correspondence</span>
                <span>Page 1 of 1</span>
              </div>
            </div>

            {/* Bottom Actions Bar */}
            <div className="flex items-center justify-between pt-2">
              <button
                onClick={handleResetTemplate}
                disabled={actionLoading}
                className="text-xs font-mono text-[#475467] hover:text-[#EE0000] cursor-pointer"
              >
                ↺ Reset to System Default Layout
              </button>

              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={handlePreviewPdf}
                  disabled={actionLoading}
                  className="px-4 py-2 bg-white hover:bg-[#F8FAFC] border border-[#E4E7EC] rounded text-xs font-mono font-medium text-[#101828] flex items-center gap-1.5 cursor-pointer shadow-xs transition-all disabled:opacity-50"
                >
                  <span>👁</span>
                  <span>Preview letter PDF</span>
                </button>
                <button
                  type="button"
                  onClick={handleSaveTemplate}
                  disabled={actionLoading}
                  className="px-5 py-2 bg-[#1570EF] hover:bg-[#175CD3] text-white rounded text-xs font-mono font-bold flex items-center gap-1.5 cursor-pointer shadow-xs transition-all disabled:opacity-50"
                >
                  <span>💾</span>
                  <span>Save Document</span>
                </button>
              </div>
            </div>

          </div>

        </div>
      )}

      {/* ============================================================= */}
      {/* TAB 2: INCOME TAX SLABS & PRESETS                             */}
      {/* ============================================================= */}
      {!isHrViewer && activeTab === 'tax' && (
        <div className="space-y-4">
          <div className="bg-[#101828] rounded-lg border border-[#101828] p-5 text-white flex flex-col md:flex-row md:items-center justify-between gap-4 shadow-sm">
            <div className="flex items-start gap-4">
              <div className="w-10 h-10 rounded bg-[#F5A623]/20 border border-[#F5A623]/40 flex items-center justify-center text-[#F5A623] text-lg shrink-0">
                ⚑
              </div>
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <span className="text-[10px] font-mono tracking-widest text-[#667085] uppercase font-bold">
                    ACTIVE TAX JURISDICTION
                  </span>
                  <span className="px-1.5 py-0.2 bg-[#F5A623]/25 text-[#1570EF] border border-[#F5A623]/40 text-[9px] font-mono rounded-[2px] uppercase">
                    AUTO-INITIALIZED
                  </span>
                </div>
                <h2 className="text-sm md:text-base font-bold text-white tracking-wide">
                  Pakistan FBR Salary Tax Slabs (Fiscal Year {taxYear})
                </h2>
                <p className="text-[11px] text-[#667085] max-w-2xl leading-relaxed">
                  Brackets apply progressive slab methodology automatically during monthly payroll executions.
                </p>
              </div>
            </div>

            <button
              disabled={actionLoading}
              onClick={handleSyncTaxTables}
              className="px-4 py-2 bg-[#101828] hover:bg-[#101828] border border-[#101828] text-white rounded text-xs font-mono font-medium flex items-center gap-2 cursor-pointer transition-all disabled:opacity-50"
            >
              <span>↺</span>
              <span>{actionLoading ? 'Syncing...' : 'Sync Tax Tables'}</span>
            </button>
          </div>

          <div className="bg-white rounded-lg border border-[#E4E7EC] p-5 space-y-4 shadow-xs">
            <div className="flex items-center justify-between pb-3 border-b border-[#F2F4F7]">
              <div className="flex items-center gap-2">
                <span className="text-[#1570EF] text-base">▤</span>
                <h3 className="text-sm font-bold text-[#101828]">Progressive Tax Brackets & Rates</h3>
              </div>
              <div className="flex items-center gap-2 font-mono text-xs">
                <button
                  type="button"
                  onClick={() => {
                    const last = slabs[slabs.length - 1];
                    const newMin = last && last.maxIncome ? Number(last.maxIncome) + 1 : 0;
                    setSlabs([...slabs, { minIncome: newMin, maxIncome: '', baseTax: 0, rate: 0 }]);
                  }}
                  className="px-3.5 py-1.5 bg-[#1570EF] hover:bg-[#175CD3] text-white rounded font-semibold flex items-center gap-1.5 cursor-pointer shadow-xs transition-all"
                >
                  <span>+</span>
                  <span>Add Bracket</span>
                </button>
                <button
                  type="button"
                  disabled={actionLoading}
                  onClick={handleSaveSlabs}
                  className="px-4 py-1.5 bg-[#101828] hover:bg-[#101828] text-white rounded font-semibold flex items-center gap-1.5 cursor-pointer shadow-xs transition-all disabled:opacity-50"
                >
                  <span>💾</span>
                  <span>Save Slabs</span>
                </button>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse font-mono text-xs">
                <thead>
                  <tr className="text-[10px] text-[#475467] border-b border-[#F2F4F7] pb-2">
                    <th className="py-2 px-3 font-semibold">Bracket Tier</th>
                    <th className="py-2 px-3 font-semibold">Minimum Annual Income</th>
                    <th className="py-2 px-3 font-semibold">Maximum Annual Income</th>
                    <th className="py-2 px-3 font-semibold">Fixed Base Tax</th>
                    <th className="py-2 px-3 font-semibold">Progressive Rate</th>
                    <th className="py-2 px-3 text-right font-semibold">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F2F4F7]">
                  {loading ? (
                    <tr>
                      <td colSpan="6" className="py-10 text-center text-[#475467] font-mono text-xs">
                        Loading verified tax slabs from database...
                      </td>
                    </tr>
                  ) : slabs.length === 0 ? (
                    <tr>
                      <td colSpan="6" className="py-10 text-center text-[#475467] font-mono text-xs">
                        No active tax slabs configured. Click "Sync Tax Tables" above to auto-seed standard FBR rates.
                      </td>
                    </tr>
                  ) : (
                    slabs.map((slab, index) => (
                      <tr key={index} className="hover:bg-[#F8FAFC]/60 transition-colors">
                        <td className="py-3 px-3 font-serif font-bold text-[#1570EF] whitespace-nowrap">
                          Slab {index + 1}
                        </td>
                        <td className="py-3 px-3">
                          <input
                            type="number"
                            value={slab.minIncome}
                            onChange={(e) => {
                              const updated = [...slabs];
                              updated[index].minIncome = Number(e.target.value);
                              setSlabs(updated);
                            }}
                            className="w-36 bg-[#F8FAFC] border border-[#E4E7EC] rounded px-2.5 py-1 text-xs text-[#101828] outline-none focus:border-[#1570EF]"
                          />
                        </td>
                        <td className="py-3 px-3">
                          <input
                            type="number"
                            placeholder="Unlimited"
                            value={slab.maxIncome}
                            onChange={(e) => {
                              const updated = [...slabs];
                              updated[index].maxIncome = e.target.value === '' ? '' : Number(e.target.value);
                              setSlabs(updated);
                            }}
                            className="w-36 bg-[#F8FAFC] border border-[#E4E7EC] rounded px-2.5 py-1 text-xs text-[#101828] outline-none focus:border-[#1570EF]"
                          />
                        </td>
                        <td className="py-3 px-3">
                          <input
                            type="number"
                            value={slab.baseTax}
                            onChange={(e) => {
                              const updated = [...slabs];
                              updated[index].baseTax = Number(e.target.value);
                              setSlabs(updated);
                            }}
                            className="w-32 bg-[#F8FAFC] border border-[#E4E7EC] rounded px-2.5 py-1 text-xs text-[#101828] outline-none focus:border-[#1570EF]"
                          />
                        </td>
                        <td className="py-3 px-3">
                          <div className="flex items-center gap-1.5">
                            <input
                              type="number"
                              step="0.1"
                              value={slab.rate}
                              onChange={(e) => {
                                const updated = [...slabs];
                                updated[index].rate = Number(e.target.value);
                                setSlabs(updated);
                              }}
                              className="w-20 bg-[#F8FAFC] border border-[#E4E7EC] rounded px-2.5 py-1 text-xs text-[#101828] outline-none focus:border-[#1570EF]"
                            />
                            <span className="text-[#475467] font-semibold">%</span>
                          </div>
                        </td>
                        <td className="py-3 px-3 text-right">
                          <button
                            type="button"
                            onClick={() => {
                              if (slabs.length <= 1) return;
                              setSlabs(slabs.filter((_, i) => i !== index));
                            }}
                            className="text-[#667085] hover:text-[#EE0000] transition-colors p-1 cursor-pointer text-sm"
                          >
                            🗑
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <div className="bg-white rounded-lg border border-[#E4E7EC] p-5 space-y-3.5 shadow-xs">
            <div className="flex items-center gap-2">
              <span className="text-[#1570EF] text-base font-bold">Σ</span>
              <h3 className="text-sm font-bold text-[#101828]">Progressive Tax Test Calculator Simulator</h3>
            </div>
            <p className="text-[11px] text-[#475467]">
              Enter sample monthly salary to compute exact monthly tax withholding against active brackets above.
            </p>
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pt-1">
              <div className="flex flex-col sm:flex-row sm:items-center gap-6">
                <div className="space-y-1">
                  <span className="text-[9.5px] font-mono uppercase text-[#475467] font-bold block">
                    SAMPLE GROSS MONTHLY SALARY (PKR)
                  </span>
                  <input
                    type="number"
                    value={sampleSalary}
                    onChange={(e) => setSampleSalary(e.target.value)}
                    className="w-48 bg-[#F8FAFC] border border-[#E4E7EC] rounded px-3 py-1.5 font-mono text-xs text-[#101828] outline-none focus:border-[#1570EF]"
                  />
                </div>
                <div className="space-y-1">
                  <span className="text-[9.5px] font-mono uppercase text-[#475467] font-bold block">
                    CALCULATED MONTHLY TAX WITHHOLDING
                  </span>
                  <div className="flex items-center gap-3">
                    <span className="text-lg font-serif font-bold text-[#1570EF]">
                      PKR {simulationResult ? Number(simulationResult.monthlyTax || simulationResult.taxAmount || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '31,250.00'}
                    </span>
                    <span className="px-2 py-0.5 bg-[#EFF4FF] border border-[#EFF4FF] rounded text-[10px] font-mono text-[#1570EF] font-semibold">
                      {simulationResult ? `${simulationResult.effectiveRate || '12.5'}% Effective` : '12.5% Effective'}
                    </span>
                  </div>
                </div>
              </div>
              <button
                type="button"
                disabled={simulating}
                onClick={handleRunSimulation}
                className="px-4 py-2 bg-[#F8FAFC] hover:bg-[#F2F4F7] border border-[#E4E7EC] rounded text-xs font-mono font-medium text-[#101828] flex items-center gap-2 cursor-pointer transition-all shadow-2xs self-start md:self-auto disabled:opacity-50"
              >
                <span>▶</span>
                <span>{simulating ? 'Computing...' : 'Run Verification Test'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ============================================================= */}
      {/* TAB 3: WORKING HOURS & GRACE PERIODS                         */}
      {/* ============================================================= */}
      {!isHrViewer && activeTab === 'hours' && (
        <div className="bg-white rounded-lg border border-[#E4E7EC] p-6 space-y-6 shadow-xs">
          <div className="space-y-1 border-b border-[#F2F4F7] pb-3">
            <div className="flex items-center gap-2 text-sm font-bold text-[#101828]">
              <span className="w-5 h-5 rounded-full bg-[#EFF4FF] border border-[#EFF4FF] text-[#1570EF] flex items-center justify-center text-xs">
                ⏱
              </span>
              <h2>Operating Parameters & Attendance Thresholds</h2>
            </div>
            <p className="text-[11px] text-[#475467]">
              Company standard hours are the organization default. Employees with an assigned shift are evaluated against that shift, not these hours.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="space-y-1.5">
              <label className="text-[10px] font-mono uppercase text-[#475467] font-bold block">
                COMPANY STANDARD WORKING HOURS
              </label>
              <p className="text-[11px] text-[#475467]">Used only when an employee has no assigned shift. Assigned shifts keep their own start and end times.</p>
              <div className="grid grid-cols-2 gap-2">
                <label className="text-[10px] text-[#475467]">
                  Start
                  <input
                    type="time"
                    value={operatingParams.workingHoursStart}
                    onChange={(e) => setOperatingParams({ ...operatingParams, workingHoursStart: e.target.value })}
                    className="mt-1 w-full bg-[#F8FAFC] border border-[#E4E7EC] rounded px-3 py-2 text-xs font-mono text-[#101828] outline-none focus:border-[#1570EF]"
                  />
                </label>
                <label className="text-[10px] text-[#475467]">
                  End
                  <input
                    type="time"
                    value={operatingParams.workingHoursEnd}
                    onChange={(e) => setOperatingParams({ ...operatingParams, workingHoursEnd: e.target.value })}
                    className="mt-1 w-full bg-[#F8FAFC] border border-[#E4E7EC] rounded px-3 py-2 text-xs font-mono text-[#101828] outline-none focus:border-[#1570EF]"
                  />
                </label>
              </div>

              <div className="space-y-3 border border-[#E4E7EC] rounded-lg p-4 bg-[#F8FAFC]">
                <div>
                  <h3 className="text-xs font-bold text-[#101828]">Weekly offs, holidays, and unpaid fines</h3>
                  <p className="text-[11px] text-[#475467]">Weekly offs stay here. Payroll cycle days and calendar vs working-day proration live on Company Policies.</p>
                </div>
                <p className="text-[11px] text-[#475467]">
                  Salary proration basis, grace minutes, half-day hours, and leave quotas are owned by Company Policies and sync one-way into these settings.
                </p>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <label className="text-[10px] font-mono uppercase text-[#475467] font-bold">
                    UNPAID DAY-OFF FINE
                    <SearchableSelect
                      value={operatingParams.unpaidLeaveFineType}
                      onChange={(e) => setOperatingParams({ ...operatingParams, unpaidLeaveFineType: e.target.value })}
                      className="mt-1 w-full bg-white border border-[#E4E7EC] rounded px-3 py-2 text-xs font-mono text-[#101828]"
                    >
                      <option value="PER_DAY_SALARY">Per-day salary</option>
                      <option value="FIXED_AMOUNT">Fixed amount</option>
                    </SearchableSelect>
                  </label>
                </div>
                <div className="flex flex-wrap gap-3">
                  {[['Sunday', 0], ['Monday', 1], ['Tuesday', 2], ['Wednesday', 3], ['Thursday', 4], ['Friday', 5], ['Saturday', 6]].map(([label, day]) => (
                    <label key={day} className="text-[10px] text-[#475467] flex items-center gap-1">
                      <input
                        type="checkbox"
                        checked={operatingParams.weeklyOffDays.includes(day)}
                        onChange={(e) => setOperatingParams({
                          ...operatingParams,
                          weeklyOffDays: e.target.checked
                            ? [...operatingParams.weeklyOffDays, day].sort()
                            : operatingParams.weeklyOffDays.filter((value) => value !== day),
                        })}
                      />
                      {label}
                    </label>
                  ))}
                </div>
                {operatingParams.unpaidLeaveFineType === 'FIXED_AMOUNT' && (
                  <label className="text-[10px] font-mono uppercase text-[#475467] font-bold block max-w-xs">
                    FIXED FINE PER DAY
                    <input
                      type="number"
                      min="0"
                      value={operatingParams.unpaidLeaveFixedFine}
                      onChange={(e) => setOperatingParams({ ...operatingParams, unpaidLeaveFixedFine: Number(e.target.value) })}
                      className="mt-1 w-full bg-white border border-[#E4E7EC] rounded px-3 py-2 text-xs font-mono text-[#101828]"
                    />
                  </label>
                )}
                <label className="text-[10px] font-mono uppercase text-[#475467] font-bold block">
                  COMPANY HOLIDAYS (YYYY-MM-DD, COMMA SEPARATED)
                  <input
                    type="text"
                    value={operatingParams.holidays.join(', ')}
                    onChange={(e) => setOperatingParams({
                      ...operatingParams,
                      holidays: e.target.value.split(',').map((value) => value.trim()).filter(Boolean),
                    })}
                    className="mt-1 w-full bg-white border border-[#E4E7EC] rounded px-3 py-2 text-xs font-mono text-[#101828]"
                    placeholder="2026-12-25, 2026-12-31"
                  />
                  <span className="mt-1 block text-[11px] font-sans normal-case text-[#475467]">
                    Company-wide holiday events on the calendar are included automatically.
                  </span>
                </label>
                <label className="text-[10px] font-mono uppercase text-[#475467] font-bold block max-w-md">
                  MISSING ATTENDANCE
                  <SearchableSelect
                    value={operatingParams.missingAttendancePolicy}
                    onChange={(e) => setOperatingParams({ ...operatingParams, missingAttendancePolicy: e.target.value })}
                    className="mt-1 w-full bg-white border border-[#E4E7EC] rounded px-3 py-2 text-xs font-sans text-[#101828]"
                  >
                    <option value="warn">Warn only — count the day, do not reduce pay</option>
                    <option value="deduct">Deduct pay when a working day has no attendance</option>
                  </SearchableSelect>
                </label>
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-[10px] font-mono uppercase text-[#475467] font-bold block">
                GRACE PERIOD (FROM COMPANY POLICY)
              </label>
              <div className="flex items-center gap-3">
                <input
                  type="number"
                  readOnly
                  value={operatingParams.gracePeriodMinutes}
                  className="w-full bg-[#F2F4F7] border border-[#E4E7EC] rounded px-3 py-2 text-xs font-mono text-[#101828] outline-none"
                />
                <span className="text-xs font-mono text-[#475467] whitespace-nowrap">Minutes</span>
              </div>
              <button
                type="button"
                onClick={() => setActiveTab('policies')}
                className="text-[11px] font-semibold text-[#1570EF]"
              >
                Edit grace, half-day hours, and payroll basis on the Policies tab
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="space-y-1.5">
              <label className="text-[10px] font-mono uppercase text-[#475467] font-bold block">DEFAULT COMPANY CURRENCY</label>
              <SearchableSelect
                value={operatingParams.currency}
                onChange={(e) => setOperatingParams({ ...operatingParams, currency: e.target.value })}
                className="w-full bg-[#F8FAFC] border border-[#E4E7EC] rounded px-3 py-2 text-xs font-mono text-[#101828] outline-none focus:border-[#1570EF]"
              >
                <option value="PKR">PKR - Pakistani Rupee</option>
                <option value="USD">USD - US Dollar</option>
                <option value="AED">AED - UAE Dirham</option>
                <option value="SAR">SAR - Saudi Riyal</option>
                <option value="GBP">GBP - Pound Sterling</option>
              </SearchableSelect>
            </div>

            <div className="space-y-1.5">
              <label className="text-[10px] font-mono uppercase text-[#475467] font-bold block">DEFAULT COMPANY TIMEZONE</label>
              <SearchableSelect
                value={operatingParams.timezone}
                onChange={(e) => setOperatingParams({ ...operatingParams, timezone: e.target.value })}
                className="w-full bg-[#F8FAFC] border border-[#E4E7EC] rounded px-3 py-2 text-xs font-mono text-[#101828] outline-none focus:border-[#1570EF]"
              >
                <option value="Asia/Karachi">Asia/Karachi (UTC+05:00)</option>
                <option value="Asia/Dubai">Asia/Dubai (UTC+04:00)</option>
                <option value="Asia/Riyadh">Asia/Riyadh (UTC+03:00)</option>
                <option value="Europe/London">Europe/London</option>
                <option value="America/New_York">America/New_York</option>
                <option value="UTC">UTC</option>
              </SearchableSelect>
            </div>

            <div className="space-y-1.5 sm:col-span-2">
              <label className="text-[10px] font-mono uppercase text-[#475467] font-bold block">STAFF TWO-FACTOR AUTH</label>
              <label className="flex items-start gap-3 rounded border border-[#E4E7EC] bg-[#F8FAFC] px-3 py-3 text-xs text-[#101828]">
                <input
                  type="checkbox"
                  className="mt-0.5"
                  checked={Boolean(operatingParams.requireStaffTwoFactor)}
                  onChange={(e) =>
                    setOperatingParams({ ...operatingParams, requireStaffTwoFactor: e.target.checked })
                  }
                />
                <span>
                  Require 2FA for Employee / Manager / Helpdesk. Company Admin and HR always require 2FA
                  (demo companies are exempt server-side).
                </span>
              </label>
            </div>
          </div>

          {operatingParams.timezone !== originalTimezone && (
            <div className="border border-[#EFF4FF] bg-[#FFEFCF] text-[#1570EF] rounded p-3 text-xs">
              <strong>Timezone change warning:</strong> This affects attendance dates and calculations going forward. Existing attendance records will not be recalculated.
            </div>
          )}

          <div className="space-y-3">
            <div>
              <h3 className="text-xs font-bold text-[#101828]">Leave policy defaults</h3>
              <p className="text-[11px] text-[#475467]">Leave quotas live on Company Policies and sync here after a policy save.</p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {[
                ['annualQuota', 'Annual leave days'],
                ['casualQuota', 'Casual leave days'],
                ['sickQuota', 'Sick leave days'],
              ].map(([field, label]) => (
                <label key={field} className="text-[10px] font-mono uppercase text-[#475467] font-bold">
                  {label}
                  <input
                    type="number"
                    readOnly
                    value={operatingParams[field]}
                    className="mt-1 w-full bg-[#F2F4F7] border border-[#E4E7EC] rounded px-3 py-2 text-xs font-mono text-[#101828] outline-none"
                  />
                </label>
              ))}
            </div>
          </div>

          <div className="p-4 bg-[#F8FAFC] border border-[#E4E7EC] rounded-lg flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="w-8 h-8 rounded bg-white border border-[#E4E7EC] flex items-center justify-center text-sm text-[#1570EF]">
                📅
              </div>
              <div>
                <div className="text-xs font-bold text-[#101828]">
                  Unpaid Leave Negative Balance Override
                </div>
                <p className="text-[11px] text-[#475467]">
                  Allow HR managers to approve emergency unpaid leave requests even past zero balance limits.
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setOperatingParams({
                ...operatingParams,
                allowUnpaidNegativeBalance: !operatingParams.allowUnpaidNegativeBalance
              })}
              className={`w-11 h-6 rounded-full transition-colors cursor-pointer relative p-0.5 ${
                operatingParams.allowUnpaidNegativeBalance ? 'bg-[#1570EF]' : 'bg-[#E4E7EC]'
              }`}
            >
              <div
                className={`w-5 h-5 rounded-full bg-white transition-transform ${
                  operatingParams.allowUnpaidNegativeBalance ? 'translate-x-5' : 'translate-x-0'
                }`}
              />
            </button>
          </div>

          <div className="flex justify-end pt-2">
            <button
              type="button"
              disabled={actionLoading}
              onClick={handleSaveOperatingParameters}
              className="px-5 py-2 bg-[#1570EF] hover:bg-[#175CD3] text-white rounded font-mono font-semibold text-xs flex items-center gap-2 cursor-pointer shadow-xs transition-all disabled:opacity-50"
            >
              <span>💾</span>
              <span>Save Operating Parameters</span>
            </button>
          </div>
        </div>
      )}

      {activeTab === 'policies' && <CompanyPoliciesPanel />}

      {/* ============================================================= */}
      {/* TAB 4: BROADCAST ANNOUNCEMENTS FEED                           */}
      {/* ============================================================= */}
      {!isHrViewer && activeTab === 'announcements' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <div className="lg:col-span-6 bg-white rounded-lg border border-[#E4E7EC] p-5 space-y-4 shadow-xs">
            <div className="flex items-center gap-2 border-b border-[#F2F4F7] pb-3">
              <span className="text-[#1570EF] text-base">📢</span>
              <h2 className="text-xs font-bold text-[#101828]">Post New Broadcast Announcement</h2>
            </div>

            <form onSubmit={handlePublishAnnouncement} className="space-y-4 text-xs font-mono">
              <div className="space-y-1">
                <label className="text-[10px] uppercase text-[#475467] font-bold block">
                  ANNOUNCEMENT TITLE
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Q4 Town Hall & Strategic Roadmap Update"
                  value={announcementForm.title}
                  onChange={(e) => setAnnouncementForm({ ...announcementForm, title: e.target.value })}
                  className="w-full bg-[#F8FAFC] border border-[#E4E7EC] rounded px-3 py-2 outline-none text-[#101828] focus:border-[#1570EF]"
                />
              </div>

              <div className="space-y-1">
                <label className="text-[10px] uppercase text-[#475467] font-bold block">
                  TARGET AUDIENCE SCOPE
                </label>
                <SearchableSelect
                  value={announcementForm.targetAudience}
                  onChange={(e) => setAnnouncementForm({ ...announcementForm, targetAudience: e.target.value })}
                  className="w-full bg-[#F8FAFC] border border-[#E4E7EC] rounded px-3 py-2 outline-none text-[#101828] cursor-pointer"
                >
                  <option value="all">All Company (Global Tenant Scope)</option>
                  <option value="department">Specific Department</option>
                </SearchableSelect>
              </div>

              {announcementForm.targetAudience === 'department' && (
                <div className="space-y-1">
                  <label className="text-[10px] uppercase text-[#475467] font-bold block">
                    SELECT DEPARTMENT
                  </label>
                  <SearchableSelect
                    value={announcementForm.targetDepartmentId}
                    onChange={(e) => setAnnouncementForm({ ...announcementForm, targetDepartmentId: e.target.value })}
                    className="w-full bg-[#F8FAFC] border border-[#E4E7EC] rounded px-3 py-2 outline-none text-[#101828] cursor-pointer"
                  >
                    <option value="">Select target department...</option>
                    {departments.map((d) => (
                      <option key={d._id} value={d._id}>
                        {d.name}
                      </option>
                    ))}
                  </SearchableSelect>
                </div>
              )}

              <div className="space-y-1">
                <label className="text-[10px] uppercase text-[#475467] font-bold block">
                  ANNOUNCEMENT MESSAGE BODY
                </label>
                <textarea
                  rows="6"
                  required
                  placeholder="Enter broadcast message details here..."
                  value={announcementForm.body}
                  onChange={(e) => setAnnouncementForm({ ...announcementForm, body: e.target.value })}
                  className="w-full bg-[#F8FAFC] border border-[#E4E7EC] rounded p-3 outline-none text-[#101828] focus:border-[#1570EF] resize-y"
                />
              </div>

              <div className="p-3 bg-[#F8FAFC] border border-[#F2F4F7] rounded flex items-start gap-2 text-[10.5px] text-[#475467]">
                <span className="text-[#1570EF] mt-0.5">ⓘ</span>
                <span>
                  Dispatches in-app notification bell and high-priority SendGrid email digest instantly.
                </span>
              </div>

              <div className="flex justify-end pt-1">
                <button
                  type="submit"
                  disabled={actionLoading}
                  className="px-5 py-2 bg-[#1570EF] hover:bg-[#175CD3] text-white rounded font-mono font-semibold text-xs flex items-center gap-2 cursor-pointer shadow-xs transition-all disabled:opacity-50"
                >
                  <span>▶</span>
                  <span>Publish Broadcast Now</span>
                </button>
              </div>
            </form>
          </div>

          <div className="lg:col-span-6 space-y-3">
            <div className="flex items-center justify-between px-1">
              <h2 className="text-xs font-bold text-[#101828] font-mono">Active Broadcast Feed</h2>
              <span className="text-[10.5px] font-mono text-[#475467]">
                {announcements.length} Active Broadcasts
              </span>
            </div>

            <div className="space-y-3 font-mono text-xs">
              {loading ? (
                <div className="bg-white p-8 rounded-lg border border-[#E4E7EC] text-center text-[#475467]">
                  Loading announcements...
                </div>
              ) : announcements.length === 0 ? (
                <div className="bg-white p-8 rounded-lg border border-[#E4E7EC] text-center text-[#475467]">
                  No active broadcast announcements. Post an update using the form on the left.
                </div>
              ) : (
                announcements.map((item) => {
                  const authorName = item.publishedBy?.firstName
                    ? `${item.publishedBy.firstName} ${item.publishedBy.lastName || ''}`
                    : item.publishedBy?.email || 'Super Admin';

                  const scopeTag = item.targetAudience === 'all'
                    ? 'ALL COMPANY'
                    : item.targetDepartmentId?.name
                    ? `${item.targetDepartmentId.name.toUpperCase()} DEPARTMENT`
                    : 'DEPARTMENT SCOPE';

                  const formattedDate = item.createdAt
                    ? new Date(item.createdAt).toISOString().replace('T', ' ').slice(0, 16) + ' PKT'
                    : '2026-09-09 14:30 PKT';

                  return (
                    <div
                      key={item._id}
                      className="bg-white p-5 rounded-lg border border-[#E4E7EC] shadow-xs space-y-3"
                    >
                      <div className="flex items-center justify-between">
                        <span className="px-2 py-0.5 bg-[#EFF4FF] border border-[#EFF4FF] text-[#1570EF] rounded text-[9.5px] font-bold">
                          {scopeTag}
                        </span>
                        <span className="text-[10px] text-[#475467]">{formattedDate}</span>
                      </div>

                      <div className="space-y-1.5">
                        <h3 className="font-bold text-sm text-[#101828] leading-snug">
                          {item.title}
                        </h3>
                        <p className="text-[11px] text-[#475467] leading-relaxed">
                          {item.body}
                        </p>
                      </div>

                      <div className="flex items-center justify-between pt-2 border-t border-[#F2F4F7] text-[10px] text-[#475467]">
                        <span>Author: {authorName}</span>
                        <button
                          onClick={() => handleArchiveAnnouncement(item._id)}
                          className="hover:text-[#EE0000] flex items-center gap-1 cursor-pointer transition-colors"
                        >
                          <span>🗄</span>
                          <span>Archive</span>
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}