MyAccount::Engine.routes.draw do
  match '/login' => 'account#intro', via: [:get]
  match '/' => 'account#index', via: [:get, :post], as: 'myaccount'
  match '/get_user_record' => 'account#get_user_record', via: [:post]
  match '/get_folio_data' => 'account#get_folio_data', via: [:post]
  match '/get_illiad_data' => 'account#get_illiad_data', via: [:post]
  match '/get_aeon_data' => 'account#get_aeon_data', via: [:post]
  match '/ajax_appointments' => 'account#ajax_appointments', via: [:post]
  match '/ajax_checkouts' => 'account#ajax_checkouts', via: [:post]
  match '/ajax_illiad_available' => 'account#ajax_illiad_available', via: [:post]
  match '/ajax_illiad_pending' => 'account#ajax_illiad_pending', via: [:post]
  match '/ajax_fines' => 'account#ajax_fines', via: [:post]
  match '/ajax_renew' => 'account#ajax_renew', via: [:post]
  match '/ajax_cancel' => 'account#ajax_cancel', via: [:post]
  match '/ajax_catalog_link_and_source' => 'account#ajax_catalog_link_and_source', via: [:post]
  match '/get_bd_requests' => 'account#get_bd_requests', via: [:post]
  match '/ajax_service_point' => 'account#ajax_service_point', via: [:post]
end
