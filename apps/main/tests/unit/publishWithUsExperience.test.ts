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
  it('renders PublishWithUsTrustExperience with Start Online / Free Consultation toggle, 3 trust pillars, promo code apply, and 4 FAQs', () => {
    const html = renderToStaticMarkup(
      React.createElement(PublishWithUsPage, { onNavigate: vi.fn() }),
    );
    expect(html).toContain('Publish With Astralink');
    expect(html).toContain('Start Online');
    expect(html).toContain('Free Consultation');
    expect(html).toContain('₹0 Payment Before Agreement');
    expect(html).toContain('Try Sample Design First');
    expect(html).toContain('Get Free Sample on WhatsApp');
    expect(html).toContain('15-Day 100% Money-Back');
    expect(html).toContain('Apply Promo Code');
    expect(html).toContain('Request Custom Agreement — ₹0 Today');
    expect(html).toContain('Already started?');
    expect(html).toContain('Continue');
    // 4 compact FAQs
    expect(html).toContain('How much does publishing cost?');
    expect(html).toContain('Can I publish if my manuscript is incomplete?');
    expect(html).toContain('When do I need to pay?');
    expect(html).toContain('Will I retain my copyright?');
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
