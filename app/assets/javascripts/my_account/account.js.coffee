$(document).ready ->
  account.onLoad()

account =
  requests: {
    folio: [],
    illiad: [],
    bd: [],
  }

  # helper function - select-all checkbox for the active tab
  toggleAllCheckboxes: (event) ->
    checked = event.target.checked
    activeTabId = $(".nav-link.active").attr("href").substring(1)
    $("[id='#{activeTabId}'] tr.item input:checkbox").prop('checked', checked)
    account.setActionButtonState()
 
  onLoad: () ->

    # Handle display of flash messages
    $(document).ajaxComplete (event, request) ->
      account.ajaxComplete(event, request)

    # Main data loading section
    # Query the FOLIO edge-patron API to retrieve user's checkouts and fines/fees.
    # The account object is passed along to separate handlers to process each
    # type of data individually.
    folioAccountLookup = $.ajax({
      url: "/myaccount/get_folio_data"
      type: "POST"
      success: (data) ->
        if data.code < 300
          account.requests.folio = data.account.holds
          account.showCheckouts(data)
          account.showFines(data)
    })

    # Query the ILLiad CGI scripts to retrieve user's item requests
    illiadAccountLookup = $.ajax({
      url: "/myaccount/get_illiad_data"
      type: "POST"
      success: (data) ->
        account.requests.illiad = data
    })

    bdAccountLookup =$.ajax({
      url: "/myaccount/get_bd_requests"
      type: "POST"
      success: (data) ->
        newData = []
        for index, value of data
          newData.push(value)
        if newData.length > 0
          account.requests.bd = data
         # account.showRequests(account.requests.folio, account.requests.illiad, account.requests.bd)

    })

    # FOLIO account data is needed for both the checkouts pane and the requests panes. Requests in FOLIO
    # have to be combined with requests from ILLiad and BD, though, which takes a bit of manipulation.
    # So we use .when() here to do both lookups before proceeding
    # 
    # HACK: I don't really want to include BorrowDirect in this -- part of the motivation for using so 
    # much AJAX in this app was to keep the user from having to wait until the BD lookup is done, as that
    # can be excruciatingly slow at times. But if we don't wait for it here, then we run into concurrency
    # problems when populating the requests tabs and can get duplicate entries (for requests that are available
    # and thus are listed both in FOLIO as a charged item and in BD as an available request). It would be good
    # to figure out a better solution for this, but for now I'm including it here and forcing the whole thing
    # to wait till BD is ready.
    $.when(folioAccountLookup, illiadAccountLookup, bdAccountLookup).done (folioAccount, illiadAccount) ->
      if folioAccount[0].code > 200
        account.logError("couldn't retrieve user account data from FOLIO (#{folioAccount[0].error})")
        $("#checkouts").html("<p class='no-results'>Couldn't retrieve account information. Please ask a librarian for assistance.</p>")
      if illiadAccount[0] == undefined
        account.logError("couldn't retrieve user account data from ILLiad")

      account.showRequests(account.requests.folio, account.requests.illiad, account.requests.bd)
      .then () ->
        #account.setEvents()
    (error) ->
      account.logError("problem combining account lookup results (#{error})")

    # Update the action buttons when a tab is clicked
    $('.nav-tabs a').on 'shown.bs.tab', ->
      account.setActionButtonState()
  
    account.userRecord = null
    # Look up user's name from FOLIO
    $.ajax({
      url: "/myaccount/get_user_record"
      type: "POST"
      error: (jqXHR, textStatus, error) -> 
        account.logError("couldn't retrieve user record from FOLIO (#{error})")
      success: (data) ->
        account.userRecord = data.user
        nameSection = data.user.personal
        $('#userName').text("#{nameSection['firstName']} #{nameSection['lastName']}")
    })

  ######### END OF ONLOAD FUNCTION ###########

  # Enable or disable the action buttons for the current open tab
  # based on whether any items are selected in that tab
  setActionButtonState: () ->
    activeTab = $('.tab-pane.active').attr('id')
    selectedCount = $('#' + activeTab + ' input:checkbox:checked').not('.select-all').length
    buttonsDisabled = selectedCount < 1

    if (activeTab == 'checkouts')
      $('#renew').prop('disabled', buttonsDisabled)
      $('#renew').text(if buttonsDisabled then "Renew" else "Renew #{selectedCount} item#{if selectedCount > 1 then 's' else ''}")
    else if (activeTab == 'pending-requests')
      $('#cancel').prop('disabled', buttonsDisabled)
      $('#cancel').text(if buttonsDisabled then "Cancel" else "Cancel #{selectedCount} request#{if selectedCount > 1 then 's' else ''}")

  setEventHandlers: () ->
    # Enable/disable action buttons if any checkbox is selected
    $("input:checkbox").click ->
      account.setActionButtonState()

    # Cancel button
    $('#cancel').click (e) ->
      e.preventDefault()
      e.stopPropagation()
      $('#request-loading-spinner').removeClass('d-none')
      account.cancelItems()

  # Populate checkouts in the UI
  showCheckouts: (accountData) ->
    $.ajax({
      url: "/myaccount/ajax_checkouts"
      type: "POST"
      contentType: "application/json"
      dataType: "json"
      data: JSON.stringify({ checkouts: accountData.account.loans })
      error: (jqXHR, textStatus, error) ->
        account.logError("couldn't render checkouts template (#{error})")
      success: (data) ->
        $("#checkouts").html(data.record)
        $('#checkoutsTab').text('Checked out (' + data.locals.checkouts.length + ')')
        $('#renew').prop('disabled', true)
        # Enable/disable action buttons if any checkbox is selected
        $("input:checkbox").click ->
          account.setActionButtonState()
        # Set up renew button handler
        $('#renew').click (e) ->
          account.clearItemStatuses()
          $('#request-loading-spinner').removeClass('d-none')
          account.renewItems()
        # Add catalog links to the titles in the table and source badge if needed
        data.locals.checkouts.forEach (checkout) ->
          account.addCatalogLinkAndSource(checkout)
    })

  # Clear all the "status" values in the checkouts pane. This is used at the
  # beginning of a renew operation so that old statuses won't be confused
  # with new ones.
  clearItemStatuses: () ->
    $('td.status').html('')

  # Given an item ID, move that item down in the checkouts table
  # so that it's in its proper place based on a new due date after renewal.
  moveItemByDate: (id, newDueDate) ->
    rows = $('#checkouts-table tbody tr')
    return if rows.length < 2

    # Awkwardly newDueDate into a format we can use
    # Input format is e.g. "2022-07-30T03:59:59.000+0000"
    itemDueDate = new Date(newDueDate)
    formattedDueDate = "#{itemDueDate.getMonth() + 1}/#{itemDueDate.getDate()}/#{itemDueDate.getFullYear().toString().slice(2)}"

    # Get the index of the specified row
    oldIndex = 0
    rows.each (i, r) ->
      if r.id == id
        oldIndex = i
        # Update due date in the table row
        $(this).find('td.date').text(formattedDueDate)
      else
        # Is there a more efficient way of doing this? Probably, probably.
        currentRowDueDateTxt = $(this).find('td.date').text().trim()
        currentRowDueDate = new Date(currentRowDueDateTxt)
        if i == rows.length - 1
          # We've reached the last row, so just move the target row to the end
          $("##{id}").hide('slow', () ->
            $(this).insertAfter(rows[i]).show('slow')
          )
          return false
        else if currentRowDueDate > itemDueDate
          # Move the item to this new location
          $("##{id}").hide('slow', () ->
             $(this).insertBefore(rows[i]).show('slow')
          )
          return false


  # Given a checkout entry, call an ajax method to determine its instance bibid
  # and create a link to the catalog record, then add the link to the displayed title.
  # Also add a source badge (indicating a BD or ILL item) if appropriate.
  addCatalogLinkAndSource: (entry) ->
    $.ajax({
      url: "/myaccount/ajax_catalog_link_and_source"
      type: "POST"
      data: { instanceId: entry.item.instanceId }
      error: (jqXHR, textStatus, error) ->
        account.logError("couldn't add catalog link for #{entry.id} (#{error})")
      success: (data) ->
        account.addSourceBadge(entry.item.itemId, data.source)
        catalogUrl = account.safeCatalogUrl(data.link)
        row = document.getElementById(entry.item.itemId)
        if catalogUrl? and row?
          title = $(row).find('.title')
          link = $('<a>').attr('href', catalogUrl).text(title.text())
          title.empty().append(link)
    })

  safeCatalogUrl: (value) ->
    try
      url = new URL(value)
      if url.origin == 'https://catalog.library.cornell.edu' and
          url.username == '' and url.password == '' and
          url.pathname.startsWith('/catalog/')
        return url.href
    catch error
      return null
    null

  # If the checkout originates from BorrowDirect or ILLiad, indicate that with a source "badge"
  # in the entry. (Tim Worrall designed these badges originally for the older My Account implementation.)
  # The source indicator has to be set during the instance lookup in account_controller.rb.
  addSourceBadge: (id, source) ->
    if source == 'bd'
      $("##{id} .source-badge").html('<div class="badge bg-primary">BorrowDirect</div>')
    if source == 'ill'
      $("##{id} .source-badge").html('<div class="badge bg-primary">Interlibrary Loan</div>')

  # Populate fines/fees in the UI
  showFines: (accountData) ->
    $.ajax({
      url: "/myaccount/ajax_fines"
      type: "POST"
      data: { fines: accountData.account.charges }
      error: (jqXHR, textStatus, error) ->
        account.logError("couldn't render fines template (#{error})")
      success: (data) ->
        fineTotal = '$' + accountData.account.totalCharges.amount
        $('#fines').html(data.record)
        $('#finesTab').text('Fines and fees (' + fineTotal + ')')
    })

  # Populate requests in the UI
  showRequests: (folioData, illiadData, bdData) ->
    # Combine ILLiad requests and FOLIO requests into the same arrays
    available = illiadData?.available || []
    pending = illiadData?.pending || []

    # Determining which requests should appear as pending or available, from three disparate data sources,
    # entails a number of awkward hacks. Here is the first one. If items from the ILL data feed have a
    # TransactionStatus of "Checked out in FOLIO", they should be filtered out of the array because they'll
    # be duplicated (with a more accurate status) in the FOLIO data
    pending = pending.filter (r) -> r.TransactionStatus != 'Checked out in FOLIO'

    # Sort out the FOLIO request data into the format and category expected by the views
    folioTitles = []
    folioData.forEach (entry) ->
      folioTitles.push entry.item.title
      # Look up the service point based on its ID. getServicePoint() will try to dynamically update the status
      # in the table when the result is ready
      account.getServicePoint(entry.pickupLocationId, entry.requestId)
      requestObj = {
        iid: entry.requestId, # N.B. The ID used here for FOLIO requests is the REQUEST ID, not the item ID!
        tl: entry.item.title,
        requestDate: entry.requestDate
      }
      # This is a weak way of determining available/pending status. Come up with something better?
      if entry.status.match(/^Open/) && !entry.status.match(/Awaiting pickup/)
        pending.push requestObj
      else
        available.push requestObj

    # Do the same sorting with the BorrowDirect data
    # BD entries come from ReShare and have one of 6 possible stages: PREPARING, LOCAL, ACTIVE,
    # ACTIVE_PENDING_CONDITIONAL_ANSWER, ACTIVE_SHIPPED, COMPLETED. Anything other than COMPLETED
    # means the request is still pending.

    pendingStatuses = ['ENTERED', 'IN_PROCESS', 'REQ_SHIPPED', 'REQ_EXPECTS_TO_SUPPLY']
    availableStatuses = ['REQ_CHECKED_IN']

    bdData.forEach (entry) ->
      # Check to see if the entry title matches one of the FOLIO entry titles. This indicates a BD
      # item that has already been checked in at CUL and is being shown as a FOLIO request there,
      # so we don't want to duplicate the entry. Title matching is iffy, but maybe it's OK if the
      # FOLIO record is generated automatically?
      if !folioTitles.includes entry.tl
        # Olin Library's pickup location is actually '*Olin Library', so strip off the *
        if entry.lo?
          location = entry.lo.replace '*', ''
        else
          location = 'Unknown'
        requestObj = {
          iid: entry.iid, # N.B. The ID used here for FOLIO requests is the REQUEST ID, not the item ID!
          tl: entry.tl,
          au: entry.au,
          system: 'bd',
          lo: location,
          shipped: entry.shipped
        }

        # This is a bit of a hack. An ON_LOAN item is really an available request, but at that point in
        # the process it shows up as a FOLIO loan item; if we include this one in available_requests,
        # we'll get a duplicate entry. So we'll ignore items with status ON_LOAN here.
        # Handle special case for REQ_END_OF_ROTA - no library can fulfill the request
        if entry.status != 'ON_LOAN' && entry.status != 'REQ_END_OF_ROTA'
          pending.push requestObj if pendingStatuses.includes(entry.status)
          available.push requestObj if availableStatuses.includes(entry.status)

    # Available requests tab
    $.ajax({
      url: "/myaccount/ajax_illiad_available"
      type: "POST"
      data: { requests: available }
      error: (jqXHR, textStatus, error) ->
        account.logError("couldn't render available requests template (#{error})")
      success: (data) ->
        $('#available-requests').html(data.record)
        $('#availableTab').text('Ready for pickup (' + data.locals.available_requests.length + ')')
        account.setActionButtonState()
        account.setEventHandlers()
    })
    # Pending requests tab
    $.ajax({
      url: "/myaccount/ajax_illiad_pending"
      type: "POST"
      data: { requests: pending }
      error: (jqXHR, textStatus, error) ->
        account.logError("couldn't render pending requests template (#{error})")
      success: (data) ->
        $("#pending-requests").html(data.record)
        $('#pendingTab').text('Pending requests (' + data.locals.pending_requests.length + ')')
        account.setActionButtonState()
        account.setEventHandlers()
    })

  getServicePoint: (id, requestId) ->
    $.ajax({
      url: "/myaccount/ajax_service_point"
      type: "POST"
      data: { sp_id: id }
      error: (jqXHR, textStatus, error) ->
        account.logError("couldn't find service point #{sp_id} (#{error})")
      success: (data) ->
        displayName = data.service_point.discoveryDisplayName
        # HACK: This is a terrible hack to account for the fact that the display name for Olin SP
        # is currently "Staff Use Only". We can hope that, one day, this will be fixed in the SP
        # entry in FOLIO so that we won't need to do this.
        if displayName == "Staff Use Only"
          displayName = data.service_point.name
          # Remove ' Service Point' from the end if present, leaving just "Olin", "Mann", etc.
          displayName = displayName.replace(/ Service Point$/, '')
        $("##{requestId} td.location").text(displayName)
        return data.service_point
    })

  renewItems: () ->
    ids = []
    $('#checkouts input:checked').each () -> ids.push(this.id)

    # HACK - trim off the first array item if it doesn't contain an ID (it's the 'select all' checkbox)
    ids.shift() if ids[0] == ''

    promises = []
    ids.forEach (id) ->
      promises.push(account.renewItem(id).catch (error) -> return error)

    Promise.all(promises)
      .then (result) ->
        errors = result.filter (r) -> r.error
        if errors.length > 0
          reason = ''
          if errors.length >= 1
            # Only show the first error message for now. This could be extended, but
            # that might get confusing.
            reason = " (#{errors[0].error.errors[0].message})"
          if errors.length >= ids.length
            account.setFlash('alert-warning', "Renewal failed#{reason}")
          else
            account.setFlash('alert-warning', "Some items could not be renewed")
        else
          account.setFlash('alert-success', "Renewal succeeded")
        $('#request-loading-spinner').addClass('d-none')
        window.scrollTo(0, 0)
      .catch (error) ->
        account.setFlash('alert-warning', "Some items could not be renewed")
        $('#request-loading-spinner').addClass('d-none')

  # Return a promise that renews a single item
  renewItem: (id) ->
    return new Promise (resolve, reject) =>
      $.ajax({
        url: "/myaccount/ajax_renew"
        type: "POST"
        data: { itemId: id }
        error: (jqXHR, textStatus, error) ->
          account.logError("unable to renew item #{id} (#{error})")
          account.updateItemStatus(id, { code: 400 })
          reject { error: { errors: [{ message: error, code: 400 }] } }
        success: (result) ->
          # N.B. This operation succeeds if the CUL::FOLIO::Edge gem returns a response correctly.
          # That does not mean that *renewal* has succeeded; for that, check the response code
          # in result
          account.updateItemStatus(id, result)
          if result.code < 300
            resolve result
          else
            reject result
      })

  cancelItems: () ->
    ids = []
    $('#pending-requests input:checked').each () -> ids.push(this.id)

    # HACK - trim off the first array item if it doesn't contain an ID (it's the 'select all' checkbox)
    ids.shift() if ids[0] == ''

    promises = []
    ids.forEach (id) ->
      promises.push(account.cancelRequest(id).catch (error) -> return error)

    Promise.all(promises)
      .then (result) ->
        errors = result.filter (r) -> r.error
        if errors != []
          # TODO: This should display an error, obviously. But because of the duplicate requests bug,
          # even successful cancel operations can appear to fail (because they're run a second time
          # against a request that no longer exists). Thus, a vague response for now.
          account.setFlash('alert-success', "Cancellation complete")
        else
          account.setFlash('alert-success', "Cancellation complete")
        $('#request-loading-spinner').addClass('d-none')
        # This next bit is overkill for just trying to update the display -- it reloads the entire
        # MyAccount page!
        account.onLoad()
      .catch (error) ->
        account.setFlash('alert-warning', "Some items could not be cancelled")
        $('#request-loading-spinner').addClass('d-none')

  # Return a promise that cancels a single request
  cancelRequest: (id) ->
    new Promise (resolve, reject) =>
      $.ajax({
        url: "/myaccount/ajax_cancel"
        type: "POST"
        data: { requestId: id }
        error: (jqXHR, textStatus, error) ->
          account.logError("Unable to cancel request #{id} (#{error})")
          account.updateItemStatus(id, { code: 400 })
          reject new Error("Sending an error 2")
        success: (result) ->
          # N.B. This operation succeeds if the CUL::FOLIO::Edge gem returns a response correctly.
          # That does not mean that *cancellation* has succeeded; for that, check the response code
          # in result
          if result.code < 300 
            account.removeEntry(id)
            resolve result
          else
            account.logError("Unable to cancel request #{id} (#{result.error})")
            reject result
      })

  # Using the item ID, show the status of a renewal operation in the appropriate table row.
  # result will be an object with an :error property and a :code (HTTP code) property.
  updateItemStatus: (id, result) ->
    if result.code < 300
      message = 'Renewed'
      messageClass = 'text-success'
    else
      message = 'Renewal failed'
      messageClass = 'text-danger'
    row = document.getElementById(id)
    if row?
      status = $(row).find('td.status')
      status.empty().append($('<span>').addClass(messageClass).text(message))
    if result.code < 300
      # Uncheck the checkbox for this item
      $(row).find('input:checkbox').prop('checked', false) if row?
      # Move the item down in the table to keep it sorted by due date
      account.moveItemByDate(id, result.due_date)

  # For a successufully cancelled request, remove the entry from the table
  removeEntry: (id) ->
    # Remove entry from the DOM
    $("##{id}").remove()
    # numRequests = requests.length
    # $('#pendingTab').html('Pending requests (' + numRequests + ')')
    # if numRequests < 1
    #   $('#pending-requests').html('<p>You have no pending requests.</p>')


  # The following approach and code for handling flash messages for AJAX calls are taken from
  # https://gist.github.com/hbrandl/5253211

  # ajax call to show flash messages when they are transmitted in the header
  # this code assumes the following
  #  1) you're using twitter-bootstrap 2.3 (although it will work if you don't)
  #  2) you've got a div with the id flash_hook somewhere in your html code
  ajaxComplete: (event, request) ->
    if request
      msg = request.getResponseHeader("X-Message")
      msgType = request.getResponseHeader("X-Message-Type")
      alert_type = 'alert-success'
      if msgType
        alert_type = 'alert-danger' unless msgType.indexOf("error") is -1
      unless msgType? and msgType.indexOf("keep") is 0
        account.setFlash(alert_type, msg, true)
  
  setFlash: (type, message, allowLinks = false) ->
    flashes = $('#main-flashes')
    if message
      allowedTypes = ['alert-success', 'alert-warning', 'alert-danger']
      alertType = if allowedTypes.includes(type) then type else 'alert-danger'
      alert = $('<div>').addClass("alert alert-dismissible #{alertType}")
      closeButton = $('<button>')
        .attr('type', 'button')
        .addClass('btn-close')
        .attr('data-bs-dismiss', 'alert')
        .attr('aria-label', 'Close')
      alert.append(closeButton)
      if allowLinks
        # X-Message is sanitized server-side to allow only safe links.
        alert.append($('<div>').html(message).contents())
      else
        alert.append(document.createTextNode(String(message)))
      flashes.empty().append(alert)
    else
      flashes.empty()

  logError: (message) ->
    console.log("MyAccount error: #{message}")

# Expose the function to the global scope
window.toggleAllCheckboxes = account.toggleAllCheckboxes
