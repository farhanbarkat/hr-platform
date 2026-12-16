import { HOME_FAQS } from '../../seo/faqContent.js';
import { FeaturePageShell, SimpleList } from './MarketingPrimitives.jsx';

export default function AboutPage() {
  return (
    <FeaturePageShell
      path="/about"
      h1="About OpsDeck and DevStags"
      geoAnswer="OpsDeck is an HR platform from DevStags in Pakistan. We build practical software so SMEs can run people, attendance and payroll in one place — with human onboarding, not a maze of tools."
      breadcrumbs={[
        { name: 'Home', path: '/' },
        { name: 'About', path: '/about' },
      ]}
      faqs={HOME_FAQS.slice(0, 3)}
    >
      <section>
        <h2 className="text-xl font-semibold text-[#16233B]">What we believe</h2>
        <div className="mt-4">
          <SimpleList
            items={[
              'Pakistan SMEs deserve clear PKR pricing and local-friendly workflows',
              'HR software should reduce follow-ups, not create new ones',
              'Web + mobile should share one source of truth for people data',
              'Setup should include real humans — we are based around Lahore and serve teams nationwide',
            ]}
          />
        </div>
      </section>
    </FeaturePageShell>
  );
}
