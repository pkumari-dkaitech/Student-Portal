/**
 * Semantic healthcare / life-sciences domain classification (rule-based, no hardcoded single-topic gates).
 * Supports clinical medicine, neuroscience, psychology & behavioral sciences, public health, and related fields.
 */

const STOP = new Set([
  "a", "an", "the", "and", "or", "for", "on", "in", "to", "of", "me", "my", "is", "are", "what", "how",
  "give", "get", "papers", "paper", "research", "studies", "study", "recent", "latest", "from", "about",
  "please", "can", "you", "tell", "explain", "fetch", "find", "show",
]);

/** @type {Record<string, { label: string, terms: string[] }>} */
export const HEALTH_DOMAIN_PROFILES = {
  clinical_medicine: {
    label: "Clinical medicine",
    terms: [
      "cardiology", "diabetes", "hypertension", "asthma", "pneumonia", "sepsis", "anemia", "cancer",
      "oncology", "surgery", "nephrology", "hepatology", "gynecology", "obstetrics", "pediatrics",
      "dermatology", "rheumatology", "endocrinology", "infectious", "antibiotic", "diagnosis",
      "pathophysiology", "pharmacology", "mbbs", "clerkship", "patient", "hospital", "icu",
    ],
  },
  neuroscience: {
    label: "Neuroscience",
    terms: [
      "neuroscience", "neuron", "synapse", "synaptic", "cortex", "hippocampus", "hippocampal", "fmri", "eeg", "neuroimaging",
      "plasticity",
      "stroke", "epilepsy", "alzheimer", "parkinson", "multiple sclerosis", "neuropathy", "cns",
      "neurotransmitter", "dopamine", "serotonin", "glial", "axon", "brain", "spinal", "neurology",
    ],
  },
  psychology_behavioral: {
    label: "Psychology & behavioral sciences",
    terms: [
      "psychology", "psychiatric", "psychiatry", "mental health", "depression", "anxiety", "ptsd",
      "cognitive behavioral", "cbt", "psychotherapy", "counseling", "stress", "resilience", "adhd",
      "autism", "schizophrenia", "bipolar", "wellbeing", "well-being", "behavioral", "behavioural",
      "emotion", "motivation", "personality", "developmental psychology", "social psychology",
      "psychometrics", "mindfulness", "substance use", "addiction",
    ],
  },
  public_health: {
    label: "Public health",
    terms: [
      "public health", "epidemiology", "population health", "health equity", "vaccination", "immunization",
      "outbreak", "surveillance", "health policy", "social determinants", "morbidity", "mortality",
      "global health", "community health", "environmental health", "occupational health", "nutrition policy",
    ],
  },
  interdisciplinary: {
    label: "Interdisciplinary health",
    terms: [
      "bioethics", "health informatics", "digital health", "telemedicine", "genomics", "precision medicine",
      "machine learning", "ai in health", "health economics", "implementation science", "systems biology",
      "one health", "biostatistics", "clinical research", "translational",
    ],
  },
  basic_science: {
    label: "Biomedical basic science",
    terms: [
      "physiology", "anatomy", "histology", "biochemistry", "immunology", "microbiology", "cell biology",
      "molecular", "genetics", "metabolism", "pathology", "pharmacokinetics",
    ],
  },
};

const RESEARCH_INTENT =
  /\b(?:research|reserch|papers?|pprs?|publications?|pubmed|evidence(?:-based)?|literature|journals?|citations?|sources?|studies|clinical trials?|randomi[sz]ed|rcts?|systematic reviews?|meta-?analys(?:is|es)|guidelines?|recent findings?|latest (?:findings?|studies|research)|fetch)\b/i;

function tokenize(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s\-/]/gu, " ")
    .split(/\s+/)
    .filter((t) => t.length > 2 && !STOP.has(t));
}

/**
 * @returns {Record<string, number>} normalized 0–1 scores per domain key
 */
export function scoreHealthcareDomains(text) {
  const tokens = tokenize(text);
  const blob = ` ${tokens.join(" ")} `;
  const scores = {};
  for (const [key, profile] of Object.entries(HEALTH_DOMAIN_PROFILES)) {
    let hits = 0;
    for (const term of profile.terms) {
      const needle = term.toLowerCase();
      if (needle.includes(" ")) {
        if (blob.includes(` ${needle} `) || String(text).toLowerCase().includes(needle)) hits += 2;
      } else if (tokens.includes(needle) || blob.includes(` ${needle} `)) hits += 1;
    }
    scores[key] = Math.min(1, hits / 4);
  }
  return scores;
}

export function primaryHealthcareDomain(text) {
  const scores = scoreHealthcareDomains(text);
  const ranked = Object.entries(scores).sort((a, b) => b[1] - a[1]);
  const [key, score] = ranked[0] || ["", 0];
  if (!key || score < 0.2) return null;
  return { key, score, label: HEALTH_DOMAIN_PROFILES[key].label };
}

export function isHealthcareLearningQuery(query, rawUtterance = query) {
  const q = String(query || "").trim();
  const raw = String(rawUtterance || "").trim();
  if (!q && !raw) return false;
  if (/^(?:hi|hello|hey|thanks|thank you|bye)[.!? ]*$/i.test(q)) return false;
  if (/^(?:what can you do|who are you|your capabilities|help me use ava)\b/i.test(raw)) return false;

  const scores = scoreHealthcareDomains(`${q} ${raw}`);
  const maxScore = Math.max(0, ...Object.values(scores));
  if (maxScore >= 0.2) return true;

  if (RESEARCH_INTENT.test(raw) && tokenize(q).length >= 1) return true;
  if (tokenize(q).length >= 2 && /\b(health|medical|clinical|biomedical|patient|disease|therapy|treatment)\b/i.test(q)) {
    return true;
  }
  return false;
}

export function suggestedResearchAreas(text) {
  const scores = scoreHealthcareDomains(text);
  return Object.entries(scores)
    .filter(([, s]) => s >= 0.2)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4)
    .map(([key]) => HEALTH_DOMAIN_PROFILES[key].label);
}

export function broadHealthResearchQuery(seedText = "") {
  const primary = primaryHealthcareDomain(seedText);
  if (primary) return `${primary.label} recent peer-reviewed research`;
  return "health sciences biomedical research";
}