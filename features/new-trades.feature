Feature: New trades in the last 24 hours
  As a player looking for fresh offers
  I want to see which trades appeared in the last 24 hours
  So that new offers stand out on every device, however often I reload

  # The history Worker records when each trade was first seen (ADR-034)

  @new-trades
  Scenario: Trades the history reports as new are highlighted, also after a reload
    Given the history Worker reports the "Iron Ingot" trade as new
    And the app is loaded with dynamic mock data and price history
    Then the "Iron Ingot" trade should be highlighted as new
    And the "Blaze Rod" trade should not be highlighted as new
    When I refresh the page
    Then the "Iron Ingot" trade should be highlighted as new

  @new-trades @filter
  Scenario: The New filter lists the trades of the last 24 hours
    Given the history Worker reports the "Iron Ingot" trade as new
    And the app is loaded with dynamic mock data and price history
    When I turn on the "New in the last 24 hours" filter in the Buying menu
    Then I should see only 1 trades
    And the "Iron Ingot" trade should be highlighted as new

  @new-trades @dashboard
  Scenario: The dashboard lists the new trades, also on a first visit
    Given the history Worker reports the "Iron Ingot" trade as new
    And the app is loaded with dynamic mock data and price history
    When I click the dashboard toggle button
    Then the deals dashboard should be visible
    And the new trades section should list "Iron ingot"

  @new-trades @refresh
  Scenario: A trade that appears in a refresh is highlighted at once
    Given the history Worker reports the "Iron Ingot" trade as new
    And the app is loaded with dynamic mock data and price history
    When the shop data refreshes with 1 new trade(s) for "Netherite Ingot"
    Then the "Netherite Ingot" trade should have a "new" indicator
    And the "Iron Ingot" trade should be highlighted as new

  @new-trades @fallback
  Scenario: Without the history's new trades, trades new since the last visit are highlighted
    Given the history Worker fails to report new trades
    And the app is loaded with dynamic mock data and price history
    When the shop data refreshes with 1 new trade(s) for "Netherite Ingot"
    And I refresh the page
    Then the "Netherite Ingot" trade should have a "new" indicator
    And the "Iron Ingot" trade should not be highlighted as new

  @new-trades @refresh
  Scenario: A trade that appeared during the visit is no longer new a day later
    Given the history Worker fails to report new trades
    And the app is loaded with dynamic mock data and price history
    When the shop data refreshes with 1 new trade(s) for "Netherite Ingot"
    Then the "Netherite Ingot" trade should have a "new" indicator
    When a day passes
    Then the "Netherite Ingot" trade should not be highlighted as new
