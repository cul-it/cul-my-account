const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const source = fs.readFileSync(
  path.join(__dirname, '../../app/assets/javascripts/my_account/privacy.js'),
  'utf8'
);

function loadPrivacyScript(document) {
  const context = { document };
  context.window = context;
  vm.runInNewContext(source, context, { filename: 'privacy.js' });
  return context;
}

test('exposes a function that sets blur on every target to the checkbox state', () => {
  const toggle = { checked: true };
  const calls = [[], []];
  const targets = calls.map((targetCalls) => ({
    classList: {
      toggle: (...args) => targetCalls.push(args)
    }
  }));
  const window = loadPrivacyScript({
    getElementById: (id) => {
      assert.equal(id, 'privacy-toggle');
      return toggle;
    },
    querySelectorAll: (selector) => {
      assert.equal(selector, '[data-blur-target]');
      return targets;
    }
  });

  assert.equal(typeof window.toggleBlurredElements, 'function');
  window.toggleBlurredElements();
  toggle.checked = false;
  window.toggleBlurredElements();

  for (const targetCalls of calls) {
    assert.deepEqual(targetCalls, [['blurred', true], ['blurred', false]]);
  }
});

test('does nothing when the privacy checkbox is absent', () => {
  const window = loadPrivacyScript({
    getElementById: () => null,
    querySelectorAll: () => assert.fail('should not query targets without a checkbox')
  });

  assert.doesNotThrow(() => window.toggleBlurredElements());
});
