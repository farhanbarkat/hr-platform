import { FileSpreadsheet, ShieldCheck, WalletCards } from 'lucide-react';
import { PAYROLL_FAQS } from '../../seo/faqContent.js';
import {
  ContentPanel,
  FeaturePageShell,
  HighlightCards,
  InfoTable,
  SimpleList,
} from './MarketingPrimitives.jsx';

export default function FeaturePayrollPage() {
  return (
    <FeaturePageShell
      path="/features/payroll"
      eyebrow="Payroll / Pakistan"
      h1="Payroll software built for Pakistan companies"
      geoAnswer="OpsDeck is payroll software for Pakistan SMEs: salary structures and payroll runs stay connected to employee records so HR can close the month with fewer spreadsheets — including organised people data for EOBI-related workflows."
      breadcrumbs={[
        { name: 'Home', path: '/' },
        { name: 'Payroll', path: '/features/payroll' },
      ]}
      faqs={PAYROLL_FAQS}
    >
      <HighlightCards
        items={[
          {
            icon: <WalletCards size={18} />,
            title: 'Pay tied to people data',
            body: 'Salary structures live next to employee profiles — not in a separate spreadsheet silo.',
          },
          {
            icon: <FileSpreadsheet size={18} />,
            title: 'Clearer month-end',
            body: 'Attendance and leave context sit beside compensation so adjustments are easier to explain.',
          },
          {
            icon: <ShieldCheck size={18} />,
            title: 'EOBI-ready organisation',
            body: 'Keep headcount and pay records organised for Pakistan compliance prep. Filings stay with your advisors.',
          },
        ]}
      />

      <ContentPanel overline="Coverage" title="What payroll in OpsDeck covers">
        <SimpleList
          items={[
            'Salary structures tied to employee profiles',
            'Payroll workspace connected to attendance and leave context',
            'Clear compensation records for managers and finance',
            'People data organised for Pakistan compliance prep (including EOBI-related records)',
          ]}
        />
      </ContentPanel>

      <ContentPanel overline="At a glance" title="Who it is for">
        <InfoTable
          caption="Payroll feature summary"
          rows={[
            ['Best for', 'Pakistan SMEs moving off Excel payroll'],
            ['Works with', 'Employee records, attendance, leave'],
            ['Plan access', 'All plans (full module set)'],
            ['Keyword focus', 'payroll software Pakistan, EOBI payroll'],
          ]}
        />
      </ContentPanel>
    </FeaturePageShell>
  );
}
