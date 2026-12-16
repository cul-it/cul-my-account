const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const source = fs.readFileSync(
  path.join(__dirname, '../../app/assets/javascripts/my_account/account.js'),
  'utf8'
);

function setup(selectedIds, cancelResult) {
  const rows = [];
  const selectAll = { checked: true, indeterminate: false };
  const pendingTab = { textContent: '' };
  const pendingPanel = {
    children: [],
    querySelector: (selector) => selector === 'input.select-all' ? selectAll : null,
    querySelectorAll: () => rows.map((row) => row.checkbox).filter((checkbox) => !checkbox.disabled),
    replaceChildren(...children) { this.children = children; }
  };
  const flash = {
    children: [],
    replaceChildren(...children) { this.children = children; }
  };
  const spinners = [{
    classList: {
      added: [],
      add(value) { this.added.push(value); },
      remove() {}
    }
  }];
  const cancelButton = { setAttribute(name, value) { this[name] = value; } };

  selectedIds.forEach((id) => {
    const checkbox = { id, checked: true };
    rows.push({
      id,
      checkbox,
      removed: false,
      remove() {
        this.removed = true;
        rows.splice(rows.indexOf(this), 1);
      }
    });
  });

  const document = {
    addEventListener: () => {},
    querySelector: (selector) => {
      if (selector === 'meta[name="csrf-token"]') return { content: 'token' };
      if (selector === '#main-flashes') return flash;
      if (selector === '#pendingTab') return pendingTab;
      if (selector === '#pending-requests') return pendingPanel;
      if (selector === '.tab-pane.active') return { id: 'pending-requests' };
      if (selector === '#cancel') {
        return cancelButton;
      }
      throw new Error(`Unexpected selector: ${selector}`);
    },
    querySelectorAll: (selector) => {
      if (selector === '#pending-requests tr.item input[type="checkbox"]:checked:not(:disabled):not(.select-all)') {
        return rows.map((row) => row.checkbox).filter((checkbox) => checkbox.checked && !checkbox.disabled);
      }
      if (selector === '#pending-requests tr.item') return rows;
      if (selector === '#pending-requests #request-loading-spinner') return spinners;
      throw new Error(`Unexpected selector: ${selector}`);
    },
    getElementById: (id) => id === 'pending-requests'
      ? pendingPanel
      : rows.find((row) => row.id === id),
    createElement: (tagName) => ({
      tagName,
      className: '',
      textContent: '',
      children: [],
      attributes: {},
      append(...children) { this.children.push(...children); },
      setAttribute(name, value) { this.attributes[name] = value; }
    }),
    createTextNode: (text) => ({ textContent: text })
  };
  const requests = [];
  const context = {
    document,
    window: { scrollTo() {} },
    fetch: async (url, options) => {
      const body = JSON.parse(options.body);
      requests.push({ url, body });
      return jsonResponse(cancelResult(body.requestId));
    }
  };

  vm.runInNewContext(source, context, { filename: 'account.js' });
  const account = vm.runInContext('account', context);
  const setActionButtonState = account.setActionButtonState;
  account.setActionButtonState = () => {};
  account.logError = (message) => { throw new Error(message); };
  return { account, cancelButton, flash, pendingPanel, pendingTab, requests, rows, selectAll, spinners, setActionButtonState };
}

function jsonResponse(data) {
  return { ok: true, json: async () => data };
}

test('cancels selected requests, removes successes, and reports partial failures', async () => {
  const { account, flash, pendingTab, requests, rows, spinners } = setup(
    ['request-1', 'request-2'],
    (id) => id === 'request-1'
      ? { code: 204 }
      : { code: 400, error: { errors: [{ message: 'Request cannot be cancelled' }] } }
  );

  await account.cancelItems();

  assert.deepEqual(requests.map(({ url, body }) => [url, body]), [
    ['/myaccount/ajax_cancel', { requestId: 'request-1' }],
    ['/myaccount/ajax_cancel', { requestId: 'request-2' }]
  ]);
  assert.equal(rows.some((row) => row.id === 'request-1'), false);
  assert.equal(rows.some((row) => row.id === 'request-2'), true);
  assert.equal(pendingTab.textContent, 'Pending requests (1)');
  assert.equal(flash.children[0].className, 'alert alert-dismissible alert-warning');
  assert.equal(flash.children[0].children[1].textContent, 'Some requests could not be cancelled');
  assert.deepEqual(spinners[0].classList.added, ['d-none']);
});

test('shows the empty state when all selected requests are cancelled', async () => {
  const { account, pendingPanel, pendingTab } = setup(
    ['request-1'],
    () => ({ code: 204 })
  );

  await account.cancelItems();

  assert.equal(pendingTab.textContent, 'Pending requests (0)');
  assert.equal(pendingPanel.children[0].className, 'no-results');
  assert.equal(pendingPanel.children[0].textContent, 'You have no pending requests.');
});

test('cancels a duplicated request ID once and removes duplicate rows', async () => {
  const { account, requests, rows, pendingTab } = setup(
    ['duplicate-request', 'duplicate-request'],
    () => ({ code: 204 })
  );

  await account.cancelItems();

  assert.equal(requests.length, 1);
  assert.equal(rows.length, 0);
  assert.equal(pendingTab.textContent, 'Pending requests (0)');
});

test('prevents a second cancellation and restores the button after failure', async () => {
  const { account, cancelButton, setActionButtonState } = setup(['request-1'], () => ({ code: 204 }));
  account.setActionButtonState = setActionButtonState;
  account.setFlash = () => {};
  let rejectCancellation;
  let calls = 0;
  account.cancelRequest = () => {
    calls += 1;
    return new Promise((resolve, reject) => { rejectCancellation = reject; });
  };

  const cancellation = account.cancelItems();
  assert.equal(cancelButton.disabled, true);
  account.setActionButtonState('pending-requests');
  assert.equal(cancelButton.disabled, true);
  await account.cancelItems();
  assert.equal(calls, 1);
  rejectCancellation(new Error('Cancellation failed'));
  await cancellation;
  assert.equal(cancelButton.disabled, false);
  assert.equal(cancelButton['aria-disabled'], 'false');
});

test('preserves the incomplete-results warning when the last visible request is cancelled', async () => {
  const { account, pendingPanel } = setup(['request-1'], () => ({ code: 204 }));
  const warning = { textContent: 'Some requests could not be loaded' };
  const querySelector = pendingPanel.querySelector;
  pendingPanel.querySelector = (selector) => selector === '.alert-warning' ? warning : querySelector(selector);

  await account.cancelItems();

  assert.equal(pendingPanel.children[0], warning);
});

test('updates select-all when a cancellation leaves unselected requests', async () => {
  const { account, rows, selectAll } = setup(['request-1', 'request-2'], () => ({ code: 204 }));
  rows[1].checkbox.checked = false;

  await account.cancelRequest('request-1');

  assert.equal(selectAll.checked, false);
  assert.equal(selectAll.indeterminate, false);
});
