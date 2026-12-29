// One score (0–100) per report section.
//
// When a tool measured the section directly (Lighthouse/PageSpeed category
// scores, GTmetrix performance), the section uses that tool score. Otherwise
// the score drops with each finding, but gently: it never hits 0 just because
// a few medium issues were found, which used to make Speed or ADA read 0
// while GTmetrix said 94%.

type ScoredFinding = {
  severity: "CRITICAL" | "HIGH" | "MEDIUM" | "LOW" | "INFO";
  title: string;
  evidence?: unknown;
};

const WEIGHTS = { CRITICAL: 35, HIGH: 25, MEDIUM: 14, LOW: 7, INFO: 0 } as const;

export function getSectionScore(findings: ScoredFinding[] | undefined) {
  const list = findings ?? [];
  const toolScores = list.map(getToolScore).filter((score): score is number => score !== null);

  if (toolScores.length > 0) {
    return Math.round(toolScores.reduce((sum, score) => sum + score, 0) / toolScores.length);
  }

  const penalty = list.reduce((total, finding) => total + WEIGHTS[finding.severity], 0);
  return Math.round(100 * Math.exp(-penalty / 120));
}

function getToolScore(finding: ScoredFinding): number | null {
  const evidence = (finding.evidence ?? {}) as Record<string, unknown>;

  if (evidence.provider === "Lighthouse" && / score$/.test(finding.title) && typeof evidence.score === "number") {
    return clamp(evidence.score);
  }

  if (finding.title.startsWith("GTmetrix grade") && typeof evidence.performance_score === "number") {
    return clamp(evidence.performance_score);
  }

  return null;
}

function clamp(value: number) {
  return Math.max(0, Math.min(100, value));
}

export function severityWeight(severity: ScoredFinding["severity"]) {
  return WEIGHTS[severity];
}
