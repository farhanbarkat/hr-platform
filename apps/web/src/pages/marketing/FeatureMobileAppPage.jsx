import { Smartphone, Sparkles, UsersRound } from 'lucide-react';
import { MOBILE_FAQS } from '../../seo/faqContent.js';
import {
  ContentPanel,
  FeaturePageShell,
  HighlightCards,
  InfoTable,
  SimpleList,
} from './MarketingPrimitives.jsx';

export default function FeatureMobileAppPage() {
  return (
    <FeaturePageShell
      path="/features/mobile-app"
      eyebrow="Mobile / Android"
      h1="OpsDeck mobile app for everyday HR work"
      geoAnswer="The OpsDeck Android app gives employees attendance punch, leave requests and day-to-day HR access on the phone — the same company workspace as the OpsDeck web app used by HR in Pakistan."
      breadcrumbs={[
        { name: 'Home', path: '/' },
        { name: 'Mobile app', path: '/features/mobile-app' },
      ]}
      faqs={MOBILE_FAQS}
    >
      <HighlightCards
        items={[
          {
            icon: <Smartphone size={18} />,
            title: 'Punch from the floor',
            body: 'Field and floor staff check in without needing a desktop.',
          },
          {
            icon: <Sparkles size={18} />,
            title: 'Leave without the chase',
            body: 'Request leave in-app instead of pinging HR on personal chat.',
          },
          {
            icon: <UsersRound size={18} />,
            title: 'One source of truth',
            body: 'Mobile and web share the same company records managers already use.',
          },
        ]}
      />

      <ContentPanel overline="Why teams use it" title="Built for everyday Pakistan SME work">
        <SimpleList
          items={[
            'Punch in from the field or floor',
            'Request leave without chasing HR on chat',
            'Stay aligned with the same records managers see on web',
            'Roll out beside the OpsDeck web workspace — not a separate product',
          ]}
        />
      </ContentPanel>

      <ContentPanel overline="Platform" title="What ships on Android">
        <InfoTable
          caption="Mobile platform summary"
          rows={[
            ['Platform', 'Android'],
            ['Pairs with', 'OpsDeck web workspace'],
            ['Core jobs', 'Attendance, leave, employee self-service'],
            ['Plan access', 'All plans (full module set)'],
          ]}
        />
      </ContentPanel>
    </FeaturePageShell>
  );
}
