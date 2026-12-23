# This module is an interface for Aeon. Its primary function is retrieve 
# Aeon transactions and appointments for a given user, making use of the Aeon API. 
# The API key is created in Aeon Staff web client (customization Manager) and readonly endpoints are granted from that interface.
module Aeon
  require 'rest-client'
  
  def aeon_appointments(user_id)
    appointments = fetch_aeon_appointments(user_id)
  end

  private

  # Fetches Aeon appointments (only those that are pending/future) for a given user via the Aeon API.
  # The method sends a GET request to the ILLiad API to retrieve the user's ILL transactions.
  # The API key and URL are set in the environment variables
  # the API key can be reset in the Aeon web staff client, in the customization manager, and granted access to specific endpoints
  def fetch_aeon_appointments(user_id)
    headers = {
      'Accept' => 'application/json',
      'X-AEON-API-KEY' => ENV['MY_ACCOUNT_AEON_API_KEY']
    }
    response = RestClient.get "#{ENV['MY_ACCOUNT_AEON_API_URL']}/Users/#{ERB::Util.url_encode(user_id)}/appointments?pendingOnly=true", headers
    appointments = JSON.parse(response.body)
    appointments
  end

end
