import type { SubscriberConfig } from '@medusajs/framework'

// Main's verified payment ledger owns invoicing. A Medusa capture is not a second accounting event.
export default async function onCapture(): Promise<void> {}
export const config: SubscriberConfig = {event:'payment.captured'}
