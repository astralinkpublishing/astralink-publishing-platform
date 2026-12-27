import { FAQ_CATEGORIES, type FaqCategory } from '../data/publishingData';

export const FAQ_TOPIC_LABELS: Record<string, string> = {
  'getting-started': 'Getting started',
  'plans-pricing': 'Plans & pricing',
  'timeline-revisions': 'Timeline & revisions',
  'royalties-portal': 'Royalties & payments',
  'isbn-copyright': 'ISBN & author rights',
  distribution: 'Book distribution',
  'refunds-support': 'Refunds & support',
};

export const FAQ_TOTAL = FAQ_CATEGORIES.reduce((sum, category) => sum + category.items.length, 0);
const aliases: Record<string, string[]> = {
  cost: ['price', 'charges', 'pricing', 'fee'],
  pricing: ['price', 'charges', 'cost'],
  tax: ['gst'],
  payout: ['royalty', 'royalties', 'disbursed'],
  earnings: ['royalty', 'royalties', 'profit', 'revenue'],
  login: ['sign in', 'sign up', 'credentials', 'portal'],
  signin: ['sign in', 'login', 'credentials'],
  password: ['credentials', 'login'],
  shipping: ['delivery', 'dispatch'],
  delivery: ['shipping', 'dispatch'],
  duration: ['timeline', 'working days', 'how long'],
  time: ['timeline', 'working days', 'how long'],
  corrections: ['revisions', 'changes', 'updates'],
  cancellation: ['cancel', 'refund'],
  refund: ['cancellation', 'cancel'],
  rights: ['copyright', 'ownership'],
  ebook: ['digital', 'kindle'],
  paperback: ['print', 'printed'],
  handwritten: ['typing', 'manuscript'],
  support: ['contact', 'whatsapp', 'help'],
};
const normalize = (value: string) => value.toLowerCase().normalize('NFKC').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const stop = new Set(['how','do','i','can','my','the','a','an','is','to','of','for','what','and','with','me','you','your']);
export function searchFAQs(query: string, categoryId = 'all'): FaqCategory[] {
  const normalized = normalize(query);
  const allWords = normalized.split(' ').filter(Boolean);
  const meaningful = allWords.filter(word => !stop.has(word));
  const terms = meaningful.length ? meaningful : allWords;
  return FAQ_CATEGORIES.filter(category => categoryId === 'all' || category.id === categoryId)
    .map(category => {
      const items = category.items.map(item => {
        const question = normalize(item.question);
        const answer = normalize(item.answer);
        const topic = normalize(category.title + ' ' + (FAQ_TOPIC_LABELS[category.id] || ''));
        const id = normalize(item.qNum);
        let score = 0;
        for (const term of terms) {
          const options = [term, ...(aliases[term] || [])];
          const strength = question.includes(term) || id === term ? 5
            : answer.includes(term) ? 3
            : options.some(value => question.includes(value) || answer.includes(value)) ? 2
            : options.some(value => topic.includes(value)) ? 1 : 0;
          if (!strength) return { item, score: -1 };
          score += strength;
        }
        if (normalized && question.includes(normalized)) score += 8;
        return { item, score };
      }).filter(result => result.score >= 0).sort((a,b) => b.score - a.score).map(result => result.item);
      return { ...category, items };
    }).filter(category => category.items.length > 0);
}
