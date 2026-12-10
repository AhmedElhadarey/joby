/**
 * Skill name normalization.
 *
 * This carries the weight that embeddings would otherwise carry (ADR-0003): a
 * BM25 filter cannot know that "K8s" and "Kubernetes" are the same thing, so
 * the synonym table has to. Adding an alias here is cheap and immediately
 * improves both the pre-filter and the skills score.
 */

/** Canonical form → the aliases that should collapse into it. */
const SYNONYMS: Record<string, string[]> = {
  javascript: ["js", "ecmascript", "es6", "es2015"],
  typescript: ["ts"],
  "node.js": ["node", "nodejs"],
  "react": ["react.js", "reactjs"],
  "next.js": ["next", "nextjs"],
  "vue.js": ["vue", "vuejs"],
  "angular": ["angularjs", "angular.js"],
  kubernetes: ["k8s", "k8"],
  docker: ["containers", "containerisation", "containerization"],
  postgresql: ["postgres", "psql", "postgre"],
  mysql: ["my sql"],
  "microsoft sql server": ["mssql", "sql server", "t-sql", "tsql"],
  mongodb: ["mongo"],
  "c#": ["csharp", "c sharp"],
  "c++": ["cpp", "cplusplus"],
  "ci/cd": ["cicd", "continuous integration", "continuous delivery", "continuous deployment"],
  "rest api": ["rest", "restful", "restful api", "rest apis"],
  graphql: ["graph ql"],
  aws: ["amazon web services"],
  gcp: ["google cloud", "google cloud platform"],
  azure: ["microsoft azure"],
  "github actions": ["gh actions"],
  playwright: ["playwright test", "ms playwright"],
  selenium: ["selenium webdriver", "webdriver", "selenium ide"],
  cypress: ["cypress.io"],
  jmeter: ["apache jmeter"],
  postman: ["postman api"],
  jira: ["atlassian jira"],
  "azure devops": ["ado", "vsts", "tfs"],
  salesforce: ["sfdc", "force.com"],
  "sales cloud": ["salesforce sales cloud"],
  "test automation": ["automated testing", "automation testing", "qa automation"],
  "manual testing": ["manual qa"],
  "performance testing": ["load testing", "stress testing"],
  "api testing": ["api test", "service testing"],
  istqb: ["istqb ctfl", "istqb certified"],
  python: ["python3", "py"],
  java: ["java se", "core java"],
  golang: ["go lang", "go"],
  terraform: ["hcl"],
  kafka: ["apache kafka"],
  elasticsearch: ["elastic search", "elk"],
  redis: ["redis cache"],
  nestjs: ["nest.js", "nest"],
  "spring boot": ["springboot", "spring"],
  ".net": ["dotnet", "dot net", ".net core"],
};

/** alias → canonical, built once. */
const ALIAS_TO_CANONICAL: Map<string, string> = (() => {
  const map = new Map<string, string>();
  for (const [canonical, aliases] of Object.entries(SYNONYMS)) {
    map.set(canonical, canonical);
    for (const alias of aliases) map.set(alias, canonical);
  }
  return map;
})();

/**
 * Canonical form of a skill name. Preserves meaningful punctuation — "c++" and
 * "c" are different skills, and ".net" is not "net".
 */
export function normalizeSkill(raw: string): string {
  const cleaned = raw
    .toLowerCase()
    .trim()
    .replace(/[‘’“”]/g, "")
    .replace(/\s+/g, " ")
    .replace(/[(),;:]/g, "")
    .replace(/\s*\/\s*/g, "/")
    .trim();

  return ALIAS_TO_CANONICAL.get(cleaned) ?? cleaned;
}

/** Display form for a normalized skill, preferring the canonical spelling. */
const DISPLAY_OVERRIDES: Record<string, string> = {
  javascript: "JavaScript",
  typescript: "TypeScript",
  "node.js": "Node.js",
  "next.js": "Next.js",
  "vue.js": "Vue.js",
  kubernetes: "Kubernetes",
  postgresql: "PostgreSQL",
  mysql: "MySQL",
  mongodb: "MongoDB",
  "c#": "C#",
  "c++": "C++",
  "ci/cd": "CI/CD",
  "rest api": "REST API",
  graphql: "GraphQL",
  aws: "AWS",
  gcp: "GCP",
  azure: "Azure",
  "azure devops": "Azure DevOps",
  jmeter: "JMeter",
  istqb: "ISTQB",
  salesforce: "Salesforce",
  "sales cloud": "Sales Cloud",
  nestjs: "NestJS",
  ".net": ".NET",
  "microsoft sql server": "Microsoft SQL Server",
};

