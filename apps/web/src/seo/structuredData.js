import {
  absoluteUrl,
  CONTACT_EMAIL,
  LOGO_URL,
  ORG_NAME,
  SITE_NAME,
  SITE_ORIGIN,
  WHATSAPP_URL,
} from './siteConfig.js';

export const organizationJsonLd = () => ({
  '@context': 'https://schema.org',
  '@type': 'Organization',
  name: ORG_NAME,
  legalName: 'DevStags',
  url: SITE_ORIGIN,
  logo: LOGO_URL,
  email: CONTACT_EMAIL,
  address: {
    '@type': 'PostalAddress',
    addressLocality: 'Lahore',
    addressCountry: 'PK',
  },
  sameAs: [WHATSAPP_URL],
  brand: {
    '@type': 'Brand',
    name: SITE_NAME,
  },
});

export const softwareApplicationJsonLd = () => ({
  '@context': 'https://schema.org',
  '@type': 'SoftwareApplication',
  name: SITE_NAME,
  applicationCategory: 'BusinessApplication',
  operatingSystem: 'Web, Android',
  url: SITE_ORIGIN,
  description:
    'OpsDeck is HR, payroll and attendance software for Pakistan SMEs — people records, GPS and biometric attendance, leave, payroll and mobile punch in one workspace.',
  offers: {
    '@type': 'AggregateOffer',
    priceCurrency: 'PKR',
    lowPrice: '180',
    highPrice: '300',
    offerCount: '4',
    url: absoluteUrl('/pricing'),
  },
  publisher: {
    '@type': 'Organization',
    name: ORG_NAME,
    url: SITE_ORIGIN,
  },
});

export const faqPageJsonLd = (faqs = []) => ({
  '@context': 'https://schema.org',
  '@type': 'FAQPage',
  mainEntity: faqs.map((item) => ({
    '@type': 'Question',
    name: item.question,
    acceptedAnswer: {
      '@type': 'Answer',
      text: item.answer,
    },
  })),
});

export const breadcrumbJsonLd = (crumbs = []) => ({
  '@context': 'https://schema.org',
  '@type': 'BreadcrumbList',
  itemListElement: crumbs.map((crumb, index) => ({
    '@type': 'ListItem',
    position: index + 1,
    name: crumb.name,
    item: absoluteUrl(crumb.path),
  })),
});
