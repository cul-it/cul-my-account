const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const source = fs.readFileSync(
  path.join(__dirname, '../../app/assets/javascripts/my_account/account.js'),
  'utf8'
);

function setup(selectedIds) {
  const rows = new Map();
  const statuses = [];
  const spinners = [];
  const flash = { children: [], replaceChildren(...children) { this.children = children; } };
  const selectAll = { checked: true, indeterminate: false };
  const selectedCheckboxes = selectedIds.map((id) => {
    const checkbox = { id, checked: true };
    const status = {
      children: [],
      replaceChildren(...children) {
        this.children = children;
        statuses.push({ id, child: children[0] });
      }
    };
    const dateCell = { dataset: { timestamp: '2024-01-01' }, textContent: '' };
    const row = {
      querySelector: (selector) => {
        if (selector === 'td.status') return status;
        if (selector === 'input[type="checkbox"]') return checkbox;
        if (selector === 'td.date') return dateCell;
        throw new Error(`Unexpected row selector: ${selector}`);
      },
      closest: (selector) => selector === 'tbody' ? {} : null
    };
    rows.set(id, row);
    return checkbox;
  });
  const spinner = {
    classList: {
      add() {},
      remove() {}
    }
  };
  spinners.push(spinner);
  const checkoutsPanel = {
    querySelector: () => selectAll,
    querySelectorAll: () => selectedCheckboxes.filter((checkbox) => !checkbox.disabled)
  };

  const document = {
    addEventListener: () => {},
    querySelector: (selector) => {
      if (selector === 'meta[name="csrf-token"]') return { content: 'token' };
      if (selector === '#checkouts-table thead th[data-default-sort]') {
        return { classList: { contains: () => false } };
      }
      if (selector === '#main-flashes') return flash;
      throw new Error(`Unexpected selector: ${selector}`);
    },
    querySelectorAll: (selector) => {
      if (selector === '#checkouts tr.item input[type="checkbox"]:checked:not(:disabled):not(.select-all)') {
        return selectedCheckboxes.filter((checkbox) => checkbox.checked && !checkbox.disabled);
      }
      if (selector === '#checkouts td.status') {
        return Array.from(rows.values(), (row) => row.querySelector('td.status'));
      }
      if (selector === '#checkouts #request-loading-spinner') return spinners;
      throw new Error(`Unexpected selector: ${selector}`);
    },
    getElementById: (id) => id === 'checkouts' ? checkoutsPanel : rows.get(id),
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
  const context = {
    document,
    window: { scrollTo() {} },
    fetch: async (_url, options) => {
      const { itemId } = JSON.parse(options.body);
      if (itemId === 'item-1') {
        return jsonResponse({ code: 200, due_date: '2025-01-15T00:00:00Z' });
      }
      return jsonResponse({
        code: 400,
        error: { errors: [{ message: 'Not renewable' }] }
      });
    }
  };

  vm.runInNewContext(source, context, { filename: 'account.js' });
  const account = vm.runInContext('account', context);
  const setActionButtonState = account.setActionButtonState;
  account.setActionButtonState = () => {};
  account.logError = (message) => { throw new Error(message); };
  return { account, flash, rows, statuses, document, selectAll, setActionButtonState };
}

function jsonResponse(data) {
  return { ok: true, json: async () => data };
}

test('renews selected checkouts, reports partial failure, and updates row statuses', async () => {
  const { account, flash, rows, statuses, selectAll } = setup(['item-1', 'item-2']);

  await account.renewItems();

  assert.equal(rows.get('item-1').querySelector('input[type="checkbox"]').checked, false);
  assert.equal(rows.get('item-2').querySelector('input[type="checkbox"]').checked, true);
  assert.equal(selectAll.checked, false);
  assert.equal(selectAll.indeterminate, true);
  assert.deepEqual(statuses.map(({ id, child }) => [id, child.textContent, child.className]), [
    ['item-1', 'Renewed', 'text-success'],
    ['item-2', 'Renewal failed', 'text-danger']
  ]);
  assert.equal(flash.children[0].className, 'alert alert-dismissible alert-warning');
  assert.equal(flash.children[0].children[1].textContent, 'Some items could not be renewed');
});

test('prevents a second renewal and keeps the button disabled until the request finishes', async () => {
  const { account, document, setActionButtonState } = setup(['item-1']);
  const button = {
    setAttribute(name, value) { this[name] = value; }
  };
  const querySelector = document.querySelector;
  document.querySelector = (selector) => selector === '#renew' ? button : querySelector(selector);
  account.setActionButtonState = setActionButtonState;
  account.setFlash = () => {};
  let resolveRenewal;
  let calls = 0;
  account.renewItem = () => {
    calls += 1;
    return new Promise((resolve) => { resolveRenewal = resolve; });
  };

  const renewal = account.renewItems();
  assert.equal(button.disabled, true);
  account.setActionButtonState('checkouts');
  assert.equal(button.disabled, true);
  await account.renewItems();
  assert.equal(calls, 1);
  resolveRenewal({});
  await renewal;
  assert.equal(button.disabled, false);
  assert.equal(button['aria-disabled'], 'false');
});

test('does not renew disabled rows and clears select-all after successful renewal', async () => {
  const { account, flash, rows, selectAll } = setup(['item-1', 'item-2']);
  rows.get('item-2').querySelector('input[type="checkbox"]').disabled = true;

  await account.renewItems();

  assert.equal(rows.get('item-1').querySelector('input[type="checkbox"]').checked, false);
  assert.equal(rows.get('item-2').querySelector('input[type="checkbox"]').checked, true);
  assert.equal(selectAll.checked, false);
  assert.equal(selectAll.indeterminate, false);
  assert.equal(flash.children[0].children[1].textContent, 'Renewal succeeded');
});
