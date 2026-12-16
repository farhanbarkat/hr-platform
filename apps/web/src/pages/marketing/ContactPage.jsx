import { Mail, MapPin, MessageCircle } from 'lucide-react';
import { CONTACT_EMAIL, WHATSAPP_URL } from '../../seo/siteConfig.js';
import {
  ContentPanel,
  FeaturePageShell,
  HighlightCards,
  InfoTable,
} from './MarketingPrimitives.jsx';

export default function ContactPage() {
  return (
    <FeaturePageShell
      path="/contact"
      eyebrow="Contact / Demo"
      h1="Contact OpsDeck"
      geoAnswer="Contact OpsDeck for a product demo, pricing questions or onboarding help. We support Pakistan businesses over WhatsApp and email — usually the fastest path is a short WhatsApp message."
      breadcrumbs={[
        { name: 'Home', path: '/' },
        { name: 'Contact', path: '/contact' },
      ]}
    >
      <HighlightCards
        items={[
          {
            icon: <MessageCircle size={18} />,
            title: 'WhatsApp first',
            body: '0341 556 3050 — demos, pricing and onboarding questions.',
          },
          {
            icon: <Mail size={18} />,
            title: 'Email',
            body: CONTACT_EMAIL,
          },
          {
            icon: <MapPin size={18} />,
            title: 'Based in Lahore',
            body: 'DevStags · serving teams across Pakistan.',
          },
        ]}
      />

      <ContentPanel overline="Channels" title="Ways to reach us">
        <InfoTable
          caption="Contact channels"
          rows={[
            ['WhatsApp', '0341 556 3050'],
            ['Email', CONTACT_EMAIL],
            ['Company', 'DevStags · Lahore, Pakistan'],
          ]}
        />
        <a
          href={`${WHATSAPP_URL}?text=${encodeURIComponent('Hi OpsDeck, I would like to book a demo for my company.')}`}
          target="_blank"
          rel="noreferrer"
          className="mt-6 inline-flex items-center gap-2 rounded-full bg-[#16233B] px-5 py-2.5 text-sm font-semibold text-white"
        >
          <MessageCircle size={16} /> Message on WhatsApp
        </a>
      </ContentPanel>
    </FeaturePageShell>
  );
}
