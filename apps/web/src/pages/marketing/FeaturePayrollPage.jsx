import { PAYROLL_FAQS } from '../../seo/faqContent.js';
import { FeaturePageShell, InfoTable, SimpleList } from './MarketingPrimitives.jsx';

export default function FeaturePayrollPage() {
  return (
    <FeaturePageShell
      path="/features/payroll"
      h1="Payroll software built for Pakistan companies"
      geoAnswer="OpsDeck is payroll software for Pakistan SMEs: it connects salary structures and payroll runs to your employee records so HR can close the month with fewer spreadsheets — including organised people data for EOBI-related workflows."
      breadcrumbs={[
        { name: 'Home', path: '/' },
        { name: 'Payroll', path: '/features/payroll' },
      ]}
      faqs={PAYROLL_FAQS}
    >
      <section>
        <h2 className="text-xl font-semibold text-[#16233B]">What payroll in OpsDeck covers</h2>
        <div className="mt-4">
          <SimpleList
            items={[
              'Salary structures tied to employee profiles',
              'Payroll workspace connected to attendance and leave context',
              'Clear compensation records for managers and finance',
              'People data organised for Pakistan compliance prep (including EOBI-related records)',
            ]}
          />
        </div>
      </section>
      <section>
        <h2 className="text-xl font-semibold text-[#16233B]">At a glance</h2>
        <div className="mt-4">
          <InfoTable
            caption="Payroll feature summary"
            rows={[
              ['Best for', 'Pakistan SMEs moving off Excel payroll'],
              ['Works with', 'Employee records, attendance, leave'],
              ['Plan access', 'Enterprise (+ Custom Quote)'],
              ['Keyword focus', 'payroll software Pakistan, EOBI payroll'],
            ]}
          />
        </div>
      </section>
    </FeaturePageShell>
  );
}