export function displaySkill(normalized: string): string {
  if (DISPLAY_OVERRIDES[normalized]) return DISPLAY_OVERRIDES[normalized];
  return normalized
    .split(" ")
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

/** Normalizes and de-duplicates a list of raw skill names. */
export function normalizeSkills(raw: string[]): string[] {
  const seen = new Set<string>();
  for (const item of raw) {
    const normalized = normalizeSkill(item);
    if (normalized.length > 0) seen.add(normalized);
  }
  return [...seen];
}

/* -------------------------------------------------------------------------- */
/* Known-skill vocabulary                                                     */
/* -------------------------------------------------------------------------- */

/**
 * Terms recognised as discrete skills.
 *
 * Used both to extract skills from postings and to decide whether a phrase like
 * "5+ years of experience in software quality assurance" names a technology
 * (which the candidate may simply lack) or a general field (which is a
 * total-experience requirement). Getting that distinction wrong penalises
 * candidates for requirements they actually meet.
 */
export const SKILL_VOCABULARY = [
  "javascript", "typescript", "node.js", "react", "next.js", "vue.js", "angular",
  "python", "java", "kotlin", "swift", "go", "golang", "rust", "ruby", "php",
  "c#", "c++", ".net", "spring boot", "django", "flask", "fastapi", "nestjs",
  "express", "graphql", "rest api", "grpc", "kafka", "rabbitmq", "redis",
  "postgresql", "mysql", "microsoft sql server", "mongodb", "elasticsearch",
  "dynamodb", "aws", "gcp", "azure", "docker", "kubernetes", "terraform",
  "ansible", "jenkins", "github actions", "gitlab ci", "ci/cd", "linux",
  "selenium", "playwright", "cypress", "jmeter", "postman", "insomnia",
  "appium", "testng", "junit", "pytest", "jest", "vitest", "cucumber",
  "test automation", "manual testing", "performance testing", "api testing",
  "regression testing", "load testing", "istqb", "jira", "azure devops",
  "trello", "qmetry", "zephyr", "testrail", "salesforce", "sales cloud",
  "service cloud", "apex", "sql", "nosql", "microservices", "agile", "scrum",
  "kanban", "git", "figma", "unity", "android", "ios", "react native",
  "flutter", "tableau", "power bi", "spark", "airflow", "dbt", "snowflake",
] as const;

const KNOWN_SKILLS = new Set<string>([
  ...SKILL_VOCABULARY,
  ...Object.keys(SYNONYMS),
]);

/** True when a phrase names a discrete skill rather than a general field. */
export function isKnownSkill(raw: string): boolean {
  return KNOWN_SKILLS.has(normalizeSkill(raw));
}

/** Vocabulary terms pre-tokenised once, longest first so specifics win. */
const VOCABULARY_TOKENS: Array<{ term: string; tokens: string[] }> = [
  ...KNOWN_SKILLS,
]
  .map((term) => ({ term, tokens: term.split(/[\s/]+/).filter(Boolean) }))
  .sort((a, b) => b.tokens.length - a.tokens.length);

/**
 * Maps a descriptive skill phrase onto the canonical vocabulary.
 *
 * A CV analysed by a language model yields phrases as they were written —
 * "Salesforce Sales Cloud testing", "API integration testing" — while postings
 * are matched against canonical names. Without this, a candidate's strongest
 * skills read as missing because the two sides never share a string.
 *
 * One phrase can legitimately yield several canonical skills. A phrase that
 * matches nothing is kept verbatim, so genuinely novel skills are not lost.
 */
export function expandSkillPhrase(raw: string): string[] {
  const normalized = normalizeSkill(raw);
  if (KNOWN_SKILLS.has(normalized)) return [normalized];

  const phraseTokens = new Set(normalized.split(/[\s/]+/).filter(Boolean));
  if (phraseTokens.size === 0) return [];

  const found: string[] = [];
  for (const { term, tokens } of VOCABULARY_TOKENS) {
    // Every token of the canonical term must appear in the phrase, so
    // "api integration testing" yields "api testing" but "quality assurance"
    // does not spuriously yield "manual testing".
    if (tokens.every((token) => phraseTokens.has(token))) {
      found.push(term);
    }
  }

  // Drop a term that is wholly contained in a longer one already matched:
  // "salesforce sales cloud testing" should not yield both "sales cloud" and
  // a redundant subset of it.
  const kept = found.filter(
    (term) =>
      !found.some(
        (other) =>
          other !== term &&
          other.length > term.length &&
          other.split(/[\s/]+/).includes(term),
      ),
  );

  return kept.length > 0 ? kept : [normalized];
}

/* -------------------------------------------------------------------------- */
/* Job titles                                                                 */
/* -------------------------------------------------------------------------- */

/**
 * Title abbreviations, expanded before comparison.
 *
 * Without this, "QA Automation Engineer" and "Quality Assurance Engineer" share
 * no tokens and score zero similarity — which silently sank the best match in
 * the corpus below the display threshold.
 */
const TITLE_EXPANSIONS: Array<[RegExp, string]> = [
  // Spelling variants are not different roles. Live feeds write all three
  // forms for the same job, and a title that cannot be compared is a title
  // that never counts as evidence. These run before the short abbreviations
  // below, or "Dev Ops" would be taken apart as "dev" and "ops" first.
  [/\bfull[- ]?stack\b/gi, "full stack"],
  [/\bfront[- ]?end\b/gi, "front end"],
  [/\bback[- ]?end\b/gi, "back end"],
  [/\bdev[- ]?ops\b/gi, "dev ops"],
  [/\bqa\b/gi, "quality assurance"],
  [/\bqc\b/gi, "quality control"],
  [/\bsdet\b/gi, "software development engineer in test"],
  [/\bswe\b/gi, "software engineer"],
  [/\bdev\b/gi, "developer"],
  [/\bops\b/gi, "operations"],
  [/\bsre\b/gi, "site reliability engineer"],
  [/\bpm\b/gi, "product manager"],
  [/\bui\/ux\b/gi, "user interface user experience"],
  [/\bml\b/gi, "machine learning"],
  [/\bqa\/qc\b/gi, "quality assurance quality control"],
];

export function expandTitle(title: string): string {
  let expanded = title;
  for (const [pattern, replacement] of TITLE_EXPANSIONS) {
    expanded = expanded.replace(pattern, replacement);
  }
  return expanded;
}

/**
 * Title text reduced to comparable words.
 *
 * The feed's search box compared raw strings, so typing "fullstack" matched
 * only titles spelled that way and silently skipped "Full Stack" and
 * "Full-Stack" — the same role written three ways. Expansion plus punctuation
 * folding makes all three one query.
 */
export function normalizeTitleText(value: string): string {
  return expandTitle(value.toLowerCase())
    .replace(/[^a-z0-9+#.]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Title words that say nothing about what a job is.
 *
 * "Senior Test Engineer" and "Test" share a token, and "Chief Steward" and
 * "QA Lead" share "lead" once expanded. Overlap on these words alone is not
 * evidence that two roles are the same kind of work.
 */
const GENERIC_TITLE_TOKENS = new Set([
  "senior", "junior", "mid", "level", "staff", "principal", "chief", "head",
  "lead", "leader", "manager", "management", "engineer", "engineering",
  "developer", "specialist", "analyst", "consultant", "officer", "associate",
  "assistant", "executive", "coordinator", "administrator", "technician",
  "test", "tester", "testing", "remote", "hybrid", "onsite", "contract",
  "full", "time", "part", "intern", "internship", "graduate", "expert",
  "professional", "team", "software", "technical", "tech", "it", "and", "of",
  "independent", "freelance", "contractor",
  "the", "for", "with", "in", "at", "a", "an", "de", "der", "die", "das",
  "und", "m", "w", "d", "f", "x",
]);

/**
 * Meaningful words in a job title, with the generic ones removed.
 *
 * Used to decide whether a posting has anything at all to do with the
 * candidate — not to score how well it fits.
 */
export function meaningfulTitleTokens(title: string): Set<string> {
  return new Set(
    expandTitle(title.toLowerCase())
      .split(/[^a-z0-9+#.]+/)
      .filter((token) => token.length > 1 && !GENERIC_TITLE_TOKENS.has(token)),
  );
}
