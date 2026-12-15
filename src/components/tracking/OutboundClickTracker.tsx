'use client';
import { useEffect } from 'react';
import { pushEvent } from '@/lib/tracking/events';
import { providerClickProperties } from '@/lib/tracking/provider-click';
import { safeHost } from '@/lib/tracking/privacy';
import { vercelEvent } from '@/lib/tracking/vercel-events';

export default function OutboundClickTracker() {
  useEffect(() => {
    const handleClick = (event: MouseEvent) => {
      if (event.type === 'auxclick' && event.button !== 1) return;
      const link = (event.target as Element)?.closest?.('a');
      if (!link) return;
      const container = link.closest('[data-provider-id]');
      const placement = link.getAttribute('data-placement') || container?.getAttribute('data-placement');
      const href = link.getAttribute('href') || '';
      // Vercel action counts run on every visit. Never send the number or address.
      if (/^tel:/i.test(href)) vercelEvent('Phone click', { placement });
      else if (/^mailto:/i.test(href)) vercelEvent('Email click');
      else {
        try {
          const url = new URL(href, window.location.href);
          if (/^https?:$/.test(url.protocol) && url.hostname !== window.location.hostname) vercelEvent('Outbound click', { host: safeHost(url.href), placement });
        } catch { /* Not a link we count. */ }
      }
      const properties = providerClickProperties(link.getAttribute('href'), window.location.origin, {
        link_purpose: link.closest('[data-link-purpose]')?.getAttribute('data-link-purpose'),
        provider_id: container?.getAttribute('data-provider-id'),
        category: link.getAttribute('data-category') || container?.getAttribute('data-category'),
        placement,
      });
      if (properties) pushEvent('provider_click', properties);
    };
    document.addEventListener('click', handleClick, { capture: true });
    document.addEventListener('auxclick', handleClick, { capture: true });
    return () => {
      document.removeEventListener('click', handleClick, { capture: true });
      document.removeEventListener('auxclick', handleClick, { capture: true });
    };
  }, []);
  return null;
}
