/** Initialize account behavior after the page DOM has been parsed. */
document.addEventListener('DOMContentLoaded', () => {
  account.initialize();
});

const account = {
  requests: {
    folio: [],
    illiad: [],
    bd: []
  },
  userRecord: null,
  actionsInProgress: { checkouts: false, 'pending-requests': false },

  /**
   * Register account page handlers and start loading patron and account data.
   */
  initialize: () => {
    account.registerEventHandlers();
    account.loadAccountData();
    account.loadUserRecord();
  },

  /**
   * Attach delegated handlers for dynamic checkboxes, action buttons, and tab changes.
   */
  registerEventHandlers: () => {
    // Handle changes to checkboxes, including "select all" checkboxes
    document.addEventListener('change', (event) => {
      const checkbox = event.target;
      if (checkbox.type !== 'checkbox') return;

      const tab = checkbox.closest('.tab-pane');
      if (checkbox.classList.contains('select-all')) {
        account.toggleAllCheckboxes(event);
      } else if (tab) {
        account.updateSelectAllCheckbox(tab.id);
        account.setActionButtonState(tab.id);
      }
    });

    // Handle clicks on the cancel and renew buttons
    document.addEventListener('click', (event) => {
      const button = event.target.closest('#cancel, #renew');
      if (!button) return;

      event.preventDefault();
      event.stopPropagation();
      if (button.id === 'cancel') {
        account.cancelItems();
      } else if (button.id === 'renew') {
        account.renewItems();
      }
    });

    // Update action button state when a tab is shown
    document.addEventListener('shown.bs.tab', () => account.setActionButtonState());
  },

  /**
   * Load FOLIO, ILLiad, and BorrowDirect data, then render the combined request tables.
   *
   * @returns {Promise<void>}
   */
  async loadAccountData() {
    const folioQuery = account.postQuery('/myaccount/get_folio_data').then((data) => {
      if (!account.isSuccessfulApiResult(data) || !Array.isArray(data.account?.holds)) {
        throw new Error(`FOLIO query failed with error ${data.error} (${data.code})`);
      }
      account.requests.folio = data.account.holds;
      account.showCheckouts(data);
      account.showFines(data);
      return data;
    }).catch((error) => {
      account.logError(`Couldn't retrieve FOLIO account data: ${error.message}`);
      ['checkouts', 'fines'].forEach((id) => {
        document.getElementById(id).textContent =
          "Couldn't retrieve account information. Please ask a librarian for assistance.";
      });
      throw error;
    });

    const illiadQuery = account.postQuery('/myaccount/get_illiad_data').then((data) => {
      if (data.code >= 300) throw new Error(`ILLiad query failed with error ${data.error} (${data.code})`);
      if (!Array.isArray(data?.pending) || !Array.isArray(data?.available)) {
        throw new Error(Array.isArray(data) ? data[5] || 'ILLiad lookup failed' : 'ILLiad lookup failed');
      }
      account.requests.illiad = data;
      return data;
    });

    const bdQuery = account.postQuery('/myaccount/get_bd_requests').then((data) => {
      if (data.code >= 300) throw new Error(`BorrowDirect query failed with error ${data.error} (${data.code})`);
      if (!Array.isArray(data)) throw new Error('BorrowDirect lookup returned invalid data');
      account.requests.bd = data;
      return data;
    });

    const results = await Promise.allSettled([folioQuery, illiadQuery, bdQuery]);
    results.slice(1).forEach((result) => {
      if (result.status === 'rejected') {
        account.logError(`Couldn't retrieve requests: ${result.reason}`);
      }
    });

    await account.showRequests(
      results[0].status === 'fulfilled' ? results[0].value.account.holds : [],
      results[1].status === 'fulfilled' ? results[1].value : { available: [], pending: [] },
      results[2].status === 'fulfilled' ? results[2].value : [],
      results.some((result) => result.status === 'rejected')
    );
  },

  /**
   * Fetch the patron's FOLIO record and use it to display his/her name.
   *
   * @returns {Promise<void>}
   */
  async loadUserRecord() {
    try {
      const data = await account.postQuery('/myaccount/get_user_record');
      account.userRecord = data.user;

      const nameSection = data.user.personal;
      document.querySelector('#userName').textContent =
        `${nameSection.firstName} ${nameSection.lastName}`;
    } catch (error) {
      account.logError(`Couldn't retrieve user record from FOLIO: ${error.message}`);
    }
  },

  /**
   * Send a POST request to the specified URL and return a promise for the JSON response.
   *
   * @param {string} url - The URL to send the POST request to.
   * @param {Object} [body] - Optional JSON request body.
   * @returns {Promise<Object|Array>} The parsed JSON response; rejects for non-2xx HTTP responses.
   */
  postQuery: async (url, body) => {
    const token = document.querySelector('meta[name="csrf-token"]').content;
    const headers = {
      'Accept': 'application/json',
      'X-CSRF-Token': token,
      'X-Requested-With': 'XMLHttpRequest'
    };
    const options = { method: 'POST', headers };

    if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
      options.body = JSON.stringify(body);
    }

    const response = await fetch(url, {
      ...options
    });

    // Handle flash headers here
    if (!response.ok) {
      throw new Error(`${url}: HTTP ${response.status}`);
    }
    return response.json();
  },

  /**
   * Determine whether a FOLIO API result contains a successful HTTP status code.
   *
   * @param {Object} result - API response containing a `code` property.
   * @returns {boolean} Whether the code is in the 2xx range.
   */
  isSuccessfulApiResult: (result) => {
    const code = Number(result?.code);
    return Number.isFinite(code) && code >= 200 && code < 300;
  },

  /**
   * Render checkouts returned by the Rails controller and add catalog/source metadata.
   *
   * @param {Object} accountData - FOLIO account response containing loans.
   * @returns {Promise<void>}
   */
  showCheckouts: async (accountData) => {
    try {
      const response = await fetch('/myaccount/ajax_checkouts', {
        method: 'POST',
        headers: {
          'Accept': 'application/json',
          'Content-Type': 'application/json',
          'X-CSRF-Token': document.querySelector('meta[name="csrf-token"]').content,
          'X-Requested-With': 'XMLHttpRequest'
        },
        body: JSON.stringify({ checkouts: accountData.account.loans })
      });

      if (!response.ok) {
        throw new Error(`Showing checkouts failed with HTTP ${response.status}`);
      }

      const data = await response.json();

      account.renderAccountTable('checkouts', data.record);
      document.querySelector('#checkoutsTab').textContent =
        `Checked out (${data.locals.checkouts.length})`;
      account.setActionButtonState();

      data.locals.checkouts.forEach((checkout) => {
        account.addCatalogLinkAndSource(checkout);
      });
    } catch (error) {
      account.logError(`Couldn't render checkouts: ${error.message}`);
    }
  },

  /**
   * Render the patron's fines and fees and update the tab label.
   *
   * @param {Object} accountData - FOLIO account response containing charges and totals.
   * @returns {Promise<void>}
   */
  showFines: async (accountData) => {
    try {
      const response = await fetch('/myaccount/ajax_fines', {
        method: 'POST',
        headers: {
          'Accept': 'application/json',
          'Content-Type': 'application/json',
          'X-CSRF-Token': document.querySelector('meta[name="csrf-token"]').content,
          'X-Requested-With': 'XMLHttpRequest'
        },
        body: JSON.stringify({ fines: accountData.account.charges })
      });

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }

      const data = await response.json();
      const fineTotal = `$${accountData.account.totalCharges.amount}`;

      account.renderAccountTable('fines', data.record);
      document.querySelector('#finesTab').textContent =
        `Fines and fees (${fineTotal})`;
    } catch (error) {
      account.logError(`Couldn't render fines: ${error.message}`);
    }
  },

  /**
   * Combine FOLIO, ILLiad, and BorrowDirect requests, render the available and
   * pending request tables, then fill in FOLIO service point names.
   *
   * @param {Array<Object>} folioData - FOLIO records
   * @param {Object|Array} illiadData - ILLiad response or error
   * @param {Array<Object>} bdData - BorrowDirect request records
   * @param {boolean} [incomplete=false] - Whether a request source failed to load.
   * @returns {Promise<void>}
   */
  showRequests: async (folioData, illiadData, bdData, incomplete = false) => {
    try {
      const available = [...(illiadData?.available || [])];
      let pending = illiadData?.pending || [];
      const folioTitles = [];
      const folioServicePoints = [];

      console.log('FOLIO Data:', folioData);
      console.log('ILLIAD Data:', illiadData);
      console.log('BorrowDirect Data:', bdData);  

      // Determining which requests should appear as pending or available, from three disparate data sources,
      // entails a number of awkward hacks. Here is the first one. If items from the ILL data feed have a
      // TransactionStatus of "Checked out in FOLIO", they should be filtered out of the array because they'll
      // be duplicated (with a more accurate status) in the FOLIO data
      pending = pending.filter(
        (request) => request.TransactionStatus !== 'Checked out in FOLIO'
      );

      // Sort out the FOLIO request data into the format and category expected by the views.
      folioData.forEach((entry) => {
        const title = entry.item.title;
        folioTitles.push(title);
        const request = {
          iid: entry.requestId, // N.B. The ID used here for FOLIO requests is the REQUEST ID, not the item ID!
          tl: title,
          requestDate: entry.requestDate
        };

        // Determine whether this request should be categorized as pending or available based on its status.
        // TODO: This is a weak way of determining available/pending status. Come up with something better?
        if (typeof entry.status === 'string' &&
            entry.status.startsWith('Open') &&
            !entry.status.includes('Awaiting pickup')) {
          pending.push(request);
        } else {
          available.push(request);
        }

        // Collect FOLIO service point information for later lookup. This will be used to fill in the human-readable
        // names of the pickup locations once they are retrieved from the server.
        if (entry.pickupLocationId && entry.requestId) {
          folioServicePoints.push({
            id: entry.pickupLocationId,
            requestId: entry.requestId
          });
        }
      });

      // Do the same sorting with the BorrowDirect data
      // BD entries come from ReShare and have one of 6 possible stages: PREPARING, LOCAL, ACTIVE,
      // ACTIVE_PENDING_CONDITIONAL_ANSWER, ACTIVE_SHIPPED, COMPLETED. Anything other than COMPLETED
      // means the request is still pending.

      const pendingStatuses = ['ENTERED', 'IN_PROCESS', 'REQ_SHIPPED', 'REQ_EXPECTS_TO_SUPPLY'];
      const availableStatuses = ['REQ_CHECKED_IN'];

      bdData.forEach((entry) => {
        // Check to see if the entry title matches one of the FOLIO entry titles. This indicates a BD
        // item that has already been checked in at CUL and is being shown as a FOLIO request there,
        // so we don't want to duplicate the entry. Title matching is iffy, but maybe it's OK if the
        // FOLIO record is generated automatically?
        if (folioTitles.includes(entry.tl)) return;

        const request = {
          iid: entry.iid, // N.B. The ID used here for FOLIO requests is the REQUEST ID, not the item ID!
          tl: entry.tl,
          au: entry.au,
          system: 'bd',
          // Olin Library's pickup location is actually '*Olin Library', so strip off the *
          lo: entry.lo ? entry.lo.replace('*', '') : 'Unknown',
          shipped: entry.shipped
        };

        // This is a bit of a hack. An ON_LOAN item is really an available request, but at that point in
        // the process it shows up as a FOLIO loan item; if we include this one in available_requests,
        // we'll get a duplicate entry. So we'll ignore items with status ON_LOAN here.
        // Handle special case for REQ_END_OF_ROTA - no library can fulfill the request
        if (entry.status !== 'ON_LOAN' && entry.status !== 'REQ_END_OF_ROTA') {
          if (pendingStatuses.includes(entry.status)) pending.push(request);
          if (availableStatuses.includes(entry.status)) available.push(request);
        }
      });

      // At this point, we have categorized all requests into available and pending,
      // and filtered out duplicates and special cases. Now we proceed to render the tables
      // and fetch service point information.

      // Available requests tab:
      const renderAvailable = account.postQuery(
        '/myaccount/ajax_illiad_available',
        { requests: available }
      ).then((data) => {
        account.renderAccountTable('available-requests', data.record);
        if (incomplete) account.showIncompleteRequests('available-requests');
        document.querySelector('#availableTab').textContent =
          `Ready for pickup (${data.locals.available_requests.length})`;
        account.setActionButtonState();
      }).catch((error) => {
        account.logError(`Couldn't render available requests: ${error.message}`);
        document.getElementById('available-requests').textContent =
          "Couldn't display requests. Please try again or ask a librarian for assistance.";
      });

      // Pending requests tab:
      const renderPending = account.postQuery(
        '/myaccount/ajax_illiad_pending',
        { requests: pending }
      ).then((data) => {
        account.renderAccountTable('pending-requests', data.record);
        if (incomplete) account.showIncompleteRequests('pending-requests');
        document.querySelector('#pendingTab').textContent =
          `Pending requests (${data.locals.pending_requests.length})`;
        account.setActionButtonState();
      }).catch((error) => {
        account.logError(`Couldn't render pending requests: ${error.message}`);
        document.getElementById('pending-requests').textContent =
          "Couldn't display requests. Please try again or ask a librarian for assistance.";
      });

      await Promise.all([renderAvailable, renderPending]);

      folioServicePoints.forEach(({ id, requestId }) => {
        account.getServicePoint(id, requestId);
      });
    } catch (error) {
      account.logError(`Couldn't combine or render requests: ${error.message}`);
      ['available-requests', 'pending-requests'].forEach((id) => {
        document.getElementById(id).textContent =
          "Couldn't display requests. Please try again or ask a librarian for assistance.";
      });
    }
  },

  /**
   * Warn that a request table does not include every source.
   *
   * @param {string} containerId - ID of the request tab to update.
   */
  showIncompleteRequests: (containerId) => {
    const container = document.getElementById(containerId);
    container.querySelector('p.no-results')?.remove();
    const warning = document.createElement('p');
    warning.className = 'alert alert-warning';
    warning.textContent = "Some requests could not be loaded. Please try again or ask a librarian for assistance.";
    container.prepend(warning);
  },

  /**
   * Replace a tab's contents with server-rendered HTML and notify table listeners.
   *
   * @param {string} containerId - ID of the tab container to update.
   * @param {string} html - Rendered table or empty-state markup.
   */
  renderAccountTable: (containerId, html) => {
    const container = document.getElementById(containerId);
    container.innerHTML = html;
    container.dispatchEvent(new Event('myaccount:table-loaded', { bubbles: true }));
  },

  /**
   * Look up a FOLIO service point and populate the matching request's location cell with its display name.
   *
   * @param {string} id - FOLIO service-point ID.
   * @param {string} requestId - ID of the rendered request row.
   * @returns {Promise<void>}
   */
  getServicePoint: async (id, requestId) => {
    try {
      const data = await account.postQuery('/myaccount/ajax_service_point', { sp_id: id });
      let displayName = data.service_point.discoveryDisplayName;

      // HACK: This is a terrible hack to account for the fact that the display name for Olin SP
      // is currently "Staff Use Only". We can hope that, one day, this will be fixed in the SP
      // entry in FOLIO so that we won't need to do this.
      if (displayName === 'Staff Use Only') {
        // Remove ' Service Point' from the end if present, leaving just "Olin", "Mann", etc.
        displayName = data.service_point.name.replace(/ Service Point$/, '');
      }

      const location = document.getElementById(requestId)?.querySelector('td.location');
      if (location) location.textContent = displayName;
    } catch (error) {
      account.logError(`Couldn't find service point ${id}: ${error.message}`);
    }
  },

  // Given a checkout entry, call an ajax method to determine its instance bibid
  // and create a link to the catalog record, then add the link to the displayed title.
  // Also add a source badge (indicating a BD or ILL item) if appropriate.
  /**
   * Fetch a checkout's catalog link and source, then update its row.
   *
   * @param {Object} entry - Checkout record with item and instance IDs.
   * @returns {Promise<void>}
   */
  addCatalogLinkAndSource: async (entry) => {
    try {
      const data = await account.postQuery(
        '/myaccount/ajax_catalog_link_and_source',
        { instanceId: entry.item.instanceId }
      );
      const itemId = entry.item.itemId;

      account.addSourceBadge(itemId, data.source);

      const catalogUrl = account.safeCatalogUrl(data.link);
      const title = document.getElementById(itemId)?.querySelector('.title');
      if (catalogUrl && title) {
        const link = document.createElement('a');
        link.href = catalogUrl;
        link.textContent = title.textContent;
        title.replaceChildren(link);
      }
    } catch (error) {
      account.logError(`Couldn't add catalog link for ${entry.item.itemId}: ${error.message}`);
    }
  },

  /**
   * Validate and normalize a catalog URL before it is added to the page.
   *
   * @param {?string} value - Candidate URL returned by the catalog lookup.
   * @returns {?string} Safe catalog URL, or null when the URL is not allowed.
   */
  safeCatalogUrl: (value) => {
    try {
      const url = new URL(value);
      if (url.origin === 'https://catalog.library.cornell.edu' &&
          url.username === '' &&
          url.password === '' &&
          url.pathname.startsWith('/catalog/')) {
        return url.href;
      }
    } catch (error) {
      return null;
    }
    return null;
  },

  /**
   * Add a source badge to a checkout row when its source is recognized (from BorrowDirect or ILLiad).
   * The source indicator has to be set during the instance lookup in account_controller.rb.
   *
   * @param {string} id - Checkout item ID.
   * @param {?string} source - Source code returned by the controller.
   */
  addSourceBadge: (id, source) => {
    const labels = {
      bd: 'BorrowDirect',
      ill: 'Interlibrary Loan'
    };
    const label = labels[source];
    if (!label) return;

    const badgeContainer = document.getElementById(id)?.querySelector('.source-badge');
    if (!badgeContainer) return;

    const badge = document.createElement('div');
    badge.className = 'badge bg-primary';
    badge.textContent = label;
    badgeContainer.replaceChildren(badge);
  },

  /**
   * Renew all selected checkouts and report the batch result.
   *
   * @returns {Promise<void>}
   */
  renewItems: async () => {
    if (account.actionsInProgress.checkouts) return;
    const itemIds = Array.from(
      document.querySelectorAll(
        '#checkouts tr.item input[type="checkbox"]:checked:not(:disabled):not(.select-all)'
      )
    ).map((checkbox) => checkbox.id).filter(Boolean);

    if (itemIds.length === 0) return;

    account.actionsInProgress.checkouts = true;
    try {
      account.setActionButtonState('checkouts');
      document.querySelectorAll('#checkouts #request-loading-spinner').forEach((spinner) => {
        spinner.classList.remove('d-none');
      });
      document.querySelectorAll('#checkouts td.status').forEach((status) => {
        status.textContent = '';
      });
      const results = await Promise.allSettled(itemIds.map((id) => account.renewItem(id)));
      const failures = results.filter((result) => result.status === 'rejected');

      if (failures.length === 0) {
        account.setFlash('alert-success', 'Renewal succeeded');
      } else if (failures.length === itemIds.length) {
        account.setFlash('alert-warning', `Renewal failed: ${failures[0].reason.message}`);
      } else {
        account.setFlash('alert-warning', 'Some items could not be renewed');
      }

      window.scrollTo(0, 0);
    } finally {
      account.actionsInProgress.checkouts = false;
      document.querySelectorAll('#checkouts #request-loading-spinner').forEach((spinner) => {
        spinner.classList.add('d-none');
      });
      account.setActionButtonState('checkouts');
    }
  },

  /**
   * Cancel all selected FOLIO requests and update the request list.
   *
   * @returns {Promise<void>}
   */
  cancelItems: async () => {
    if (account.actionsInProgress['pending-requests']) return;
    const selectedRequestIds = Array.from(
      document.querySelectorAll(
        '#pending-requests tr.item input[type="checkbox"]:checked:not(:disabled):not(.select-all)'
      )
    ).map((checkbox) => checkbox.id).filter(Boolean);
    const requestIds = [...new Set(selectedRequestIds)];

    if (requestIds.length === 0) return;

    account.actionsInProgress['pending-requests'] = true;
    try {
      account.setActionButtonState('pending-requests');
      document.querySelectorAll('#pending-requests #request-loading-spinner').forEach((spinner) => {
        spinner.classList.remove('d-none');
      });
      const results = await Promise.allSettled(
        requestIds.map((id) => account.cancelRequest(id))
      );
      const failures = results.filter((result) => result.status === 'rejected');

      if (failures.length === 0) {
        account.setFlash('alert-success', 'Cancellation succeeded');
      } else if (failures.length === requestIds.length) {
        account.setFlash('alert-danger', 'None of the selected requests could be cancelled');
      } else {
        account.setFlash('alert-warning', 'Some requests could not be cancelled');
      }

      window.scrollTo(0, 0);
    } finally {
      account.actionsInProgress['pending-requests'] = false;
      document.querySelectorAll('#pending-requests #request-loading-spinner').forEach((spinner) => {
        spinner.classList.add('d-none');
      });
      account.setActionButtonState('pending-requests');
    }
  },

  /**
   * Cancel one FOLIO request and remove its row after a successful response.
   *
   * @param {string} id - FOLIO request ID.
   * @returns {Promise<Object>} The cancellation API response.
   */
  cancelRequest: async (id) => {
    let result;
    try {
      result = await account.postQuery('/myaccount/ajax_cancel', { requestId: id });
    } catch (error) {
      account.logError(`Unable to cancel request ${id}: ${error.message}`);
      throw error;
    }

    // N.B. This operation succeeds if the CUL::FOLIO::Edge gem returns a response correctly.
    // That does not mean that *cancellation* has succeeded; for that, check the response code
    // in result
    if (!account.isSuccessfulApiResult(result)) {
      const detail = result?.error?.errors?.[0]?.message ||
        result?.error?.message || result?.error || 'Cancellation failed';
      const error = new Error(`Unable to cancel request ${id}: ${detail}`);
      account.logError(error.message);
      throw error;
    }

    account.removeEntry(id);
    return result;
  },


  /**
   * Remove all matching rows and update the pending-request count or empty state after a successful cancellation.
   *
   * @param {string} id - FOLIO request ID to remove.
   */
  removeEntry: (id) => {
    Array.from(document.querySelectorAll('#pending-requests tr.item')).forEach((row) => {
      if (row.id === id) row.remove();
    });

    const remaining = document.querySelectorAll('#pending-requests tr.item').length;
    account.updateSelectAllCheckbox('pending-requests');
    const pendingTab = document.querySelector('#pendingTab');
    if (pendingTab) pendingTab.textContent = `Pending requests (${remaining})`;

    if (remaining === 0) {
      const pendingRequests = document.getElementById('pending-requests');
      if (pendingRequests) {
        const warning = pendingRequests.querySelector('.alert-warning');
        if (warning) {
          pendingRequests.replaceChildren(warning);
          return;
        }
        const message = document.createElement('p');
        message.className = 'no-results';
        message.textContent = 'You have no pending requests.';
        pendingRequests.replaceChildren(message);
      }
    }
  },

  /**
   * Renew one checkout, update its status, and reject if renewal fails.
   *
   * @param {string} id - FOLIO item ID.
   * @returns {Promise<Object>} The renewal API response.
   */
  renewItem: async (id) => {
    try {
      // N.B. This operation succeeds if the CUL::FOLIO::Edge gem returns a response correctly.
      // That does not mean that *renewal* has succeeded; for that, check the response code
      // in result
      const result = await account.postQuery('/myaccount/ajax_renew', { itemId: id });
      account.updateItemStatus(id, result);

      if (!account.isSuccessfulApiResult(result)) {
        const message = result.error?.errors?.[0]?.message || result.error || 'Renewal failed';
        const error = new Error(message);
        error.result = result;
        throw error;
      }

      return result;
    } catch (error) {
      if (!error.result) {
        account.updateItemStatus(id, { code: 400 });
      }
      throw error;
    }
  },

  /**
   * Display a renewal result and, on success, uncheck and reposition the row.
   *
   * @param {string} id - FOLIO item ID.
   * @param {Object} result - Renewal API result containing a status code and due date.
   */
  updateItemStatus: (id, result) => {
    const row = document.getElementById(id);
    if (!row) return;

    const succeeded = account.isSuccessfulApiResult(result);
    const status = row.querySelector('td.status');
    if (status) {
      const message = document.createElement('span');
      message.className = succeeded ? 'text-success' : 'text-danger';
      message.textContent = succeeded ? 'Renewed' : 'Renewal failed';
      status.replaceChildren(message);
    }

    if (succeeded) {
      const checkbox = row.querySelector('input[type="checkbox"]');
      if (checkbox) {
        checkbox.checked = false;
        account.updateSelectAllCheckbox('checkouts');
      }
      account.moveItemByDate(id, result.due_date);
    }
  },

  /**
   * Update a checkout's due date and reposition the renewed item in the table
   * to preserve current due-date sort order.
   *
   * @param {string} id - FOLIO item ID.
   * @param {?string} newDueDate - New due date returned by the renewal API.
   */
  moveItemByDate: (id, newDueDate) => {
    const row = document.getElementById(id);
    const dateCell = row?.querySelector('td.date');
    const dueDate = new Date(newDueDate);
    if (!dateCell || Number.isNaN(dueDate.getTime())) return;

    dateCell.textContent =
      `${dueDate.getMonth() + 1}/${dueDate.getDate()}/${String(dueDate.getFullYear()).slice(-2)}`;
    dateCell.dataset.timestamp = dueDate.toISOString();

    // Only move the row if the table is currently sorted by due date
    const dueDateHeader = document.querySelector('#checkouts-table thead th[data-default-sort]');
    const tbody = row.closest('tbody');
    if (!tbody || !dueDateHeader ||
        (!dueDateHeader.classList.contains('ascending') &&
         !dueDateHeader.classList.contains('descending'))) {
      return;
    }

    const ascending = dueDateHeader.classList.contains('ascending');
    const rows = Array.from(tbody.querySelectorAll('tr'));
    rows.sort((a, b) => {
      const aDate = a.querySelector('td.date')?.dataset.timestamp;
      const bDate = b.querySelector('td.date')?.dataset.timestamp;
      if (!aDate) return bDate ? 1 : 0;
      if (!bDate) return -1;
      return ascending ? aDate.localeCompare(bDate) : bDate.localeCompare(aDate);
    });
    rows.forEach((tableRow) => tbody.appendChild(tableRow));
  },

  /**
   * Display a Bootstrap alert in the page's main flash-message container.
   *
   * @param {string} type - Bootstrap alert class to apply.
   * @param {string} message - Plain-text message to display.
   */
  setFlash: (type, message) => {
    const flashes = document.querySelector('#main-flashes');
    if (!flashes) {
      account.logError(`Couldn't display notification: ${message}`);
      return;
    }

    const allowedTypes = ['alert-success', 'alert-warning', 'alert-danger'];
    const alert = document.createElement('div');
    alert.className = `alert alert-dismissible ${allowedTypes.includes(type) ? type : 'alert-danger'}`;

    const closeButton = document.createElement('button');
    closeButton.type = 'button';
    closeButton.className = 'btn-close';
    closeButton.setAttribute('data-bs-dismiss', 'alert');
    closeButton.setAttribute('aria-label', 'Close');
    alert.append(closeButton, document.createTextNode(String(message)));
    flashes.replaceChildren(alert);
  },

  /**
   * Enable or disable a tab's action button based on selected rows and in-flight actions.
   *
   * @param {string} [tabId] - Tab to update; defaults to the active tab.
   */
  setActionButtonState: (tabId) => {
    const activeTabId = tabId || document.querySelector('.tab-pane.active')?.id;
    if (!activeTabId) return;
    const selectedCount = document.querySelectorAll(`#${activeTabId} tr.item input[type="checkbox"]:checked:not(:disabled):not(.select-all)`).length;
    const buttonsDisabled = selectedCount === 0 || account.actionsInProgress[activeTabId];

    if (activeTabId === 'checkouts') {
      const renewButton = document.querySelector('#renew');
      if (!renewButton) return;
      renewButton.disabled = buttonsDisabled;
      renewButton.setAttribute('aria-disabled', String(buttonsDisabled));
      renewButton.textContent = account.buttonText('Renew', buttonsDisabled, selectedCount);
    } else if (activeTabId === 'pending-requests') {
      const cancelButton = document.querySelector('#cancel');
      if (!cancelButton) return;
      cancelButton.disabled = buttonsDisabled;
      cancelButton.setAttribute('aria-disabled', String(buttonsDisabled));
      cancelButton.textContent = account.buttonText('Cancel', buttonsDisabled, selectedCount);
    }
  },

  /**
   * Create a label for an action button based on its enabled state and selection count.
   *
   * @param {string} action - The action name (e.g., 'Renew', 'Cancel').
   * @param {boolean} disabled - Whether the button is disabled.
   * @param {number} selectedCount - Number of selected items in the table.
   * @returns {string} Button label.
   */
  buttonText: (action, disabled, selectedCount) => {
    return disabled ? action : `${action} ${selectedCount} item${selectedCount > 1 ? 's' : ''}`;
  },

  /**
   * Synchronize a tab's select-all checkbox with its selectable rows.
   *
   * @param {string} tabId - ID of the tab containing the checkboxes.
   */
  updateSelectAllCheckbox: (tabId) => {
    const tab = document.getElementById(tabId);
    const selectAll = tab?.querySelector('input.select-all');
    if (!selectAll) return;

    const checkboxes = Array.from(tab.querySelectorAll('tr.item input[type="checkbox"]:not(:disabled)'));
    const selectedCount = checkboxes.filter((checkbox) => checkbox.checked).length;
    selectAll.checked = checkboxes.length > 0 && selectedCount === checkboxes.length;
    selectAll.indeterminate = selectedCount > 0 && selectedCount < checkboxes.length;
  },

  /**
   * Set selectable row checkboxes in the select-all checkbox's tab to match it.
   *
   * @param {Event} event - Change event from the select-all checkbox.
   */
  toggleAllCheckboxes: (event) => {
    const tab = event.target.closest('.tab-pane');
    if (!tab) return;
    tab.querySelectorAll('tr.item input[type="checkbox"]:not(:disabled)').forEach((checkbox) => {
      checkbox.checked = event.target.checked;
    });
    account.updateSelectAllCheckbox(tab.id);
    account.setActionButtonState(tab.id);
  },

  /**
   * Write a My Account diagnostic to the browser console.
   *
   * @param {string} message - Diagnostic message.
   */
  logError: (message) => {
    console.error(`MyAccount error: ${message}`);
  }
}