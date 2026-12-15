const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const source = fs.readFileSync(
  path.join(__dirname, '../../app/assets/javascripts/my_account/tablesort.js'),
  'utf8'
);

function setup(rows = [
  { children: [cell('A'), cell('10')] },
  { children: [cell('B'), cell('2')] }
]) {
  const listeners = {};
  const announcement = { textContent: '' };
  const document = {
    addEventListener: (type, listener) => { listeners[type] = listener; },
    querySelectorAll: (selector) => {
      assert.equal(selector, 'table.tablesort th[data-default-sort]');
      return [];
    },
    querySelector: (selector) => {
      assert.equal(selector, '#sort-announcement');
      return announcement;
    }
  };
  const context = { document };
  vm.runInNewContext(source, context, { filename: 'tablesort.js' });
  listeners.DOMContentLoaded();

  const tbody = {
    querySelectorAll: (selector) => {
      assert.equal(selector, 'tr');
      return rows.slice();
    },
    appendChild: (row) => {
      rows.splice(rows.indexOf(row), 1);
      rows.push(row);
    }
  };
  const table = {
    querySelector: (selector) => {
      assert.equal(selector, 'tbody');
      return tbody;
    }
  };
  const headers = [header('Name', 0), header('Count', 1)];
  headers.forEach((element) => { element.parentNode = { children: headers }; });

  function header(text, cellIndex, nonsort = false) {
    const classes = new Set();
    return {
      textContent: text,
      cellIndex,
      attributes: {},
      classList: {
        contains: (name) => classes.has(name),
        add: (name) => classes.add(name),
        toggle: (name, force) => force ? classes.add(name) : classes.delete(name),
        remove: (...names) => names.forEach((name) => classes.delete(name))
      },
      closest: (selector) => {
        assert.equal(selector, 'table');
        return table;
      },
      hasAttribute: (name) => name === 'data-nonsort' && nonsort,
      setAttribute: function (name, value) { this.attributes[name] = value; }
    };
  }

  function dispatch(type, target, key) {
    let prevented = false;
    listeners[type]({
      type, target, key,
      preventDefault: () => { prevented = true; }
    });
    return prevented;
  }

  return { rows, headers, header, dispatch, announcement, context };
}

function cell(textContent, attributes = {}) {
  return { textContent, getAttribute: (name) => attributes[name] ?? null };
}

test('sorts a dynamically added table by the clicked header column', () => {
  const { rows, headers, dispatch, announcement } = setup();
  const count = headers[1];
  const child = { closest: (selector) => {
    assert.equal(selector, 'table.tablesort th');
    return count;
  } };

  dispatch('click', child);
  assert.deepEqual(rows.map((row) => row.children[1].textContent), ['2', '10']);
  assert.equal(count.attributes['aria-sort'], 'ascending');
  assert.equal(announcement.textContent, 'Count sorted in ascending order');

  dispatch('click', child);
  assert.deepEqual(rows.map((row) => row.children[1].textContent), ['10', '2']);
  assert.equal(count.attributes['aria-sort'], 'descending');
});

test('initializes an AJAX-loaded table and reverses its default sort on click', () => {
  const { rows, headers, dispatch, announcement } = setup();
  const count = headers[1];
  const container = {
    querySelectorAll: (selector) => {
      assert.equal(selector, 'table.tablesort th[data-default-sort]');
      return [count];
    }
  };

  dispatch('myaccount:table-loaded', container);
  assert.deepEqual(rows.map((row) => row.children[1].textContent), ['2', '10']);
  assert.equal(count.attributes['aria-sort'], 'ascending');
  assert.equal(count.classList.contains('ascending'), true);
  assert.equal(announcement.textContent, '');

  dispatch('click', { closest: () => count });
  assert.deepEqual(rows.map((row) => row.children[1].textContent), ['10', '2']);
  assert.equal(count.attributes['aria-sort'], 'descending');
  assert.equal(count.classList.contains('descending'), true);
  assert.equal(count.classList.contains('ascending'), false);

  dispatch('myaccount:table-loaded', { querySelectorAll: () => [] });
});

test('sorts normalized dates chronologically and keeps missing dates last', () => {
  const { rows, headers, dispatch } = setup([
    { children: [cell('A'), cell('2/1/24', { 'data-timestamp': '2024-02-01' })] },
    { children: [cell('B'), cell('')] },
    { children: [cell('C'), cell('10/1/23', { 'data-timestamp': '2023-10-01' })] }
  ]);
  const target = { closest: () => headers[1] };

  dispatch('click', target);
  assert.deepEqual(rows.map((row) => row.children[1].textContent), ['10/1/23', '2/1/24', '']);
  dispatch('click', target);
  assert.deepEqual(rows.map((row) => row.children[1].textContent), ['2/1/24', '10/1/23', '']);
});

test('sorts currency by its numeric value without exposing sortTable globally', () => {
  const { rows, headers, dispatch, context } = setup([
    { children: [cell('A'), cell('$1,000.00', { 'data-sort-value': '1000.00' })] },
    { children: [cell('B'), cell('$50.00', { 'data-sort-value': '50.00' })] },
    { children: [cell('C'), cell('$0.00', { 'data-sort-value': '0' })] }
  ]);
  const target = { closest: () => headers[1] };

  assert.equal(context.sortTable, undefined);
  dispatch('click', target);
  assert.deepEqual(rows.map((row) => row.children[1].textContent), ['$0.00', '$50.00', '$1,000.00']);
  dispatch('click', target);
  assert.deepEqual(rows.map((row) => row.children[1].textContent), ['$1,000.00', '$50.00', '$0.00']);
});

test('supports Enter and Space but ignores other keys and nonsortable headers', () => {
  const { rows, headers, header, dispatch } = setup();
  const count = headers[1];
  const target = { closest: () => count };

  assert.equal(dispatch('keydown', target, 'x'), false);
  assert.deepEqual(rows.map((row) => row.children[1].textContent), ['10', '2']);
  assert.equal(dispatch('keydown', target, 'Enter'), false);
  assert.deepEqual(rows.map((row) => row.children[1].textContent), ['2', '10']);
  assert.equal(dispatch('keydown', target, ' '), true);
  assert.deepEqual(rows.map((row) => row.children[1].textContent), ['10', '2']);

  const nonsortable = header('Select', 0, true);
  dispatch('click', { closest: () => nonsortable });
  assert.equal(nonsortable.attributes['aria-sort'], undefined);
  assert.equal(dispatch('keydown', { closest: () => null }, ' '), false);
  assert.equal(dispatch('keydown', {}, ' '), false);
});
