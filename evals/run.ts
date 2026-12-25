/**
 * Single-command reproducible evaluation runner (npm run eval).
 * Saves JSON results to evals/results.json and prints summary metrics.
 */
import fs from 'node:fs';
import path from 'node:path';
import { runGoldenEvaluation } from '../src/core/evaluator';

async function main() {
  const result = await runGoldenEvaluation();
  const outDir = path.resolve(process.cwd(), 'evals');
  fs.mkdirSync(outDir, { recursive: true });
  const outFile = path.join(outDir, 'results.json');
  fs.writeFileSync(outFile, JSON.stringify(result, null, 2), 'utf-8');

  console.log(`\nTruthCV Golden Evaluation Complete (${result.totalCases} cases: ${result.pathACount} Path A, ${result.pathBCount} Path B)`);
  console.log(`Winner: ${result.winner} | Judge Agreement: ${result.judgeAgreementPercent}% (${result.humanLabeledCount} labeled)\n`);
  console.table(
    result.configs.map((c) => ({
      Configuration: c.name,
      'Fab Rate %': c.fabricationRatePercent,
      'Fact Pres %': c.factPreservationPercent,
      'ATS Avg': c.atsAfterAvg,
      'Quality /5': c.qualityRubricScore,
      'Latency ms': c.avgLatencyMs,
      'Planted Caught': c.plantCaughtCount,
    }))
  );
  console.log(`\nSaved to ${outFile}`);
}

main();
