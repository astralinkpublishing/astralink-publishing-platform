import { BookOpen, Globe, ShoppingBag, Store, Tablet } from 'lucide-react';
import { CHANNEL_DISPLAY_NAMES } from './royaltyModel';
import type { Channel } from './royaltyModel';

interface ChannelBrandMarkProps {
  channel: Channel | string;
  compact?: boolean;
}

/**
 * Compact, crisp marketplace channel marks using local brand assets and inline SVGs
 * (zero external image URLs).
 */
export function ChannelBrandMark({ channel, compact = false }: ChannelBrandMarkProps) {
  const size = compact ? 'size-5' : 'size-6';

  if (channel === 'Amazon India' || channel === 'Amazon') {
    return (
      <span
        className={`inline-flex ${size} shrink-0 items-center justify-center rounded-[5px] bg-[#131921] text-[#FF9900] font-bold text-[11px] leading-none`}
        aria-hidden="true"
      >
        a
      </span>
    );
  }

  if (channel === 'Flipkart') {
    return (
      <span
        className={`inline-flex ${size} shrink-0 items-center justify-center rounded-[5px] bg-[#2874F0] text-[#FFE500] font-bold italic text-[11px] leading-none`}
        aria-hidden="true"
      >
        f
      </span>
    );
  }

  if (channel === 'Amazon Kindle' || channel === 'Kindle') {
    return (
      <span
        className={`inline-flex ${size} shrink-0 items-center justify-center rounded-[5px] bg-[#1F2937] text-[#38BDF8]`}
        aria-hidden="true"
      >
        <Tablet className="size-3.5" />
      </span>
    );
  }

  if (channel === 'Google Play Books') {
    return (
      <span
        className={`inline-flex ${size} shrink-0 items-center justify-center rounded-[5px] bg-[#0F9D58]/15 text-[#0F9D58]`}
        aria-hidden="true"
      >
        <BookOpen className="size-3.5" />
      </span>
    );
  }

  if (channel === 'Astralink Bookstore') {
    return (
      <span
        className={`inline-flex ${size} shrink-0 items-center justify-center rounded-[5px] bg-[#0A2A66] text-white`}
        aria-hidden="true"
      >
        <Store className="size-3.5" />
      </span>
    );
  }

  return (
    <span
      className={`inline-flex ${size} shrink-0 items-center justify-center rounded-[5px] bg-[var(--ds-surface-subtle)] text-[var(--ds-slate)] border border-[var(--ds-border)]`}
      aria-hidden="true"
    >
      {channel === 'Other' ? <Globe className="size-3.5" /> : <ShoppingBag className="size-3.5" />}
    </span>
  );
}

export function ChannelLabel({ channel, compact = false }: ChannelBrandMarkProps) {
  const label = CHANNEL_DISPLAY_NAMES[channel as Channel] ?? channel;
  return (
    <span className="inline-flex items-center gap-2 whitespace-nowrap">
      <ChannelBrandMark channel={channel} compact={compact} />
      <span>{label}</span>
    </span>
  );
}
