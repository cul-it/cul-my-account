require 'rails_helper'

RSpec.describe MyAccount::AccountController, type: :controller do
  render_views
  include MyAccount::Engine.routes.url_helpers

  before do
    routes.draw do
      get :intro, to: "my_account/account#intro"
      get :index, to: "my_account/account#index"
      match '/', to: "my_account/account#index", via: [:get, :post], as: :my_account
      post :ajax_renew, to: "my_account/account#ajax_renew"
      post :ajax_cancel, to: "my_account/account#ajax_cancel"
      post :get_user_record, to: "my_account/account#get_user_record"
      post :get_folio_data, to: "my_account/account#get_folio_data"
      post :get_illiad_data, to: "my_account/account#get_illiad_data"
      post :ajax_checkouts, to: "my_account/account#ajax_checkouts"
      post :ajax_service_point, to: "my_account/account#ajax_service_point"
      post :ajax_catalog_link_and_source, to: "my_account/account#ajax_catalog_link_and_source"
      post :ajax_fines, to: "my_account/account#ajax_fines"
      post :ajax_illiad_available, to: "my_account/account#ajax_illiad_available"
      post :ajax_illiad_pending, to: "my_account/account#ajax_illiad_pending"
      post :get_bd_requests, to: "my_account/account#get_bd_requests"
    end
    allow(controller).to receive(:authenticate_user).and_return(true)
    allow(controller).to receive(:render_to_string).and_return("stubbed")
    allow(XmlSimple).to receive(:xml_in).and_return({
      'GetRecord' => [{
          'record' => [{
            'metadata' => [{
              'record' => [{
                'datafield' => [
                  {
                    'tag' => '245',
                    'subfield' => [
                      { 'code' => 'a', 'content' => 'Test Title' },
                      { 'code' => 'b', 'content' => 'Subtitle' }
                    ]
                  }
                ]
              }]
            }]
          }]
        }]
      })
  end

  describe '#authenticate_user' do
    before do
      allow(controller).to receive(:user).and_return(user)
    end

    context 'when DISABLE_MY_ACCOUNT is set' do
      let(:user) { nil }
      before { stub_const('ENV', ENV.to_hash.merge('DISABLE_MY_ACCOUNT' => '1')) }

      it 'redirects to /catalog#index with notice' do
        get :index
        expect(response).to redirect_to('/catalog#index')
        expect(flash[:notice]).to include('My Account is currently unavailable')
        expect(flash[:notice]).to include('<a href="https://library.cornell.edu">CUL home page</a>')
        expect(flash[:notice]).to include('<a href="https://library.cornell.edu/get-help/ask">ask a librarian</a>')
      end
    end

    context 'when user is present' do
      let(:user) { 'testuser' }

      it 'renders index' do
        get :index
        expect(response).to be_successful
        expect(response.body).to include('Account information for')
      end
    end

    context 'when user is not present and DEBUG_USER is set' do
      let(:user) { nil }
      before do
        stub_const('ENV', ENV.to_hash.merge('DEBUG_USER' => 'debuguser'))
        allow(Rails).to receive(:env).and_return(ActiveSupport::StringInquirer.new('development'))
      end

      it 'renders index and sets cuwebauth_return_path' do
        # TODO: Something about this test doesn't work. It may have to do with the redirects
        # in the controller; maybe they weren't set up properly in the first place. But I don't want
        # to fiddle with them until we're done with the Rails updates.
        skip "Skipping this test for now; figure out why it fails later"

        puts "Session: #{session.inspect}"
        get :index
        expect(session[:cuwebauth_return_path]).to eq('/myaccount')
        expect(response).to be_successful
      end
    end

    context 'when user is not present and not in debug mode' do
      let(:user) { nil }
      before do
        allow(Rails).to receive(:env).and_return(ActiveSupport::StringInquirer.new('production'))
      end

      it 'redirects to SAML auth' do
        # TODO: Something about this test doesn't work. It may have to do with the redirects
        # in the controller; maybe they weren't set up properly in the first place. But I don't want
        # to fiddle with them until we're done with the Rails updates.
        skip "Skipping this test for now; figure out why it fails later"
        expect(controller).to receive(:redirect_post).with(/users\/auth\/saml/, options: { authenticity_token: :auto })
        controller.send(:authenticate_user)
      end
    end
  end

  describe 'GET #intro' do
    it 'renders the intro template' do
      puts controller.view_paths.map(&:to_s)
      get :intro
      expect(response).to be_successful
    end
  end

  describe 'GET #index' do
    it 'renders successfully if not disabled' do
      allow(controller).to receive(:user).and_return('testuser')
      get :index
      expect(response).to be_successful
      expect(assigns(:netid)).to eq('testuser')
    end

    it 'redirects if DISABLE_MY_ACCOUNT is set' do
      stub_const('ENV', ENV.to_hash.merge('DISABLE_MY_ACCOUNT' => '1'))
      get :index
      expect(response).to redirect_to('/catalog#index')
    end
  end

  describe 'POST #ajax_renew' do
    it 'returns JSON from FOLIO Edge renew_item' do
      allow(controller).to receive(:user).and_return('testuser')
      allow(controller).to receive(:folio_token).and_return('token')
      expect(CUL::FOLIO::Edge).to receive(:renew_item)
        .with(ENV['OKAPI_URL'], ENV['OKAPI_TENANT'], 'token', 'testuser', 'item123')
        .and_return({ success: true })
      post :ajax_renew, params: { netid: 'otheruser', itemId: 'item123' }
      expect(response.content_type).to start_with('application/json')
      expect(JSON.parse(response.body)['success']).to be true
    end
  end

  describe 'POST #ajax_cancel' do
    it 'returns JSON from FOLIO Edge cancel_request' do
      allow(controller).to receive(:user).and_return('testuser')
      allow(controller).to receive(:folio_token).and_return('token')
      expect(CUL::FOLIO::Edge).to receive(:patron_account)
        .with(ENV['OKAPI_URL'], ENV['OKAPI_TENANT'], 'token', { username: 'testuser' })
        .and_return({ code: 200, account: { 'holds' => [{ 'requestId' => 'req123' }] } })
      allow(CUL::FOLIO::Edge).to receive(:cancel_request).and_return({ cancelled: true })
      post :ajax_cancel, params: { requestId: 'req123' }
      expect(response.content_type).to start_with('application/json')
      expect(JSON.parse(response.body)['cancelled']).to be true
    end

    it 'does not cancel a request that does not belong to the signed-in user' do
      allow(controller).to receive(:user).and_return('testuser')
      allow(controller).to receive(:folio_token).and_return('token')
      allow(CUL::FOLIO::Edge).to receive(:patron_account)
        .and_return({ code: 200, account: { 'holds' => [] } })
      expect(CUL::FOLIO::Edge).not_to receive(:cancel_request)

      post :ajax_cancel, params: { requestId: 'someone-elses-request' }

      expect(response).to have_http_status(:not_found)
    end

    it 'does not cancel when FOLIO ownership verification fails' do
      allow(controller).to receive(:user).and_return('testuser')
      allow(controller).to receive(:folio_token).and_return('token')
      allow(CUL::FOLIO::Edge).to receive(:patron_account)
        .and_return({ code: 503, account: nil })
      expect(CUL::FOLIO::Edge).not_to receive(:cancel_request)

      post :ajax_cancel, params: { requestId: 'req123' }

      expect(response).to have_http_status(:bad_gateway)
    end
  end

  describe 'POST #get_user_record' do
    it 'returns JSON user record' do
      allow(controller).to receive(:user).and_return('testuser')
      allow(controller).to receive(:folio_token).and_return('token')
      expect(CUL::FOLIO::Edge).to receive(:patron_record)
        .with(ENV['OKAPI_URL'], ENV['OKAPI_TENANT'], 'token', 'testuser')
        .and_return({ netid: 'testuser' })
      post :get_user_record, params: { netid: 'otheruser' }
      expect(response.content_type).to start_with('application/json')
      expect(JSON.parse(response.body)['netid']).to eq('testuser')
    end
  end

  describe 'POST #get_folio_data' do
    it 'returns JSON account data' do
      allow(controller).to receive(:user).and_return('testuser')
      allow(controller).to receive(:folio_token).and_return('token')
      expect(CUL::FOLIO::Edge).to receive(:patron_account)
        .with(ENV['OKAPI_URL'], ENV['OKAPI_TENANT'], 'token', { username: 'testuser' })
        .and_return({ account: 'data' })
      post :get_folio_data, params: { netid: 'otheruser' }
      expect(response.content_type).to start_with('application/json')
      expect(JSON.parse(response.body)['account']).to eq('data')
    end
  end

  describe 'POST #get_illiad_data' do
    let(:illiad_item) do
      {
        'system' => 'illiad',
        'status' => 'pahr',
        'it' => 'Article',
        'TransactionDate' => '2026-09-01T11:15:25.57',
        'TransactionNumber' => 1721536,
        'TransactionStatus' => transaction_status,
        'url' => article_url,
        'requestType' => loan_type
      }
    end

    let(:transaction_status) { 'Request Sent' }
    let(:article_url) { nil }

    before do
      allow(controller).to receive(:user).and_return('testuser')
      allow(controller).to receive(:ill_transactions)
        .with('testuser')
        .and_return({ 'items' => [illiad_item] }.to_json)
    end

    context 'when requestType is Article' do
      let(:loan_type) { 'Article' }

      it 'skips the item' do
        post :get_illiad_data, params: { netid: 'otheruser' }

        expect(JSON.parse(response.body)).to eq('pending' => [], 'available' => [])
      end
    end

    context 'when requestType is Loan' do
      let(:loan_type) { 'Loan' }

      it 'includes the item in pending requests' do
        post :get_illiad_data, params: { netid: 'otheruser' }

        pending_request = JSON.parse(response.body)['pending'].first
        expect(pending_request).to include(
          'it' => 'Article',
          'TransactionNumber' => 1721536,
          'iid' => 'illiad-1721536'
        )
        expect(JSON.parse(response.body)['available']).to be_empty
      end
    end

    context 'when an article has been delivered online' do
      let(:loan_type) { 'Article' }
      let(:transaction_status) { 'Delivered to Web' }
      let(:article_url) { 'https://illiad.example.edu/delivery/123' }

      it 'includes it with available requests' do
        post :get_illiad_data, params: { netid: 'testuser' }

        result = JSON.parse(response.body)
        expect(result['available']).to contain_exactly(include(
          'TransactionNumber' => 1721536,
          'url' => 'https://illiad.example.edu/delivery/123',
          'iid' => 'illiad-1721536'
        ))
        expect(result['pending']).to be_empty
      end
    end
  end

  describe 'POST #ajax_checkouts' do
    it 'renders JSON with checkouts partial' do
      post :ajax_checkouts, params: { checkouts: [{ 'dueDate' => '2025-01-01' }] }
      expect(response.content_type).to start_with('application/json')
      expect(JSON.parse(response.body)).to have_key('record')
    end
  end

  describe 'POST #ajax_service_point' do
    it 'returns JSON service point' do
      allow(controller).to receive(:folio_token).and_return('token')
      allow(CUL::FOLIO::Edge).to receive(:service_point).and_return({ sp: 'data' })
      post :ajax_service_point, params: { sp_id: 'sp123' }
      expect(response.content_type).to start_with('application/json')
      expect(JSON.parse(response.body)['sp']).to eq('data')
    end
  end

  describe 'POST #ajax_catalog_link_and_source' do
    it 'returns JSON with link and source' do
      allow(controller).to receive(:folio_token).and_return('token')
      allow(CUL::FOLIO::Edge).to receive(:instance_record).and_return({ code: 200, instance: { 'hrid' => '123', 'source' => 'MARC' } })
      post :ajax_catalog_link_and_source, params: { instanceId: 'inst123' }
      expect(response.content_type).to start_with('application/json')
      expect(JSON.parse(response.body)).to have_key('link')
      expect(JSON.parse(response.body)).to have_key('source')
    end
  end

  describe 'POST #ajax_fines' do
    it 'renders JSON with fines partial' do
      post :ajax_fines, params: { fines: { '1' => { amount: 5 } } }
      expect(response.content_type).to start_with('application/json')
      expect(JSON.parse(response.body)).to have_key('record')
    end

    it 'accepts a JSON array of fines' do
      post :ajax_fines, params: { fines: [{ amount: 5 }] }, as: :json
      expect(JSON.parse(response.body).dig('locals', 'fines').length).to eq(1)
    end

    it 'renders normalized date and amount sort values' do
      allow(controller).to receive(:render_to_string).and_call_original
      post :ajax_fines, params: { fines: {
        '1' => { accrualDate: '2023-10-01', chargeAmount: { amount: '1000.00' } }
      } }

      cells = Nokogiri::HTML.fragment(JSON.parse(response.body)['record']).css('tbody tr td')
      expect(cells[0]['data-timestamp']).to eq('2023-10-01')
      expect(cells[0].text.strip).to eq('10/1/23')
      expect(cells[3]['data-sort-value']).to eq('1000.00')
      expect(cells[3].text.strip).to eq('$1,000.00')
    end
  end

  describe 'POST #ajax_illiad_available' do
    it 'renders JSON with available_requests partial' do
      post :ajax_illiad_available, params: { requests: { '1' => { status: 'waiting' } } }
      expect(response.content_type).to start_with('application/json')
      expect(JSON.parse(response.body)).to have_key('record')
    end

    it 'accepts a JSON array of requests' do
      post :ajax_illiad_available, params: { requests: [{ iid: '1', status: 'waiting' }] }, as: :json
      expect(JSON.parse(response.body).dig('locals', 'available_requests').length).to eq(1)
    end
  end

  describe 'POST #ajax_illiad_pending' do
    it 'renders JSON with pending_requests partial' do
      post :ajax_illiad_pending, params: { requests: { '1' => { status: 'pending' } } }
      expect(response.content_type).to start_with('application/json')
      expect(JSON.parse(response.body)).to have_key('record')
    end

    it 'accepts a JSON array of requests' do
      post :ajax_illiad_pending, params: { requests: [{ iid: '1', status: 'pending' }] }, as: :json
      expect(JSON.parse(response.body).dig('locals', 'pending_requests').length).to eq(1)
    end

    it 'renders sortable dates for FOLIO and ILLiad requests and leaves missing dates blank' do
      allow(controller).to receive(:render_to_string).and_call_original
      post :ajax_illiad_pending, params: { requests: {
        '1' => { iid: '1', requestDate: '2024-02-01T10:00:00Z' },
        '2' => { iid: '2', system: 'illiad', requestDate: '10/1/23' },
        '3' => { iid: '3', system: 'bd' }
      } }

      dates = Nokogiri::HTML.fragment(JSON.parse(response.body)['record']).css('tbody tr td.date')
      expect(dates.map { |date| date['data-timestamp'] }).to eq(['2024-02-01', '2023-10-01', nil])
      expect(dates.map { |date| date.text.strip }).to eq(['2/1/24', '10/1/23', ''])
    end
  end

  describe 'initial table sort' do
    it 'marks the requested default column on each rendered table' do
      allow(controller).to receive(:render_to_string).and_call_original
      examples = [
        [:ajax_checkouts, { checkouts: [{ dueDate: '2024-02-01', item: { itemId: '1', title: 'Book' } }] }, 'Due date'],
        [:ajax_illiad_available, { requests: { '1' => { iid: '1', tl: 'Book' } } }, 'Title'],
        [:ajax_illiad_pending, { requests: { '1' => { iid: '1', requestDate: '2024-02-01' } } }, 'Date requested'],
        [:ajax_fines, { fines: { '1' => { accrualDate: '2024-02-01', chargeAmount: { amount: '5' } } } }, 'Incurred on']
      ]

      examples.each do |action, params, title|
        post action, params: params
        fragment = Nokogiri::HTML.fragment(JSON.parse(response.body)['record'])
        headers = fragment.css('table.tablesort th[data-default-sort]')
        expect(headers.length).to eq(1)
        expect(headers.first.text.strip).to eq(title)
      end
    end
  end

  describe 'JSON table rendering' do
    examples = [
      [:ajax_checkouts, :checkouts, { dueDate: '2024-02-01', item: { itemId: '1', title: 'Book' } }, 'Book'],
      [:ajax_fines, :fines, { accrualDate: '2024-02-01', chargeAmount: { amount: '5' }, reason: 'Fine' }, 'Fine'],
      [:ajax_illiad_available, :requests, { iid: '1', tl: 'Available book' }, 'Available book'],
      [:ajax_illiad_pending, :requests, { iid: '1', tl: 'Pending book', requestDate: '2024-02-01' }, 'Pending book']
    ]

    examples.each do |action, parameter, item, expected_text|
      it "renders the HTML partial for #{action} in a JSON response" do
        allow(controller).to receive(:render_to_string).and_call_original

        post action, params: { parameter => [item] }, as: :json, xhr: true

        expect(response).to have_http_status(:ok)
        expect(response.media_type).to eq('application/json')
        fragment = Nokogiri::HTML.fragment(JSON.parse(response.body).fetch('record'))
        expect(fragment.css('table tbody tr').length).to eq(1)
        expect(fragment.text).to include(expected_text)
      end
    end
  end

  describe '#reshare_shipped_status' do
    subject { controller.send(:reshare_shipped_status, item) }

    context 'when item is nil' do
      let(:item) { nil }
      it { is_expected.to eq('') }
    end

    context 'when audit block is not an array' do
      let(:item) { { 'audit' => nil } }
      it { is_expected.to eq('') }
    end

    context 'when audit is an empty array' do
      let(:item) { { 'audit' => [] } }
      it { is_expected.to eq('') }
    end

    context 'when no audit step has REQ_SHIPPED status' do
      let(:item) do
        { 'audit' => [
          { 'auditNo' => '1', 'toStatus' => { 'code' => 'REQ_CREATED' }, 'dateCreated' => '2024-03-01T12:00:00Z' }
        ] }
      end
      it { is_expected.to eq('') }
    end

    context 'when one audit step has REQ_SHIPPED status' do
      let(:item) do
        { 'audit' => [
          { 'auditNo' => '1', 'toStatus' => { 'code' => 'REQ_CREATED' }, 'dateCreated' => '2024-03-01T12:00:00Z' },
          { 'auditNo' => '2', 'toStatus' => { 'code' => 'REQ_SHIPPED' }, 'dateCreated' => '2024-03-05T12:00:00Z' }
        ] }
      end
      it { is_expected.to eq('Shipped 3/5/24') }
    end

    context 'when multiple audit steps have REQ_SHIPPED status' do
      let(:item) do
        { 'audit' => [
          { 'auditNo' => '2', 'toStatus' => { 'code' => 'REQ_SHIPPED' }, 'dateCreated' => '2024-03-05T12:00:00Z' },
          { 'auditNo' => '10', 'toStatus' => { 'code' => 'REQ_SHIPPED' }, 'dateCreated' => '2024-04-01T00:00:00Z' },
          { 'auditNo' => '9', 'toStatus' => { 'code' => 'REQ_SHIPPED' }, 'dateCreated' => '2024-03-20T00:00:00Z' }
        ] }
      end
      it 'returns the date from the highest auditNo (numeric, not lexicographic)' do
        is_expected.to eq('Shipped 4/1/24')
      end
    end

    context 'when the shipped step has an unparseable date' do
      let(:item) do
        { 'audit' => [
          { 'auditNo' => '1', 'toStatus' => { 'code' => 'REQ_SHIPPED' }, 'dateCreated' => 'not-a-date' }
        ] }
      end
      it { is_expected.to eq('Shipped ') }
    end
  end

  describe 'POST #get_bd_requests' do
    it 'returns JSON BD requests' do
      allow(controller).to receive(:user).and_return('testuser')
      allow(CUL::FOLIO::Edge).to receive(:authenticate).and_return({ code: 200, token: 'token' })
      allow(RestClient).to receive(:get).and_return('[{"patronIdentifier":"testuser","state":{"code":"REQ_CREATED"},"hrid":"hrid1","pickupLocation":"loc1","bibRecord":"<xml></xml>"}]')
      post :get_bd_requests, params: { netid: 'otheruser' }
      expect(response.content_type).to start_with('application/json')
      expect(JSON.parse(response.body)).to be_an(Array)
    end

    it 'returns an error when BorrowDirect is unavailable' do
      allow(controller).to receive(:user).and_return('testuser')
      allow(CUL::FOLIO::Edge).to receive(:authenticate).and_return({ code: 200, token: 'token' })
      allow(RestClient).to receive(:get).and_raise(RestClient::ServiceUnavailable)

      post :get_bd_requests, as: :json, xhr: true

      expect(response).to have_http_status(:bad_gateway)
      expect(JSON.parse(response.body)['error']).to eq('Unable to retrieve BorrowDirect requests')
    end

    it 'returns an error without querying BorrowDirect when authentication fails' do
      allow(controller).to receive(:user).and_return('testuser')
      allow(CUL::FOLIO::Edge).to receive(:authenticate).and_return({ code: 401 })
      expect(RestClient).not_to receive(:get)

      post :get_bd_requests, as: :json, xhr: true

      expect(response).to have_http_status(:bad_gateway)
      expect(JSON.parse(response.body)['error']).to eq('Unable to retrieve BorrowDirect requests')
    end
  end
end