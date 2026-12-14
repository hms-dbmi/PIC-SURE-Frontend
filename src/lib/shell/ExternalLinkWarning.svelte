<script module lang="ts">
  import ConfirmDialog from '#lib/ui/dialog/ConfirmDialog.svelte';
  import { config } from '#lib/config/config.svelte.ts';
  import { log, createLog } from '#lib/telemetry/logger.ts';
  import { session } from '#lib/auth/session.svelte.ts';

  let open = $state(false);
  let pending: { url: string; logUrl: string } | null = $state(null);
  let openInNewTab = $state(false);

  // The next user must not confirm a link opened for the previous one, such as a PFB export.
  session.onEnd(() => {
    open = false;
    pending = null;
  });

  function show(url: string, newTab: boolean, logUrl = url) {
    pending = { url, logUrl };
    openInNewTab = newTab;
    open = true;
    log(createLog('NAVIGATION', 'external_link.warning_shown', { url: logUrl, newTab }));
  }

  /**
   * Opens url in a new tab, behind the external-link confirmation when CONFIRM_EXTERNAL_NAVIGATION
   * is on. logUrl replaces url in telemetry when url carries something that shouldn't be logged.
   */
  export function openExternal(url: string, logUrl = url) {
    if (config.features.confirmExternalNavigation) {
      show(url, true, logUrl);
    } else {
      window.open(url, '_blank', 'noopener,noreferrer');
    }
  }
</script>

<script lang="ts">
  $effect(() => () => {
    open = false;
    pending = null;
  });

  const cfg = $derived(config.branding.externalLinkWarning);
  const title = $derived(cfg.title || `Leaving ${config.branding.applicationName}`);
  const message = $derived(
    cfg.message || `Are you sure you want to leave ${config.branding.applicationName}?`,
  );
  const newTabMessage = $derived(
    cfg.newTabMessage ||
      "You're about to visit an external website, which will open in a new tab in your browser. Your PIC-SURE session will stay open in this tab, so you can return anytime.",
  );

  function intercept(event: MouseEvent) {
    if (event.type === 'auxclick' && event.button !== 1) return;
    const anchor = event.target instanceof Element ? event.target.closest('a[href]') : null;
    if (!(anchor instanceof HTMLAnchorElement) || anchor.hasAttribute('download')) return;
    let url: URL;
    try {
      url = new URL(anchor.href);
    } catch {
      return;
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return;
    if (url.host === window.location.host) return;
    // Capture-phase preventDefault stops navigation, but the anchor's own click
    // handlers still run — a cancelled navigation still emits link_click logs.
    event.preventDefault();
    const newTab =
      anchor.target === '_blank' ||
      event.type === 'auxclick' ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey;
    show(url.href, newTab);
  }

  function proceed() {
    if (!pending) return;
    const { url, logUrl } = pending;
    pending = null;
    log(
      createLog('NAVIGATION', 'external_link.confirmed', {
        url: logUrl,
        newTab: openInNewTab,
      }),
      { keepalive: true },
    );
    if (openInNewTab) {
      window.open(url, '_blank', 'noopener,noreferrer');
    } else {
      window.location.assign(url);
    }
  }

  function cancel() {
    if (!pending) return;
    log(createLog('NAVIGATION', 'external_link.cancelled', { url: pending.logUrl }));
    pending = null;
  }
</script>

<svelte:window onclickcapture={intercept} onauxclickcapture={intercept} />

<ConfirmDialog
  bind:open
  {title}
  cancelLabel={cfg.cancelText || 'Cancel'}
  confirmLabel={cfg.okText || 'OK'}
  onconfirm={proceed}
  oncancel={cancel}
  data-testid="app-external-link-warning"
>
  <p>{openInNewTab ? newTabMessage : message}</p>
</ConfirmDialog>
