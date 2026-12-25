/** Site banners, as the operations service sends them. */
import type { ActiveBanner, BannerDraft, ManagedBanner } from '#lib/banners/model/banner.ts';
import { DAY, sampleId } from './ids';

/** What an administrator fills in. By default, a notice to everyone on every page. */
export const bannerDraft = (fields: Partial<BannerDraft> = {}): BannerDraft => ({
  htmlContent: '<p>Scheduled maintenance on Saturday from 8 to 10 a.m.</p>',
  title: 'Maintenance',
  appearance: 'WARNING',
  icon: 'WARNING',
  dismissible: true,
  audience: 'EVERYONE',
  placement: 'SITE_TOP',
  pageTargets: [{ kind: 'ALL' }],
  startAt: null,
  endAt: null,
  ...fields,
});

const PUBLISHED_AT = '2026-08-27T12:00:00Z';
const ACTOR = 'test@pic-sure.org';

/** A banner on the management page. By default, published and showing. */
export const managedBanner = (fields: Partial<ManagedBanner> = {}): ManagedBanner => ({
  ...bannerDraft(),
  uuid: sampleId(5, 1),
  status: 'PUBLISHED',
  lifecycle: 'ACTIVE',
  startAt: PUBLISHED_AT,
  priority: 1,
  presentationHash: 'maintenance-hash',
  createdAt: PUBLISHED_AT,
  createdBy: ACTOR,
  updatedAt: PUBLISHED_AT,
  updatedBy: ACTOR,
  publishedAt: PUBLISHED_AT,
  publishedBy: ACTOR,
  disabledAt: null,
  disabledBy: null,
  restoredFromUuid: null,
  ...fields,
});

/** A draft an administrator saved without publishing it. */
export const savedBanner = (fields: Partial<ManagedBanner> = {}): ManagedBanner =>
  managedBanner({
    status: 'SAVED',
    lifecycle: 'SAVED',
    startAt: null,
    priority: null,
    publishedAt: null,
    publishedBy: null,
    ...fields,
  });

/** The part of a published banner that visitors get. */
export const toActiveBanner = (banner: Omit<ManagedBanner, 'lifecycle'>): ActiveBanner => ({
  uuid: banner.uuid,
  htmlContent: banner.htmlContent,
  title: banner.title,
  appearance: banner.appearance,
  icon: banner.icon,
  dismissible: banner.dismissible,
  audience: banner.audience,
  placement: banner.placement,
  pageTargets: banner.pageTargets,
  priority: banner.priority ?? 0,
  presentationHash: banner.presentationHash,
});
export const activeBanner = toActiveBanner(managedBanner());

// The service only takes schedules on whole minutes.
const daysFromNow = (days: number) => {
  const time = Date.now() + days * DAY;
  return new Date(time - (time % 60_000)).toISOString();
};

/** One banner of each lifecycle, and two active ones to reorder. */
export const bannerSeeds: { status: 'PUBLISHED' | 'SAVED' | 'DISABLED'; draft: BannerDraft }[] = [
  {
    status: 'PUBLISHED',
    draft: bannerDraft({
      title: 'Mock data',
      htmlContent:
        '<p>You are looking at <strong>made-up data</strong> from the local mock server.</p>',
      appearance: 'PRIMARY',
      icon: 'INFORMATION',
    }),
  },
  {
    status: 'PUBLISHED',
    draft: bannerDraft({
      title: 'New studies',
      htmlContent: '<p>MESA and CFS were added to the dashboard this week.</p>',
      appearance: 'SUCCESS',
      icon: 'SUCCESS',
      pageTargets: [{ kind: 'SUBTREE', path: '/dashboard' }],
    }),
  },
  {
    status: 'PUBLISHED',
    draft: bannerDraft({ dismissible: false, startAt: daysFromNow(7), endAt: daysFromNow(8) }),
  },
  {
    status: 'SAVED',
    draft: bannerDraft({
      title: 'Survey invitation',
      htmlContent: '<p>Tell us how you use PIC-SURE in a five-minute survey.</p>',
      appearance: 'TERTIARY',
      icon: 'INFORMATION',
      audience: 'SIGNED_IN',
    }),
  },
  {
    status: 'DISABLED',
    draft: bannerDraft({
      title: 'Export delays',
      htmlContent: '<p>Exports are taking longer than usual. We are looking into it.</p>',
      appearance: 'ERROR',
      icon: 'ERROR',
    }),
  },
  {
    status: 'PUBLISHED',
    draft: bannerDraft({
      title: 'Office hours',
      htmlContent: '<p>Join our office hours this Thursday.</p>',
      appearance: 'SECONDARY',
      icon: 'INFORMATION',
      startAt: daysFromNow(-14),
      endAt: daysFromNow(-7),
    }),
  },
];
