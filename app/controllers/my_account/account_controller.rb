require_dependency "my_account/application_controller"

require 'rest-client'
require 'json'
require 'xmlsimple'
require 'cul/folio/edge'

module MyAccount
  class AccountController < ApplicationController
    #include Reshare
    include Ill
    include Aeon
    include Blacklight::Configurable

    before_action :heading
    before_action :authenticate_user, except: [:intro]

    # Blacklight::FlashMessageComponent checks blacklight_config for bootstrap version
    # Fixes DACCESS-970
    copy_blacklight_config_from(CatalogController)

    def heading
      @heading = 'My Account'
    end

    def authenticate_user
      # Master disable -- this kicks the user out of My Account before anything gets going
      if ENV['DISABLE_MY_ACCOUNT']
        redirect_to '/catalog#index', notice: my_account_disabled_notice
        return
      end

      if user.present?
        index
      else
        session[:cuwebauth_return_path] = myaccount_path
        if ENV['DEBUG_USER'] && Rails.env.development?
          index
        else
          # Omniauth gem requirements
          uri = URI(request.original_url)
          scheme_host = "#{uri.scheme}://#{uri.host}"
          if uri.port.present? && uri.port != uri.default_port
            scheme_host = scheme_host + ':' + uri.port.to_s
          end
          redirect_post("#{scheme_host}/users/auth/saml", options: { authenticity_token: :auto })
        end
      end
    end

    def intro
      # This is the "landing page" that displays general info before the user clicks the button
      # to log in.
    end

    def index
      if request.headers['REQUEST_METHOD'] == 'HEAD'
        head :no_content
        return
      end
      # Master disable -- this kicks the user out of My Account before anything gets going
      if ENV['DISABLE_MY_ACCOUNT']
        redirect_to '/catalog#index', notice: my_account_disabled_notice
      end

      @netid = user
    end

    def my_account_disabled_notice
      view_context.safe_join([
        'My Account is currently unavailable. We apologize for the inconvenience. For more information, check the ',
        view_context.link_to('CUL home page', 'https://library.cornell.edu'),
        ' for updates or ',
        view_context.link_to('ask a librarian', 'https://library.cornell.edu/get-help/ask'),
        '.'
      ])
    end
    private :my_account_disabled_notice

    # Return a FOLIO authentication token for API calls -- either from the session if a token
    # was previously created, or has expired, or directly from FOLIO otherwise.
    #
    # TODO: Caching is being disabled for now, since it's causing problems with the new expiring
    # token mechanism in FOLIO. We need to figure out how to cache the token properly. (mjc12)
    def folio_token
      # if session[:folio_token].nil? || (session[:folio_token_exp].present? && Time.now > Time.parse(session[:folio_token_exp]))
        url = ENV['OKAPI_URL']
        tenant = ENV['OKAPI_TENANT']
        response = CUL::FOLIO::Edge.authenticate(url, tenant, ENV['OKAPI_USER'], ENV['OKAPI_PW'])
        if response[:code] >= 300
          Rails.logger.error "MyAccount error: Could not create a FOLIO token for #{user}"
        else
          session[:folio_token] = response[:token]
          session[:folio_token_exp] = response[:token_exp]
        end
      # end
      session[:folio_token]
    end

    # Use the CUL::FOLIO::Edge gem to renew an item. Operation is triggered via AJAX.
    def ajax_renew
      netid = user
      url = ENV['OKAPI_URL']
      tenant = ENV['OKAPI_TENANT']
      result = CUL::FOLIO::Edge.renew_item(url, tenant, folio_token, netid, params['itemId'])
      render json: result
    end

    # Given a list of item "ids" (of the form 'select-<id>'), cancel them (if possible)
    # Requested items could be Voyager items, ILLiad, or BorrowDirect -- so use whichever API is appropriate
    # def cancel items
    #   # For cancellation the param value contains the ttpe, so build a hash to reference in the loop below.
    #   id_hash = items.transform_keys{ |k| k.gsub("select-","") }
    #   request_ids = ids_from_strings items
    #   Rails.logger.debug "mjc12test: items to cancel #{request_ids}"
    #   request_ids.each do |id|
    #     if id.match(/^COR/)
    #       # TODO: implement this
    #       # do a BorrowDirect cancel
    #     elsif id.match(/^illiad/)
    #       # TODO: implement this
    #       # do an ILLiad cancel
    #     else
    #       # do a Voyager cancel
    #       http = Net::HTTP.new("#{ENV['MY_ACCOUNT_VOYAGER_URL']}")
    #       # What's the ttype? Call slips get a different url than holds and recalls.
    #       url = "#{ENV['MY_ACCOUNT_VOYAGER_URL']}/patron/#{@patron['patron_id']}/circulationActions/requests/callslips/1@#{ENV['VOYAGER_DB']}%7C#{id}?patron_homedb=1@#{ENV['VOYAGER_DB']}" if id_hash[id] == "C"
    #       # Remember that Voyager uses the '/holds/' path for both holds and recalls in order to confuse us
    #       url = "#{ENV['MY_ACCOUNT_VOYAGER_URL']}/patron/#{@patron['patron_id']}/circulationActions/requests/holds/1@#{ENV['VOYAGER_DB']}%7C#{id}?patron_homedb=1@#{ENV['VOYAGER_DB']}" if id_hash[id] != "C"
    #       response = RestClient.delete(url, {})
    #     end
    #   end

    #   if request_ids.count == 1
    #     flash[:notice] = 'Your request has been cancelled.'
    #   elsif request_ids.count > 1
    #     flash[:notice] = 'Your requests have been cancelled.'
    #   end

    # end

    # Use the CUL::FOLIO::Edge gem to cancel a request. Operation is triggered via AJAX.
    def ajax_cancel
      request_id = params['requestId']
      unless request_id.is_a?(String) && request_id.present?
        head :bad_request
        return
      end

      url = ENV['OKAPI_URL']
      tenant = ENV['OKAPI_TENANT']
      account = CUL::FOLIO::Edge.patron_account(url, tenant, folio_token, { username: user })
      unless account[:code].to_i.between?(200, 299) && account[:account].is_a?(Hash)
        render json: { error: 'Unable to verify request ownership' }, status: :bad_gateway
        return
      end

      holds = account.dig(:account, 'holds') || []
      unless holds.any? { |hold| hold['requestId'] == request_id }
        render json: { error: 'Request not found' }, status: :not_found
        return
      end

      # NOTE: The cancel_reason value set below is the UUID of the current 'Patron Cancelled'
      # request cancellation reason in FOLIO. Hard-coding it here is risky if that value ever changes,
      # but the alternative would be to do a secondary call to
      # /cancellation-request-storage/cancellation-reasons and then parse out the correct reason
      # by text matching -- also a risky proposition.
      cancel_reason = 'ba60fd97-adcf-406e-97aa-6bf5e2a6243d'

      result = CUL::FOLIO::Edge.cancel_request(url, tenant, folio_token, request_id, cancel_reason)

      render json: result
    end

    # Retrieves a list of a user's Aeon appointments and requests
    # DACCESS-370
    def get_aeon_data
      username = aeon_username
      Rails.logger.debug "DEBUG: Aeon appointments lookup for #{username}"
      begin
        # use the Aeon API to get appointments
        render json: { appointments: aeon_appointments(username) }
      rescue RestClient::NotFound
        render json: { appointments: [] }
      rescue => e
        Rails.logger.error "MyAccount error: Aeon lookup failed for #{username}: #{e.class}"
        render json: { error: 'Failed to retrieve Aeon appointments' }, status: :bad_gateway
      end
    end

    def aeon_username
      netid = user.to_s
      netid.include?('@') ? netid : "#{netid}@cornell.edu"
    end
    private :aeon_username


    # Retrieves a list of a user's requests and charged items using the ilsapi CGI script.
    # DISCOVERYACCESS-5558 add msg for the error handling
    #
    # Account information (Voyager, BD, ILL) was provided by the ilsapiE.cgi script. Besides a
    # 'patron' JSON object, it provided an 'items' array. Each item is an object representing an
    # item from Voyager, ILL, or BorrowDirect.
    # If we assume that ilsapiE.cgi is rewritten to *only* return ILL results, then that simplifies the
    # parsing below greatly. No need to try to figure out whether something is a charged item or a request
    def get_illiad_data
      record = nil
      netid = user

      begin
        # Now using the ILLiad API to retrieve ILL transactions
        transactions = ill_transactions(netid)
        items = JSON.parse(transactions)['items']
      rescue => error
        Rails.logger.error "MyAccount error: Could not find a patron entry for #{netid}"
        msg = "We're sorry, but we could not access your account. For help, please email <a href='mailto:cul-dafeedback-l@cornell.edu'>cul-dafeedback-l@cornell.edu</a>"
        return [nil, nil, nil, nil, nil, msg]
      end

      # checkouts = folio_account_data[:account]['loans']
      pending_requests = []
      available_requests = []

      # Parse the results of the ilsapiE/ILLiad lookup. Loans (from FOLIO) are handled separately
      #record['items'].each do |i|
      items.each do |i|
        # TODO: items returned with a status of 'finef' appear to be duplicates, only
        # indicating that a fine or fee is applied to that item. So we don't need them
        # in this list? But maybe check the fine-related functions below to see if we
        # need to do anything with this
        # TODO 2: Is this still relevant with FOLIO? Can ILL items have this status?
        next if i['status'] == 'finef'

        # Skip if this is a ReShare submission that has been rerouted to BD -- otherwise it will
        # show up twice in the user's requests (BD/ReShare and ILL)
        next if i['TransactionStatus'] == 'Request Sent to BD'

        # Slight hack: items with the status Checked out in FOLIO are actually waiting to be
        # picked up. This is confusing, because 'checked out' implies that the user
        # has it, but that isn't the case! These should be covered by the patron account 'holds'
        # section from FOLIO, so if we skip them here they should show up in the right place.
        next if i['TransactionStatus'] == 'Checked out in FOLIO'
        # Items 'in Folio processing' have already had FOLIO records created, so they will appear in the FOLIO
        # account data. We don't need to show them here.
        next if i['TransactionStatus'] == 'In Folio Processing'

        # Display articles delivered online as available requests (DACCESS-30)
        if i['system'] == 'illiad' && i['requestType'] == 'Article'
          if i['TransactionStatus'] == 'Delivered to Web' && i['url'].present?
            i['iid'] = "illiad-#{i['TransactionNumber']}"
            available_requests << i
          end
          next # Skip other article requests that are not delivered to the web
        end
        
        # This is a hold, recall, or ILL request. Rather than tracking the item ID, we need the request
        # id for potential cancellations.
        # HACK: substitute request id for item id
        # TODO: come up with a better way of doing this
        i['iid'] = i['tid'] # not sure why 'tid' is used in the ILSAPI return - "transaction ID"?
        # add a special "item id" for ILLiad items
        if i['system'] == 'illiad'
          i['iid'] = "illiad-#{i['TransactionNumber']}"
          i['requestDate'] = formatted_date(i['TransactionDate'])
        end

        case i['status']
        when 'waiting'
          # If the due date is an empty string, this line in the haml file throws an exception:
          # c['DueDate']).to_date.strftime('%m/%d/%y'). (DISCOVERYACCESS-5822)
          i['DueDate'] = nil if i['DueDate'] == ''
          available_requests << i
        when 'chrged'
          # TODO: Is this still relevant with FOLIO? Can an ILL item have this status?
          i['status'] = 'Charged'
          # checkouts << i
        else
          i['shipped'] = reshare_shipped_status(i)
          pending_requests << i
        end
      end

      render json: { pending: pending_requests, available: available_requests }
    end

    # Use the FOLIO EdgePatron API to retrieve a user's user record from FOLIO (*not* the user's account,
    # which here refers to his/her checkouts and fines/fees).
    def get_user_record
      netid = user
      url = ENV['OKAPI_URL']
      tenant = ENV['OKAPI_TENANT']
      user = CUL::FOLIO::Edge.patron_record(url, tenant, folio_token, netid)
      render json: user
    end

    # Use the FOLIO EdgePatron API to retrieve a user's account information. This provides lists of checkouts/
    # charged items and fines/fees. This is called by AJAX, so the result is handled there as well.
    def get_folio_data
      netid = user
      url = ENV['OKAPI_URL']
      tenant = ENV['OKAPI_TENANT']
      account = CUL::FOLIO::Edge.patron_account(url, tenant, folio_token, { username: netid })
      # Rails.logger.debug("mjc12test: Got FOLIO account #{account.inspect}")
      render json: account
    end

    # Render the Aeon appointments in response to an AJAX call
    # only consider those that are not cancelled
    def ajax_appointments
      a = params['appointments']
      @appointments = a.is_a?(Array) ? a : a&.values.to_a
      @appointments = @appointments.reject { |a| a['appointmentStatus'] == 'Cancelled' }
      render json: { record: render_to_string('_appointments', formats: [:html], layout: false), count: @appointments.size }
    end

    # Render the _checkouts partial in response to an AJAX call
    def ajax_checkouts
      @checkouts = params['checkouts'] || []
      # @checkouts.sort_by! { |c| Date.parse(c['dueDate']) }
      render json: { record: render_to_string('_checkouts', formats: [:html], layout: false), locals: { checkouts: @checkouts } }
    end

    # Retrieve a service point record from FOLIO
    def ajax_service_point
      sp_id = params['sp_id']
      url = ENV['OKAPI_URL']
      tenant = ENV['OKAPI_TENANT']
      sp = CUL::FOLIO::Edge.service_point(url, tenant, folio_token, sp_id)
      render json: sp
    end

    # Use the FOLIO gem to retrieve an instance's HRID (i.e., bib id) and source, given its UUID. Token is included
    # as a parameter so that calling this repeatedly in a loop doesn't incur multiple authentication calls. The
    # source is needed later to derermine whether this is a BD or ILL or FOLIO item.
    def ajax_catalog_link_and_source
      instance_id = params['instanceId']
      url = ENV['OKAPI_URL']
      tenant = ENV['OKAPI_TENANT']
      # Get instance HRID (e.g., bibid) for the record
      response = CUL::FOLIO::Edge.instance_record(url, tenant, folio_token, instance_id)
      link = nil
      source = nil
      if response[:code] < 300
        source = response[:instance]['source']
        # Try to identify ILL items and set source manually -- it's 'FOLIO' in the actual record.
        source = 'ill' if ill_item?(response[:instance])

        # Ignore BorrowDirect records for the link -- they have an HRID that looks like a legit bibid, but
        # it's something else BD-related. We can't link to those. But now, most sources are either MARC or
        # FOLIO. A FOLIO source indicates that this was a locally-created record -- e.g., for a temporary record
        # for a BD/ReShare item. Most of the others appear to be MARC-source. This is probably not entirely accurate,
        # but we can filter out the FOLIO records and probably get things right most of the time.
        link = "https://catalog.library.cornell.edu/catalog/#{response[:instance]['hrid']}" if source == 'MARC'
      end
      render json: { link: link, source: source }
    end

    # Render the _checkouts partial in response to an AJAX call
    def ajax_fines
      fines = params['fines']
      @fines = fines.is_a?(Array) ? fines : fines&.values.to_a
      render json: { record: render_to_string('_fines', formats: [:html], layout: false), locals: { fines: @fines } }
    end

    # Render the _available_requests partial in response to an AJAX call
    def ajax_illiad_available
      requests = params['requests']
      @available_requests = requests.is_a?(Array) ? requests : requests&.values.to_a
      render json: { record: render_to_string('_available_requests', formats: [:html], layout: false), locals: { available_requests: @available_requests } }
    end

    # Render the _pending_requests partial in response to an AJAX call
    def ajax_illiad_pending
      requests = params['requests']
      @pending_requests = requests.is_a?(Array) ? requests : requests&.values.to_a
      render json: { record: render_to_string('_pending_requests', formats: [:html], layout: false), locals: { pending_requests: @pending_requests } }
    end

    def get_bd_requests
      netid = user

      # Using the BD API is an expensive operation, so use the Rails session to cache the
      # response the first time a user accesses her account
      # return session[netid + '_bd_items'] if session[netid + '_bd_items']

      begin
        token = nil
        response = CUL::FOLIO::Edge.authenticate(ENV['RESHARE_STATUS_URL'], ENV['RESHARE_TENANT'], ENV['RESHARE_USER'], ENV['RESHARE_PW'], method: :old)
        if response[:code] >= 300
          Rails.logger.error "MyAccount error: Could not create a ReShare token for #{ENV['RESHARE_USER']}"
          render json: { error: 'Unable to retrieve BorrowDirect requests' }, status: :bad_gateway
          return
        else
          token = response[:token]
        end
        # Note that the match/term query parameters are apparently undocumented in the APIs, but
        # that's what ReShare is using internally to filter results in its apps.
        url = "#{ENV['RESHARE_STATUS_URL']}/rs/patronrequests?match=patronIdentifier&term=#{netid}&perPage=1000&state.terminal==false"
        headers = {
          'X-Okapi-Tenant' => 'cornell',
          'x-okapi-token' => token,
          :accept => 'application/json',
        }
        response = RestClient.get(url, headers)
        # TODO: check that response is in the proper form and there are no returned errors
        items = JSON.parse(response)

        # The ReShare match query is too broad and will match any portion of the netid --
        # e.g., the results for 'mjc12' will also include any that are found for 'mjc124'.
        # So we need to ensure that the patronIdentifier of each result matches our netid.
        items.select! { |i| i['patronIdentifier'] == netid }
      rescue RestClient::Exception => e
        Rails.logger.error "MyAccount error: Couldn\'t retrieve patron requests from ReShare (#{e})."
        render json: { error: 'Unable to retrieve BorrowDirect requests' }, status: :bad_gateway
        return
      end

      cleaned_items = []
      items.each do |item|
        # ReShare items that are in the state REQ_CHECKED_IN have been checked in *by staff at CUL*,
        # meaning that the book has had a temporary record created in FOLIO and is awaiting pickup
        # by the patron. Assume that such items will be handled by the FOLIO API data once they have this
        # status (either in requests/holds before patron pickup, or in loans after pickup.)
        next if item['state']['code'] == 'REQ_CHECKED_IN'

        # HACK: This is a terrible way to obtain the item title and author. Unfortunately, this information isn't surfaced
        # in the API response, but only provided as part of a marcxml description of the entire item record.
        title = ''
        author = ''
        marc = XmlSimple.xml_in(item['bibRecord'])
        record = marc['GetRecord'][0]['record'][0]
        # It can happen that, in rare cases, the metadata section is completely missing from the record.
        fields = record.dig('metadata', 0, 'record', 0, 'datafield')
        if fields
          f245 = fields.find { |f| f['tag'] == '245' }
          f245a = f245 && f245['subfield'].find { |sf| sf['code'] == 'a' }
          f245b = f245 && f245['subfield'].find { |sf| sf['code'] == 'b' }
          title = f245b ? "#{f245a['content']} #{f245b['content']}" : f245a['content']

          f100 = fields.find { |t| t['tag'] == '100' }
          f100a = f100 && f100['subfield'].find { |sf| sf['code'] == 'a' }
          author = f100a ? "#{f100a['content']}" : ''
        end

        # For the final item, we add a fake item ID number (iid) for compatibility with other items in the system
        # ReShare status *stages* are defined here: 
        # https://github.com/openlibraryenvironment/mod-rs/blob/master/service/src/main/groovy/org/olf/rs/statemodel/StatusStage.groovy
        # and *states* are here:
        # https://github.com/openlibraryenvironment/mod-rs/blob/master/doc/states.md
        # I think we only need to worry about stage to distinguish between pending and available.
        cleaned_items << {
          'tl' => title,
          'au' => author,
          'system' => 'bd',
          'status' => item['state']['code'],
          'iid' => item['hrid'],
          'lo' => item['pickupLocation'],
          'shipped' => reshare_shipped_status(item)
        }
      end

      session[netid + '_bd_items'] = cleaned_items
      render json: cleaned_items
    end

    # Use the 'audit' section of a ReShare item's metadata to determine whether the item has
    # been shipped or not. If it has, return a string to that effect that can be displayed in the UI.
    def reshare_shipped_status(item)
      return '' unless item && item['audit'].is_a?(Array)

      shipped_step = item['audit']
        .select { |step| step.dig('toStatus', 'code') == 'REQ_SHIPPED' }
        .max_by { |step| step['auditNo'].to_i }

      return '' unless shipped_step

      step_date = formatted_date(shipped_step['dateCreated'])
      "Shipped #{step_date}"
    end

    # Given a date of the form 2023-01-29T23:14:24Z, return a string formatted to 1/29/23
    def formatted_date(date)
      DateTime.parse(date).strftime('%-m/%-d/%y')
    rescue
      ''
    end

    # Given a FOLIO instance record, determine whether it's an ILL item or not. Unfortunately,
    # we have to rely on implicit metadata and assumption. I.e., an instance is *probably*
    # sourced from ILL if it (a) has a source of 'FOLIO' (locally created record, probably temporary),
    # (b) is suppressed from discovery (shouldn't be searchable or requestable), but (c) is *not*
    # suppressed from staff view.
    def ill_item?(instance)
      instance['source'] == 'FOLIO' &&
      instance['discoverySuppress'] == true &&
      instance['staffSuppress'] == false
    end

    def user
      netid = nil
      if ENV['DEBUG_USER'] && Rails.env.development?
        netid = ENV['DEBUG_USER']
      else
        netid = request.env['REMOTE_USER'] || session[:cu_authenticated_user]
      end

      netid = netid.sub('@CORNELL.EDU', '') unless netid.nil?
      netid = netid.sub('@cornell.edu', '') unless netid.nil?

      netid
    end
  end
end
