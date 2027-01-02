# @no-keyboard: no key of its own; the New filter is a Buying menu row turned on with the arrows and Enter like any other (exclude-and-hide.feature's @keyboard scenario picks one so), and the highlight is drawn on the row
@no-keyboard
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

  @new-trades @refresh
  Scenario: A trade that appears in a refresh is highlighted at once
    Given the history Worker reports the "Iron Ingot" trade as new
    And the app is loaded with dynamic mock data and price history
    When the shop data refreshes with 1 new trade(s) for "Netherite Ingot"
    Then the "Netherite Ingot" trade should have a "new" indicator
    And the "Iron Ingot" trade should be highlighted as new

  @new-trades @fallback @error
  Scenario: Without the history's new trades, only trades that appear during the visit are highlighted
    Given the history Worker fails to report new trades
    And the app is loaded with dynamic mock data and price history
    When the shop data refreshes with 1 new trade(s) for "Netherite Ingot"
    Then the "Netherite Ingot" trade should have a "new" indicator
    When I refresh the page
    Then the "Netherite Ingot" trade should not be highlighted as new
    And the "Iron Ingot" trade should not be highlighted as new

  @new-trades @refresh
  Scenario: A trade that appeared during the visit is no longer new a day later
    Given the history Worker fails to report new trades
    And the app is loaded with dynamic mock data and price history
    When the shop data refreshes with 1 new trade(s) for "Netherite Ingot"
    Then the "Netherite Ingot" trade should have a "new" indicator
    When a day passes
    Then the "Netherite Ingot" trade should not be highlighted as new

  # A touch screen leaves the filters' counts out of the menu's rows: the bar under the menu tells it
  @new-trades @filter @touch
  Scenario: On a touch screen the New filter is a tap, and the bar under the menu tells how many trades it leaves
    Given the history Worker reports the "Iron Ingot" trade as new
    And the app is loaded with dynamic mock data and price history
    When I tap the Buying field
    And I tap "New in the last 24 hours" in the Buying menu
    Then the bar under the menu should read "Show 1 trade"
    When I tap the bar under the menu
    Then I should see only 1 trades
    And the "Iron Ingot" trade should be highlighted as new
