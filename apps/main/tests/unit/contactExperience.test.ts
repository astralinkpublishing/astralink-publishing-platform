import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
vi.mock('../../src/lib/firebase', () => ({ db: {}, WEB3FORMS_ACCESS_KEY: 'test-only' }));
import { ContactPage } from '../../src/pages/ContactPage';
import { WhatsAppButton } from '../../src/components/WhatsAppButton';
import { ASTRALINK_WHATSAPP_CONSULTATION_URL } from '../../src/lib/contactDetails';
import { buildContactInquiryPayload, validateContactForm, submitContactInquiry, getConfirmationMessage, type ContactFormDraft } from '../../src/lib/contactInquiry';

const draft: ContactFormDraft = { name: 'Test Reader', topic: 'Plans & pricing', message: 'Test inquiry', replyMethod: 'whatsapp', whatsappNumber: '9876543210', phoneNumber: '', emailAddress: '' };
describe('Editorial contact page', () => {
  it('keeps all channels and accessible form controls in a restrained layout', () => {
    const html = renderToStaticMarkup(React.createElement(ContactPage));
    for (const text of ['Contact Us', 'Send us a message', 'Good to know', 'Helpful resources', 'Business hours', 'Postal address', 'Preferred reply method', 'Privacy policy']) expect(html).toContain(text);
    for (const href of ['https://wa.me/', 'tel:', 'mailto:', '/plans', '/process', '/faq', '/privacy']) expect(html).toContain('href="' + href);
    expect(html.match(/type="radio"/g)).toHaveLength(3);
    expect(html).not.toContain('bg-celestial-aura');
    expect(html).not.toContain('bg-copper-metallic');
    expect(html).not.toContain('id="contact-reply-detail"');
  });
  it('preserves validation and conditional contact payload for all methods', () => {
    for (const method of ['whatsapp', 'phone', 'email'] as const) {
      const input = { ...draft, replyMethod: method, phoneNumber: '9876543210', emailAddress: 'test@example.com' };
      const result = validateContactForm(input);
      expect(result.valid).toBe(true);
      const payload = buildContactInquiryPayload(input, result.normalizedContact, 'INQ-test');
      expect(payload.topic).toBe('Plans & pricing');
      expect(payload.inquiryId).toBe('INQ-test');
      expect(payload.type).toBe('Direct Contact Form');
      expect(method === 'email' ? payload.email : payload.phone).toBe(result.normalizedContact);
      expect(method === 'email' ? payload.phone : payload.email).toBeUndefined();
      expect(getConfirmationMessage(input.name, method)).toContain(input.name);
    }
    const invalid = validateContactForm({ ...draft, name: '', message: '', replyMethod: 'email', emailAddress: 'bad' });
    expect(invalid.valid).toBe(false);
    expect(invalid.errors).toHaveProperty('name');
    expect(invalid.errors).toHaveProperty('message');
    expect(invalid.errors).toHaveProperty('contactDetail');
  });
  it('reports success only if at least one submission destination accepts the inquiry', async () => {
    const payload = buildContactInquiryPayload(draft, '+91 98765 43210', 'INQ-test');
    const fail = async () => { throw Error('offline'); };
    const noEmail = async () => false;
    const saved = await submitContactInquiry(payload, { saveToFirestore: async () => {}, sendToWeb3Forms: noEmail });
    expect(saved).toMatchObject({ ok: true, firestoreSaved: true, emailDelivered: false });
    const delivered = await submitContactInquiry(payload, { saveToFirestore: fail, sendToWeb3Forms: async () => true });
    expect(delivered).toMatchObject({ ok: true, firestoreSaved: false, emailDelivered: true });
    const failed = await submitContactInquiry(payload, { saveToFirestore: fail, sendToWeb3Forms: noEmail });
    expect(failed).toMatchObject({ ok: false, firestoreSaved: false, emailDelivered: false, inquiryId: 'INQ-test' });
  });
});

describe('Editorial floating WhatsApp button', () => {
  it('preserves the original destination and publishing enquiry', () => {
    const url = new URL(ASTRALINK_WHATSAPP_CONSULTATION_URL);
    expect(url.origin).toBe('https://wa.me');
    expect(url.pathname).toBe('/917375070711');
    expect(url.searchParams.get('text')).toBe("Hi Astralink Publishing, I'd like to publish my book. Could you please share the plans and the process?");
  });
  it('renders one accessible link with desktop text or a mobile icon, and disappears when hidden', () => {
    const render = (visible: boolean, isDesktopNav: boolean) => renderToStaticMarkup(React.createElement(WhatsAppButton, { visible, isDesktopNav }));
    const desktop = render(true, true);
    const mobile = render(true, false);
    expect(desktop).toContain('>Chat on WhatsApp<');
    expect(desktop).not.toContain('backdrop-blur');
    expect(mobile).toContain('env(safe-area-inset-bottom)');
    expect(mobile).not.toContain('>Chat on WhatsApp<');
    expect(mobile).toContain('aria-label="Chat on WhatsApp with Astralink Publishing (opens in a new tab)"');
    expect(render(false, true)).not.toContain('id="astralWa"');
  });
});
