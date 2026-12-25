/** Banners, with the lifecycle rules of the operations service's BannerService. */
import { createHash } from 'node:crypto';
import type { BannerDraft, BannerLifecycle, ManagedBanner } from '#lib/banners/model/banner.ts';
import { Picsure, PicsurePaths } from '#lib/api/paths.ts';
import { bannerSeeds, toActiveBanner } from '../../support/data/banners';
import { json, on, type RouteContext } from './router';
import { nextId } from './state';

type Stored = Omit<ManagedBanner, 'lifecycle'>;

const ACTOR = 'test@pic-sure.org';

let banners: Stored[] = [];

function lifecycleOf({ status, startAt, endAt }: Stored): BannerLifecycle {
  if (status === 'SAVED' || status === 'DISABLED') return status;
  const now = Date.now();
  if (endAt && Date.parse(endAt) <= now) return 'EXPIRED';
  return startAt && Date.parse(startAt) > now ? 'SCHEDULED' : 'ACTIVE';
}
const managed = (banner: Stored): ManagedBanner => ({ ...banner, lifecycle: lifecycleOf(banner) });
const isOrderable = (banner: Stored) => ['ACTIVE', 'SCHEDULED'].includes(lifecycleOf(banner));
const byPriority = (a: Stored, b: Stored) => (a.priority ?? 0) - (b.priority ?? 0);

const LIFECYCLE_ORDER: Record<BannerLifecycle, number> = {
  ACTIVE: 0,
  SCHEDULED: 0,
  SAVED: 1,
  DISABLED: 1,
  EXPIRED: 2,
};

// A changed presentation hash shows a banner again to people who dismissed it.
function presentation(draft: BannerDraft) {
  const { htmlContent, title, appearance, icon, dismissible } = draft;
  const { audience, placement, pageTargets } = draft;
  const fields = {
    htmlContent,
    title: title || null,
    appearance,
    icon,
    dismissible,
    audience,
    placement,
    pageTargets,
  };
  const presentationHash = createHash('sha256').update(JSON.stringify(fields)).digest('hex');
  return { ...fields, presentationHash };
}

function create(draft: BannerDraft): Stored {
  const now = new Date().toISOString();
  const banner: Stored = {
    ...presentation(draft),
    uuid: nextId(),
    status: 'SAVED',
    startAt: draft.startAt,
    endAt: draft.endAt,
    priority: null,
    createdAt: now,
    createdBy: ACTOR,
    updatedAt: now,
    updatedBy: ACTOR,
    publishedAt: null,
    publishedBy: null,
    disabledAt: null,
    disabledBy: null,
    restoredFromUuid: null,
  };
  banners.push(banner);
  return banner;
}

function edit(banner: Stored, draft: BannerDraft): Stored {
  const startAt = banner.status === 'PUBLISHED' ? (draft.startAt ?? banner.startAt) : draft.startAt;
  return Object.assign(banner, presentation(draft), {
    startAt,
    endAt: draft.endAt,
    updatedAt: new Date().toISOString(),
  });
}

function publish(banner: Stored): Stored {
  const now = new Date().toISOString();
  const lowest = Math.max(0, ...banners.filter(isOrderable).map((b) => b.priority ?? 0));
  return Object.assign(banner, {
    status: 'PUBLISHED',
    startAt: banner.startAt ?? now,
    priority: lowest + 1,
    publishedAt: now,
    publishedBy: ACTOR,
  });
}

function disable(banner: Stored): Stored {
  const now = new Date().toISOString();
  return Object.assign(banner, { status: 'DISABLED', disabledAt: now, disabledBy: ACTOR });
}

for (const { status, draft } of bannerSeeds) {
  const seeded = create(draft);
  if (status !== 'SAVED') publish(seeded);
  if (status === 'DISABLED') disable(seeded);
}

/* --- Routes --------------------------------------------------------------------------- */

on('GET', `/${Picsure.Banners.Active}`, ({ res }) => {
  const active = banners.filter((b) => lifecycleOf(b) === 'ACTIVE').sort(byPriority);
  json(res, active.map(toActiveBanner));
});

on('GET', `/${Picsure.Banners.Manage}`, ({ res }) => {
  const ordered = banners
    .map(managed)
    .sort(
      (a, b) =>
        LIFECYCLE_ORDER[a.lifecycle] - LIFECYCLE_ORDER[b.lifecycle] ||
        (isOrderable(a) ? byPriority(a, b) : a.createdAt.localeCompare(b.createdAt)),
    );
  json(res, ordered);
});

on('POST', `/${Picsure.Banners.Manage}`, ({ body, res }) => {
  json(res, managed(publish(create(body as BannerDraft))), 201);
});

on('POST', `/${PicsurePaths.savedBanners}`, ({ body, res }) => {
  json(res, managed(create(body as BannerDraft)), 201);
});

// Before the `:uuid` route, which would also match it.
on('PUT', `/${PicsurePaths.bannerOrder}`, ({ body, res }) => {
  const { bannerUuids } = body as { bannerUuids: string[] };
  const rank = (b: Stored) =>
    bannerUuids.includes(b.uuid) ? bannerUuids.indexOf(b.uuid) : Infinity;
  const ordered = banners
    .filter(isOrderable)
    .sort(byPriority)
    .sort((a, b) => (rank(a) === rank(b) ? 0 : rank(a) - rank(b)));
  ordered.forEach((banner, i) => (banner.priority = i + 1));
  json(res, ordered.map(managed));
});

/** Answers 404 for an unknown banner and 409 for one whose lifecycle `allowed` leaves out. */
function withBanner(
  allowed: BannerLifecycle[],
  act: (banner: Stored, context: RouteContext) => unknown,
) {
  return (context: RouteContext) => {
    const { params, res } = context;
    const banner = banners.find((b) => b.uuid === params.uuid);
    if (!banner) {
      json(res, { errorType: 'not_found', message: 'Banner not found' }, 404);
      return;
    }
    const lifecycle = lifecycleOf(banner);
    if (!allowed.includes(lifecycle)) {
      const message = `Not allowed for a banner that is ${lifecycle.toLowerCase()}`;
      json(res, { errorType: 'conflict', message }, 409);
      return;
    }
    json(res, act(banner, context));
  };
}

const banner = PicsurePaths.banner;
const remove = ({ uuid }: Stored) => (banners = banners.filter((b) => b.uuid !== uuid));

on(
  'PUT',
  `/${banner(':uuid')}`,
  withBanner(['SAVED', 'ACTIVE', 'SCHEDULED', 'EXPIRED'], (found, { body }) =>
    managed(edit(found, body as BannerDraft)),
  ),
);
on(
  'POST',
  `/${banner(':uuid', 'publish')}`,
  withBanner(['SAVED'], (found, { body }) => managed(publish(edit(found, body as BannerDraft)))),
);
on(
  'POST',
  `/${banner(':uuid', 'disable')}`,
  withBanner(['ACTIVE', 'SCHEDULED'], (found) => managed(disable(found))),
);
on(
  'POST',
  `/${banner(':uuid', 'archive')}`,
  withBanner(['SAVED', 'DISABLED', 'EXPIRED'], (found) => {
    remove(found);
    const archivedAt = new Date().toISOString();
    return { uuid: found.uuid, status: 'ARCHIVED', archivedAt, archivedBy: ACTOR };
  }),
);
on(
  'POST',
  `/${banner(':uuid', 'restore')}`,
  withBanner(['DISABLED', 'EXPIRED'], (found, { body }) => {
    const restored = publish(create(body as BannerDraft));
    restored.restoredFromUuid = found.uuid;
    remove(found);
    return managed(restored);
  }),
);
