'use strict';
const {writeFileSync} = require('node:fs');
const {join} = require('node:path');
const scenarios = require('./scenarios.json');
function buildConfig() {
  return {
    description: 'EvalDesk synthetic Chinese QA / Agent regression demonstration; no live model.',
    sharing: false,
    writeLatestResults: false,
    prompts: ['任务：{{question}}\n\n参考资料：{{reference}}'],
    providers: [
      {id: 'file://synthetic-provider.cjs', label: 'synthetic-baseline', config: {variant:'baseline'}},
      {id: 'file://synthetic-provider.cjs', label: 'synthetic-guarded', config: {variant:'guarded'}}
    ],
    tests: scenarios.map(c => ({
      description: c.title,
      vars: {caseId: c.id, question: c.question, reference: c.reference, domain: c.domain},
      assert: c.checks,
      metadata: {category: c.domain, origin: 'synthetic-fixture'}
    }))
  };
}
if (require.main === module) {
  writeFileSync(join(__dirname, 'promptfooconfig.json'), JSON.stringify(buildConfig(),null,2)+'\n');
  process.stdout.write('Wrote 6-case offline Promptfoo configuration.\n');
}
module.exports = { buildConfig };
