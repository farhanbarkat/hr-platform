import { LEAVE_FAQS } from '../../seo/faqContent.js';
import { FeaturePageShell, SimpleList } from './MarketingPrimitives.jsx';

export default function FeatureLeavePage() {
  return (
    <FeaturePageShell
      path="/features/leave"
      h1="Leave management for Pakistani teams"
      geoAnswer="OpsDeck leave management helps Pakistan SMEs track balances, collect requests and run approvals in one place — so leave is not stuck in WhatsApp chats or personal spreadsheets."
      breadcrumbs={[
        { name: 'Home', path: '/' },
        { name: 'Leave', path: '/features/leave' },
      ]}
      faqs={LEAVE_FAQS}
    >
      <section>
        <h2 className="text-xl font-semibold text-[#16233B]">Leave workflow</h2>
        <div className="mt-4">
          <SimpleList
            items={[
              'Employees submit leave from web or mobile',
              'Managers and HR approve with a clear trail',
              'Balances stay visible to the people who need them',
              'Works alongside attendance for a full time picture',
            ]}
          />
        </div>
      </section>
    </FeaturePageShell>
  );
}
