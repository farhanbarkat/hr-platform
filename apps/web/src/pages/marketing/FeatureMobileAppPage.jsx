import { MOBILE_FAQS } from '../../seo/faqContent.js';
import { FeaturePageShell, InfoTable, SimpleList } from './MarketingPrimitives.jsx';

export default function FeatureMobileAppPage() {
  return (
    <FeaturePageShell
      path="/features/mobile-app"
      h1="OpsDeck mobile app for everyday HR work"
      geoAnswer="The OpsDeck Android app gives employees attendance punch, leave requests and day-to-day HR access on the phone — the same company workspace as the OpsDeck web app used by HR in Pakistan."
      breadcrumbs={[
        { name: 'Home', path: '/' },
        { name: 'Mobile app', path: '/features/mobile-app' },
      ]}
      faqs={MOBILE_FAQS}
    >
      <section>
        <h2 className="text-xl font-semibold text-[#16233B]">Why teams use the app</h2>
        <div className="mt-4">
          <SimpleList
            items={[
              'Punch in from the field or floor',
              'Request leave without chasing HR on chat',
              'Stay aligned with the same records managers see on web',
              'Built for Pakistan SME rollouts alongside the web command deck',
            ]}
          />
        </div>
      </section>
      <section>
        <h2 className="text-xl font-semibold text-[#16233B]">Platform</h2>
        <div className="mt-4">
          <InfoTable
            caption="Mobile platform summary"
            rows={[
              ['Platform', 'Android'],
              ['Pairs with', 'OpsDeck web workspace'],
              ['Core jobs', 'Attendance, leave, employee self-service'],
            ]}
          />
        </div>
      </section>
    </FeaturePageShell>
  );
}
