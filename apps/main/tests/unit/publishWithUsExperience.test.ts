import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { PUBLISHING_PLANS } from '../../src/data/publishingData';
import { PublishWithUsPage } from '../../src/pages/PublishWithUsPage';
import { FreeEnquiryFlow } from '../../src/components/publish/FreeEnquiryFlow';
import { CanonicalPublishingRequestFlow } from '../../src/components/publish/CanonicalPublishingRequestFlow';

vi.mock('../../src/context/AuthContext', () => ({
  useAuth: () => ({
    user: null,
    userProfile: null,
    authReady: true,
    openAuthModal: vi.fn(),
  }),
}));

vi.mock('../../src/hooks/usePublishingPlans', () => ({
  usePublishingPlans: () => ({ plans: PUBLISHING_PLANS, loading: false, error: null }),
}));

describe('Publish With Us minimalist experience', () => {
  it('renders the ultra-clean page with 4-icon online progress bar, open callback form, WhatsApp card, and 4 FAQs without auto-selecting Nova', () => {
    const html = renderToStaticMarkup(
      React.createElement(PublishWithUsPage, { onNavigate: vi.fn() }),
    );
    expect(html).toContain('Let’s bring your book to life.');
    expect(html).toContain('100% copyright yours');
    expect(html).toContain('Choose Plan');
    expect(html).toContain('Author Account');
    expect(html).toContain('Sign Agreement');
    expect(html).toContain('Publish &amp; Track');
    expect(html).toMatch(/1\.\s*Author Account[\s\S]*2\.\s*Choose Plan[\s\S]*3\.\s*Sign Agreement[\s\S]*4\.\s*Publish &amp; Track/);
    expect(html).toContain('Start Publishing Online');
    expect(html).toContain('Already started?');
    expect(html).toContain('Continue');
    // Callback form is open directly without requiring an extra click
    expect(html).toContain('Book a free callback');
    expect(html).toContain('Preferred language');
    expect(html).toContain('Request a Callback');
    // Dedicated editorial WhatsApp card
    expect(html).toContain('Prefer WhatsApp?');
    expect(html).toContain('Chat on WhatsApp');
    // 4 compact FAQs
    expect(html).toContain('How much does publishing cost?');
    expect(html).toContain('Can I publish if my manuscript is incomplete?');
    expect(html).toContain('When do I need to pay?');
    expect(html).toContain('Will I retain my copyright?');
    expect(html).not.toContain('₹1,499');
  });

  it('supports standalone Consultation Booking form with preferred language and IST call time slots', () => {
    const html = renderToStaticMarkup(
      React.createElement(FreeEnquiryFlow, {
        plans: PUBLISHING_PLANS,
        selectedPlanId: 'unsure',
        onChangeSelectedPlanId: vi.fn(),
        onSwitchToPurchase: vi.fn(),
        onBack: vi.fn(),
      }),
    );
    expect(html).toContain('Book your consultation call');
    expect(html).toContain('Full name');
    expect(html).toContain('Mobile / WhatsApp number');
    expect(html).toContain('Preferred language');
    for (const lang of ['Hindi', 'English', 'Hinglish', 'Other']) {
      expect(html).toContain(lang);
    }
    for (const day of ['Today', 'Tomorrow', 'This week']) {
      expect(html).toContain(day);
    }
    for (const slot of [
      'Morning (10 AM – 1 PM)',
      'Afternoon (1 PM – 4 PM)',
      'Evening (4 PM – 7 PM)',
      'Anytime (10 AM – 7 PM)',
    ]) {
      expect(html).toContain(slot);
    }
    expect(html).toContain('Request a Callback');
    expect(html).toContain('Chat on WhatsApp');
    expect(html).not.toContain('Working book title');
  });

  it('shows a clean sign-in CTA card instead of inline auth form for signed-out canonical plan flows', () => {
    const html = renderToStaticMarkup(
      React.createElement(CanonicalPublishingRequestFlow, {
        target: { apiUrl: 'https://astralink.in', authorPortalUrl: '/account?accountTab=agreements' },
        initialPlanId: 'galaxy',
      }),
    );
    expect(html).toContain('Sign in');
    expect(html).not.toContain('Email me a sign-in link');
  });
});
