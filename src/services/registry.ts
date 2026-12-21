// The engines the application uses. To add an AI provider, implement a contract
// and replace the matching entry; the workflow and views stay the same.
import { parseResume } from '../lib/parseResume';
import { ServiceUnavailableError, type ServiceInfo, type Services } from './contracts';
import { keywordRanker } from './local/ranker';
import { keywordSelector } from './local/selector';

const paraphrasing: ServiceInfo = {
  name: 'AI rewording',
  description: 'Reword bullets for relevance and length without adding or changing facts.',
  engine: 'ai',
  available: false,
};

export const services: Services = {
  ranker: keywordRanker,
  selector: keywordSelector,
  extractor: {
    info: {
      name: 'Rule-based extraction',
      description: 'Recognizes headings, dates, and contact details. You review the result.',
      engine: 'rules',
      available: true,
    },
    extract: async (lines) => parseResume(lines),
  },
  paraphraser: {
    info: paraphrasing,
    paraphrase: async () => {
      throw new ServiceUnavailableError(paraphrasing.name);
    },
  },
};

/** Planned AI services, shown as unavailable in the interface. */
export const plannedAi: ServiceInfo[] = [
  {
    name: 'AI relevance ranking',
    description: 'Judge relevance by meaning instead of shared keywords.',
    engine: 'ai',
    available: false,
  },
  {
    name: 'AI content selection',
    description: 'Weigh which experience makes the strongest case for a role.',
    engine: 'ai',
    available: false,
  },
  paraphrasing,
  {
    name: 'AI resume extraction',
    description: 'Read unusual layouts that fixed rules misinterpret.',
    engine: 'ai',
    available: false,
  },
];
