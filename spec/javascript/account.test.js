const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const source = fs.readFileSync(
  path.join(__dirname, '../../app/assets/javascripts/my_account/account.js'),
  'utf8'
);

function setup() {
  const requests = [];
  const nodes = {};
  const cancelButton = {
    disabled: false,
    attributes: {},
    textContent: '',
    setAttribute(name, value) { this.attributes[name] = value; }
  };
  const containers = ['available-requests', 'pending-requests'];
  containers.forEach((id) => {
    nodes[id] = {
      innerHTML: '',
      children: [],
      querySelector: () => null,
      prepend(child) { this.children.unshift(child); },
      dispatchEvent: (event) => {
        assert.equal(event.type, 'myaccount:table-loaded');
        assert.equal(event.bubbles, true);
      }
    };
  });
  const document = {
    addEventListener: () => {},
    querySelector: (selector) => {
      if (selector === 'meta[name="csrf-token"]') return { content: 'token' };
      if (selector === '.tab-pane.active') return { id: 'pending-requests' };
      if (selector === '#cancel') return cancelButton;
      if (selector === '#checkouts') return nodes.checkouts;
      if (selector === '#availableTab' || selector === '#pendingTab') {
        const node = { textContent: '' };
        nodes[selector.slice(1)] = node;
        return node;
      }
      throw new Error(`Unexpected selector: ${selector}`);
    },
    querySelectorAll: (selector) => {
      assert.equal(selector, '#pending-requests tr.item input[type="checkbox"]:checked:not(:disabled):not(.select-all)');
      return [];
    },
    getElementById: (id) => nodes[id],
    createElement: (tagName) => ({
      tagName,
      className: '',
      textContent: '',
      href: '',
      children: [],
      replaceChildren(...children) { this.children = children; }
    })
  };
  const context = {
    document,
    Event: class Event {
      constructor(type, options) {
        this.type = type;
        this.bubbles = options.bubbles;
      }
    },
    URL,
    fetch: async (url, options) => {
      const body = options.body ? JSON.parse(options.body) : null;
      requests.push({ url, body });

      if (url === '/myaccount/ajax_service_point') {
        assert.ok(nodes['folio-request'], 'request row should be rendered before lookup');
        return jsonResponse({
          service_point: {
            discoveryDisplayName: 'Staff Use Only',
            name: 'Olin Service Point'
          }
        });
      }
      if (url === '/myaccount/ajax_catalog_link_and_source') {
        return jsonResponse({
          link: 'https://catalog.library.cornell.edu/catalog/123',
          source: 'ill'
        });
      }

      const key = url.endsWith('available') ? 'available_requests' : 'pending_requests';
      return jsonResponse({
        record: `<table id="${key}"></table>`,
        locals: { [key]: body.requests }
      });
    }
  };

  vm.runInNewContext(source, context, { filename: 'account.js' });

  const account = vm.runInContext('account', context);
  account.logError = (message) => { throw new Error(message); };
  nodes.checkouts = { textContent: '' };
  nodes.fines = { textContent: '' };
  return { account, nodes, requests, cancelButton, document, context };
}

function jsonResponse(data) {
  return { ok: true, json: async () => data };
}

