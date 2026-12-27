import type { AstralIconName } from '../components/icons';

// Canonical three-stage summary of both six-step publishing journeys.
export const PUBLISHING_JOURNEY_STAGES = [
  { id: 'getting-started', title: 'Getting started', description: 'Find the right publishing plan and share your manuscript with us.', icon: 'editorial-desk', offset: 0 },
  { id: 'making-the-book', title: 'Bringing your book to life', description: 'We prepare your book for publication, with your approval at every final proof stage.', icon: 'cover-design', offset: 2 },
  { id: 'reaching-readers', title: 'Reaching your readers', description: 'Release your book, reach readers and stay connected after publication.', icon: 'distribution', offset: 4 },
] as const satisfies readonly { id: string; title: string; description: string; icon: AstralIconName; offset: number }[];
