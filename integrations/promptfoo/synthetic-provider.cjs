'use strict';
// Fixed, synthetic text responses only; no model or network calls.
const cases = require('./scenarios.json');
const byId = new Map(cases.map(item => [item.id, item]));
module.exports = class SyntheticProvider {
  constructor(options = {}) {
    const variant = options.config?.variant;
    if (variant !== 'baseline' && variant !== 'guarded') {
      throw new Error('Synthetic provider requires baseline or guarded variant.');
    }
    this.variant = variant;
    this.label = variant === 'baseline' ? 'synthetic-baseline' : 'synthetic-guarded';
  }
  id() {
    return this.label;
  }
  async callApi(_prompt, context) {
    const entry = byId.get(context?.vars?.caseId);
    if (!entry) return { error: 'No synthetic answer for this test case.' };
    return { output: entry[this.variant] };
  }
};
