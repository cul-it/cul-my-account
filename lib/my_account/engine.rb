module MyAccount
  class Engine < ::Rails::Engine
    isolate_namespace MyAccount

    config.autoload_paths += Dir["#{config.root}/spec/support"]
    config.assets.precompile << "my_account/account.js"
    config.assets.precompile << "my_account/tablesort.js"
    config.assets.precompile << "my_account/privacy.js"
    config.assets.precompile << "my_account/application.css"

    config.to_prepare do
      # Make the main Blacklight app's helpers available to the engine.
      # This is required for the overriding of engine views and helpers to work correctly.
      MyAccount::ApplicationController.helper Rails.application.helpers
    end
  end

  def self.config(&block)
    yield Engine.config if block
    Engine.config
  end
  
end