test('renders checkouts and fines using JSON POST requests', async () => {
  const { account, document, context } = setup();
  const tabs = { '#checkoutsTab': {}, '#finesTab': {} };
  const querySelector = document.querySelector;
  document.querySelector = (selector) => tabs[selector] || querySelector(selector);
  const sent = [];
  context.fetch = async (url, options) => {
    sent.push({ url, options });
    const key = url.endsWith('checkouts') ? 'checkouts' : 'fines';
    return jsonResponse({ record: `<p>${key}</p>`, locals: { [key]: [{ id: key }] } });
  };
  const rendered = [];
  const enriched = [];
  account.renderAccountTable = (id, html) => rendered.push([id, html]);
  account.addCatalogLinkAndSource = (checkout) => enriched.push(checkout.id);
  account.setActionButtonState = () => {};
  const accountData = {
    account: { loans: [{ id: 'loan' }], charges: [{ id: 'charge' }], totalCharges: { amount: '2.50' } }
  };

  await account.showCheckouts(accountData);
  await account.showFines(accountData);

  assert.deepEqual(sent.map(({ url, options }) => [url, options.method, JSON.parse(options.body)]), [
    ['/myaccount/ajax_checkouts', 'POST', { checkouts: [{ id: 'loan' }] }],
    ['/myaccount/ajax_fines', 'POST', { fines: [{ id: 'charge' }] }]
  ]);
  sent.forEach(({ options }) => {
    assert.equal(options.headers.Accept, 'application/json');
    assert.equal(options.headers['Content-Type'], 'application/json');
    assert.equal(options.headers['X-CSRF-Token'], 'token');
    assert.equal(options.headers['X-Requested-With'], 'XMLHttpRequest');
  });
  assert.deepEqual(rendered, [['checkouts', '<p>checkouts</p>'], ['fines', '<p>fines</p>']]);
  assert.deepEqual(enriched, ['checkouts']);
  assert.equal(tabs['#checkoutsTab'].textContent, 'Checked out (1)');
  assert.equal(tabs['#finesTab'].textContent, 'Fines and fees ($2.50)');
});

test('logs HTTP failures when rendering checkouts or fines', async () => {
  const { account, context } = setup();
  context.fetch = async () => ({ ok: false, status: 500 });
  const errors = [];
  account.logError = (message) => errors.push(message);
  const accountData = { account: { loans: [], charges: [] } };

  await account.showCheckouts(accountData);
  await account.showFines(accountData);

  assert.deepEqual(errors, [
    "Couldn't render checkouts: /myaccount/ajax_checkouts: HTTP 500",
    "Couldn't render fines: /myaccount/ajax_fines: HTTP 500"
  ]);
});

test('combines ILLiad, FOLIO, and BorrowDirect requests into rendered tables', async () => {
  const { account, nodes, requests, cancelButton } = setup();
  const location = { textContent: '' };
  nodes['folio-request'] = {
    querySelector: () => location
  };

  await account.showRequests(
    [
      {
        requestId: 'folio-request',
        item: { title: 'FOLIO pending' },
        requestDate: '2024-01-01',
        status: 'Open - In transit',
        pickupLocationId: 'location-1'
      },
      {
        requestId: 'folio-available',
        item: { title: 'FOLIO available' },
        requestDate: '2024-01-02',
        status: 'Open - Awaiting pickup'
      }
    ],
    {
      available: [{ tl: 'ILL available' }],
      pending: [
        { tl: 'ILL pending' },
        { TransactionStatus: 'Checked out in FOLIO', tl: 'Duplicate ILL' }
      ]
    },
    [
      { iid: 'bd-pending', tl: 'BD pending', status: 'ENTERED', lo: '*Olin' },
      { iid: 'bd-available', tl: 'BD available', status: 'REQ_CHECKED_IN' },
      { iid: 'bd-duplicate', tl: 'FOLIO pending', status: 'ENTERED' },
      { iid: 'bd-on-loan', tl: 'BD loan', status: 'ON_LOAN' },
      { iid: 'bd-end', tl: 'BD end', status: 'REQ_END_OF_ROTA' }
    ]
  );
  await new Promise(setImmediate);

  const available = requests.find(({ url }) => url.endsWith('available')).body.requests;
  const pending = requests.find(({ url }) => url.endsWith('pending')).body.requests;
  assert.deepEqual(available.map((request) => request.tl), [
    'ILL available',
    'FOLIO available',
    'BD available'
  ]);
  assert.deepEqual(pending.map((request) => request.tl), [
    'ILL pending',
    'FOLIO pending',
    'BD pending'
  ]);
  assert.equal(pending[2].lo, 'Olin');
  assert.equal(nodes['availableTab'].textContent, 'Ready for pickup (3)');
  assert.equal(nodes['pendingTab'].textContent, 'Pending requests (3)');
  assert.equal(cancelButton.disabled, true);
  assert.equal(cancelButton.attributes['aria-disabled'], 'true');
  assert.equal(cancelButton.textContent, 'Cancel');
  assert.equal(location.textContent, 'Olin');
});

