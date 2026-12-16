import { CalendarCheck2, ClipboardList, Clock3 } from 'lucide-react';
import { LEAVE_FAQS } from '../../seo/faqContent.js';
import {
  ContentPanel,
  FeaturePageShell,
  HighlightCards,
  SimpleList,
} from './MarketingPrimitives.jsx';

export default function FeatureLeavePage() {
  return (
    <FeaturePageShell
      path="/features/leave"
      eyebrow="Leave / Pakistan"
      h1="Leave management for Pakistani teams"
      geoAnswer="OpsDeck leave management helps Pakistan SMEs track balances, collect requests and run approvals in one place — so leave is not stuck in WhatsApp chats or personal spreadsheets."
      breadcrumbs={[
        { name: 'Home', path: '/' },
        { name: 'Leave', path: '/features/leave' },
      ]}
      faqs={LEAVE_FAQS}
    >
      <HighlightCards
        items={[
          {
            icon: <ClipboardList size={18} />,
            title: 'Requests with a trail',
            body: 'Employees submit leave; managers and HR approve with a clear history.',
          },
          {
            icon: <CalendarCheck2 size={18} />,
            title: 'Balances you can see',
            body: 'Leave balances stay visible to the people who need them — not buried in chat.',
          },
          {
            icon: <Clock3 size={18} />,
            title: 'Beside attendance',
            body: 'Leave and attendance share one people picture for cleaner time ops.',
          },
        ]}
      />

      <ContentPanel overline="Workflow" title="How leave works in OpsDeck">
        <SimpleList
          items={[
            'Employees submit leave from web or mobile',
            'Managers and HR approve with a clear trail',
            'Balances stay visible to the people who need them',
            'Works alongside attendance for a full time picture',
          ]}
        />
      </ContentPanel>
    </FeaturePageShell>
  );
}
