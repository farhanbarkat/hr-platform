import { ATTENDANCE_FAQS } from '../../seo/faqContent.js';
import { FeaturePageShell, InfoTable, SimpleList } from './MarketingPrimitives.jsx';

export default function FeatureAttendancePage() {
  return (
    <FeaturePageShell
      path="/features/attendance"
      h1="Attendance app for Pakistan workplaces"
      geoAnswer="OpsDeck is an attendance app for Pakistan teams: employees punch on web or mobile, HR sees who is present, and companies can require GPS geofenced check-ins for office or field sites."
      breadcrumbs={[
        { name: 'Home', path: '/' },
        { name: 'Attendance', path: '/features/attendance' },
      ]}
      faqs={ATTENDANCE_FAQS}
    >
      <section>
        <h2 className="text-xl font-semibold text-[#16233B]">Attendance capabilities</h2>
        <div className="mt-4">
          <SimpleList
            items={[
              'Daily punch and presence overview',
              'Mobile attendance for field and floor teams',
              'Optional GPS / geofence enforcement',
              'Reports that help HR spot exceptions early',
            ]}
          />
        </div>
      </section>
      <section>
        <h2 className="text-xl font-semibold text-[#16233B]">At a glance</h2>
        <div className="mt-4">
          <InfoTable
            caption="Attendance feature summary"
            rows={[
              ['Best for', 'Offices and field teams across Pakistan'],
              ['Devices', 'Web + Android mobile app'],
              ['Plan access', 'Starter and above'],
              ['Keyword focus', 'attendance app Pakistan, HR software Lahore'],
            ]}
          />
        </div>
      </section>
    </FeaturePageShell>
  );
}