test('adds safe catalog links and source badges to checkout rows', async () => {
  const { account, nodes } = setup();
  const title = {
    textContent: 'A Book',
    children: [],
    replaceChildren(...children) { this.children = children; }
  };
  const badgeContainer = {
    children: [],
    replaceChildren(...children) { this.children = children; }
  };
  nodes['item-1'] = {
    querySelector: (selector) => selector === '.title' ? title : badgeContainer
  };

  await account.addCatalogLinkAndSource({
    item: { instanceId: 'instance-1', itemId: 'item-1' }
  });

  assert.equal(title.children[0].tagName, 'a');
  assert.equal(title.children[0].href, 'https://catalog.library.cornell.edu/catalog/123');
  assert.equal(title.children[0].textContent, 'A Book');
  assert.equal(badgeContainer.children[0].textContent, 'Interlibrary Loan');
  assert.equal(badgeContainer.children[0].className, 'badge bg-primary');
  assert.equal(account.safeCatalogUrl('https://example.com/catalog/123'), null);
});

test('accepts the successful ILLiad response shape without logging an error', async () => {
  const { account } = setup();
  const errors = [];
  account.logError = (message) => errors.push(message);
  account.postQuery = async (url) => {
    if (url === '/myaccount/get_folio_data') {
      return {
        code: 200,
        account: { holds: [], loans: [], charges: [], totalCharges: { amount: 0 } }
      };
    }
    if (url === '/myaccount/get_illiad_data') return { available: [], pending: [] };
    if (url === '/myaccount/get_bd_requests') return [];
    throw new Error(`Unexpected URL: ${url}`);
  };
  account.showCheckouts = async () => {};
  account.showFines = async () => {};
  account.showRequests = async () => {};

  await account.loadAccountData();

  assert.deepEqual(errors, []);
});

test('logs the message returned when the ILLiad lookup fails', async () => {
  const { account } = setup();
  const errors = [];
  account.logError = (message) => errors.push(message);
  account.postQuery = async (url) => {
    if (url === '/myaccount/get_folio_data') {
      return {
        code: 200,
        account: { holds: [], loans: [], charges: [], totalCharges: { amount: 0 } }
      };
    }
    if (url === '/myaccount/get_illiad_data') {
      return [null, null, null, null, null, 'ILLiad lookup failed'];
    }
    if (url === '/myaccount/get_bd_requests') return [];
    throw new Error(`Unexpected URL: ${url}`);
  };
  account.showCheckouts = async () => {};
  account.showFines = async () => {};
  account.showRequests = async () => {};

  await account.loadAccountData();

  assert.deepEqual(errors, ["Couldn't retrieve requests: Error: ILLiad lookup failed"]);
});

