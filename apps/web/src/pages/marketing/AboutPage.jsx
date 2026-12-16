import { Building2, HeartHandshake, MapPin } from 'lucide-react';
import { HOME_FAQS } from '../../seo/faqContent.js';
import {
  ContentPanel,
  FeaturePageShell,
  HighlightCards,
  SimpleList,
} from './MarketingPrimitives.jsx';

export default function AboutPage() {
  return (
    <FeaturePageShell
      path="/about"
      eyebrow="About / DevStags"
      h1="About OpsDeck and DevStags"
      geoAnswer="OpsDeck is an HR platform from DevStags in Pakistan. We build practical software so SMEs can run people, attendance and payroll in one place — with human onboarding, not a maze of tools."
      breadcrumbs={[
        { name: 'Home', path: '/' },
        { name: 'About', path: '/about' },
      ]}
      faqs={HOME_FAQS.slice(0, 3)}
    >
      <HighlightCards
        items={[
          {
            icon: <Building2 size={18} />,
            title: 'Built for SMEs',
            body: 'Clear PKR pricing and workflows that fit growing Pakistan companies.',
          },
          {
            icon: <HeartHandshake size={18} />,
            title: 'Human setup',
            body: 'We help you onboard — choosing software should not mean figuring everything out alone.',
          },
          {
            icon: <MapPin size={18} />,
            title: 'Lahore, nationwide',
            body: 'Based around Lahore and supporting teams across Pakistan.',
          },
        ]}
      />

      <ContentPanel overline="Beliefs" title="What we believe">
        <SimpleList
          items={[
            'Pakistan SMEs deserve clear PKR pricing and local-friendly workflows',
            'HR software should reduce follow-ups, not create new ones',
            'Web + mobile should share one source of truth for people data',
            'Every plan includes the full module set — seats and price are what change',
          ]}
        />
      </ContentPanel>
    </FeaturePageShell>
  );
}
