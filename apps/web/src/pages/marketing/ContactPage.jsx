import { MessageCircle } from 'lucide-react';
import { CONTACT_EMAIL, WHATSAPP_URL } from '../../seo/siteConfig.js';
import { FeaturePageShell, InfoTable } from './MarketingPrimitives.jsx';

export default function ContactPage() {
  return (
    <FeaturePageShell
      path="/contact"
      h1="Contact OpsDeck"
      geoAnswer="Contact OpsDeck for a product demo, pricing questions or onboarding help. We support Pakistan businesses over WhatsApp and email — usually the fastest path is a short WhatsApp message."
      breadcrumbs={[
        { name: 'Home', path: '/' },
        { name: 'Contact', path: '/contact' },
      ]}
    >
      <section>
        <h2 className="text-xl font-semibold text-[#16233B]">Ways to reach us</h2>
        <div className="mt-4">
          <InfoTable
            caption="Contact channels"
            rows={[
              ['WhatsApp', '0341 556 3050'],
              ['Email', CONTACT_EMAIL],
              ['Company', 'DevStags · Lahore, Pakistan'],
            ]}
          />
        </div>
        <a
          href={`${WHATSAPP_URL}?text=${encodeURIComponent('Hi OpsDeck, I would like to book a demo for my company.')}`}
          target="_blank"
          rel="noreferrer"
          className="mt-6 inline-flex items-center gap-2 rounded-full bg-[#16233B] px-4 py-2.5 text-sm font-medium text-white"
        >
          <MessageCircle size={16} /> Message on WhatsApp
        </a>
      </section>
    </FeaturePageShell>
  );
}