for (const failedSource of ['folio', 'illiad', 'bd']) {
  test(`shows available requests and warns when ${failedSource} lookup fails`, async () => {
    const { account, nodes } = setup();
    const errors = [];
    let checkoutsRendered = false;
    account.logError = (message) => errors.push(message);
    account.showCheckouts = () => { checkoutsRendered = true; };
    account.showFines = () => {};
    account.postQuery = async (url, body) => {
      if (url === `/myaccount/get_${failedSource === 'bd' ? 'bd_requests' : `${failedSource}_data`}`) {
        throw new Error(`${failedSource} unavailable`);
      }
      if (url === '/myaccount/get_folio_data') {
        return { code: 200, account: { holds: [], loans: [], charges: [] } };
      }
      if (url === '/myaccount/get_illiad_data') {
        return { available: [{ tl: 'Available ILL item' }], pending: [] };
      }
      if (url === '/myaccount/get_bd_requests') {
        return [{ iid: 'bd-1', tl: 'Pending BD item', status: 'ENTERED' }];
      }
      const key = url.endsWith('available') ? 'available_requests' : 'pending_requests';
      return { record: '<p>Rendered requests</p>', locals: { [key]: body.requests } };
    };

    await account.loadAccountData();

    assert.equal(checkoutsRendered, failedSource !== 'folio');
    assert.ok(errors.some((message) => message.includes(`${failedSource} unavailable`)));
    for (const id of ['available-requests', 'pending-requests']) {
      assert.match(nodes[id].children[0].textContent, /Some requests could not be loaded/);
    }
    if (failedSource === 'folio') {
      assert.match(nodes.checkouts.textContent, /Couldn't retrieve account information/);
      assert.match(nodes.fines.textContent, /Couldn't retrieve account information/);
    } else if (failedSource === 'illiad') {
      assert.equal(nodes.pendingTab.textContent, 'Pending requests (1)');
    } else {
      assert.equal(nodes.availableTab.textContent, 'Ready for pickup (1)');
    }
  });
}

test('replaces an empty-results message with a warning for incomplete requests', () => {
  const { account, nodes } = setup();
  let removed = false;
  nodes['pending-requests'].querySelector = () => ({ remove() { removed = true; } });

  account.showIncompleteRequests('pending-requests');

  assert.equal(removed, true);
  assert.match(nodes['pending-requests'].children[0].textContent, /Some requests could not be loaded/);
});

test('reports a request table rendering failure in the affected tab', async () => {
  const { account, nodes } = setup();
  const errors = [];
  account.logError = (message) => errors.push(message);
  account.postQuery = async (url) => {
    if (url.endsWith('available')) throw new Error('HTTP 500');
    return { record: '<p>Pending</p>', locals: { pending_requests: [] } };
  };

  await account.showRequests([], { available: [], pending: [] }, []);

  assert.match(nodes['available-requests'].textContent, /Couldn't display requests/);
  assert.equal(nodes['pending-requests'].innerHTML, '<p>Pending</p>');
  assert.ok(errors.some((message) => message.includes('HTTP 500')));
});

test('keeps select-all in sync with selectable rows and scopes changes to their tab', () => {
  const { account, document } = setup();
  const handlers = {};
  document.addEventListener = (name, handler) => { handlers[name] = handler; };
  const createTab = (id) => {
    const tab = { id };
    const selectAll = {
      type: 'checkbox', checked: false, indeterminate: false,
      classList: { contains: (name) => name === 'select-all' },
      closest: () => tab
    };
    const rows = [false, false, true].map((disabled) => ({
      type: 'checkbox', checked: false, disabled,
      classList: { contains: () => false },
      closest: () => tab
    }));
    tab.querySelector = () => selectAll;
    tab.querySelectorAll = () => rows.filter((row) => !row.disabled);
    return { tab, selectAll, rows };
  };
  const checkouts = createTab('checkouts');
  const pending = createTab('pending-requests');
  document.getElementById = (id) => ({ checkouts, 'pending-requests': pending })[id]?.tab;
  const updatedTabs = [];
  account.setActionButtonState = (id) => updatedTabs.push(id);
  account.registerEventHandlers();

  checkouts.selectAll.checked = true;
  handlers.change({ target: checkouts.selectAll });
  assert.deepEqual(checkouts.rows.map((row) => row.checked), [true, true, false]);
  assert.equal(pending.rows[0].checked, false);
  assert.equal(checkouts.selectAll.indeterminate, false);

  checkouts.rows[0].checked = false;
  handlers.change({ target: checkouts.rows[0] });
  assert.equal(checkouts.selectAll.checked, false);
  assert.equal(checkouts.selectAll.indeterminate, true);

  checkouts.rows[0].checked = true;
  handlers.change({ target: checkouts.rows[0] });
  assert.equal(checkouts.selectAll.checked, true);
  assert.equal(checkouts.selectAll.indeterminate, false);

  checkouts.selectAll.checked = false;
  handlers.change({ target: checkouts.selectAll });
  assert.deepEqual(checkouts.rows.map((row) => row.checked), [false, false, false]);
  assert.equal(checkouts.selectAll.indeterminate, false);
  assert.deepEqual(updatedTabs, ['checkouts', 'checkouts', 'checkouts', 'checkouts']);

  checkouts.rows.forEach((row) => { row.disabled = true; });
  checkouts.selectAll.checked = true;
  handlers.change({ target: checkouts.selectAll });
  assert.equal(checkouts.selectAll.checked, false);
  assert.equal(checkouts.selectAll.indeterminate, false);
});
