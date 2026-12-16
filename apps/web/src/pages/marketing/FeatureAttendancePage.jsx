import { MapPin, Smartphone, UsersRound } from 'lucide-react';
import { ATTENDANCE_FAQS } from '../../seo/faqContent.js';
import {
  ContentPanel,
  FeaturePageShell,
  HighlightCards,
  InfoTable,
  SimpleList,
} from './MarketingPrimitives.jsx';

export default function FeatureAttendancePage() {
  return (
    <FeaturePageShell
      path="/features/attendance"
      eyebrow="Attendance / Pakistan"
      h1="Attendance app for Pakistan workplaces"
      geoAnswer="OpsDeck is an attendance app for Pakistan teams: employees punch on web or mobile, HR sees who is present, and companies can require GPS geofenced check-ins for office or field sites."
      breadcrumbs={[
        { name: 'Home', path: '/' },
        { name: 'Attendance', path: '/features/attendance' },
      ]}
      faqs={ATTENDANCE_FAQS}
    >
      <HighlightCards
        items={[
          {
            icon: <Smartphone size={18} />,
            title: 'Web + Android punch',
            body: 'Floor and field staff use the same company workspace — desk or phone.',
          },
          {
            icon: <MapPin size={18} />,
            title: 'Optional GPS geofence',
            body: 'Require location-aware punches inside approved work sites when you need them.',
          },
          {
            icon: <UsersRound size={18} />,
            title: 'Presence that HR can trust',
            body: 'Daily overview and exceptions so follow-ups happen early, not at month-end.',
          },
        ]}
      />

      <ContentPanel overline="Capabilities" title="Attendance in OpsDeck">
        <SimpleList
          items={[
            'Daily punch and presence overview',
            'Mobile attendance for field and floor teams',
            'Optional GPS / geofence enforcement',
            'Reports that help HR spot exceptions early',
          ]}
        />
      </ContentPanel>

      <ContentPanel overline="At a glance" title="Fit for Pakistan teams">
        <InfoTable
          caption="Attendance feature summary"
          rows={[
            ['Best for', 'Offices and field teams across Pakistan'],
            ['Devices', 'Web + Android mobile app'],
            ['Plan access', 'All plans (full module set)'],
            ['Keyword focus', 'attendance app Pakistan, HR software Lahore'],
          ]}
        />
      </ContentPanel>
    </FeaturePageShell>
  );
}
