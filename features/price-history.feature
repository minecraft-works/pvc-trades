Feature: Price history in the trade details
  As a player judging a price
  I want to see how the item's market price moved recently
  So that I can tell whether to buy now or wait

  Background:
    Given the app is loaded with price history enabled

  @price-history
  Scenario: Trade details show the price history and its recent changes
    Given the history service reports a price that fell 12 % this week
    When I open the details of the enchanted diamond sword
    Then the trade details show a price chart
    And the price changes read "6 % in 24 hours" and "12 % in 7 days" going down
    And the price heading shows no change over the last hour
    And the price history has a single divider above it
    And the price history was requested for the diamond sword in diamond

  @price-history
  Scenario: Trade details keep their size while the price history loads
    Given the history service answers slowly with a price that fell 12 % this week
    When I open the details of the enchanted diamond sword
    Then space for the price history is reserved while it loads
    When the history service answers
    Then the trade details show a price chart
    And the trade details dialog kept its height

  @price-history
  Scenario: Trade details show no price history without data
    Given the history service has no data
    When I open the details of the enchanted diamond sword
    Then the trade details dialog should be visible
    And the trade details show no price history
    And the trade details show no divider

  @price-history @error
  Scenario: Trade details still open when the history service is down
    Given the history service is down
    When I open the details of the enchanted diamond sword
    Then the trade details dialog should be visible
    And I should see the result item name
    And the trade details show no price history

  @price-history
  Scenario: A trend arrow with the change in the trade row opens the price history
    Given the price trends report that the diamond sword fell 12 % in the last hour
    And the history service reports a price that fell 12 % this week
    Then the diamond sword row shows "▼12%" falling 12 % in the last hour
    When I click the trend arrow of the diamond sword
    Then the trade details dialog should be visible
    And the trade details show a price chart
    And the price heading reads "12 % in 1 hour" going down
    And the map dialog is not opened

  @price-history
  Scenario: Only pairs that moved show a trend arrow
    Given the price trends report that only the emerald rose 4 % in the last hour
    Then the emerald row shows "▲4%" rising 4 % in the last hour
    And the diamond sword row shows no trend arrow

  @price-history
  Scenario: The price history of an item without enchantments has a single divider above it
    Given the price trends report that only the emerald rose 4 % in the last hour
    And the history service reports a price that fell 12 % this week
    When I click the trend arrow of the emerald
    Then the trade details show a price chart
    And the price history has a single divider above it

  @price-history @error
  Scenario: No trend arrows when the price trends are unavailable
    Given the price trends are unavailable
    Then no trade row shows a trend arrow

  @price-history
  Scenario: The price chart shows axes and samples prices along the x-axis
    Given the history service reports a price that fell 12 % this week
    When I open the details of the enchanted diamond sword
    Then the price chart shows Y-axis and X-axis ticks
    When I hover near the left side of the price chart
    Then the price chart shows a sampled market price of "16"
    When I move the pointer off the price chart
    Then the price chart shows the summary range again

  @price-history @keyboard
  Scenario: The price chart can be sampled with the keyboard
    Given the history service reports a price that fell 12 % this week
    When I open the details of the enchanted diamond sword
    And I focus the price chart and press ArrowLeft
    Then the price chart shows a sampled market price of "15"
    When I press Escape on the price chart
    Then the trade details dialog should be visible
    And the price chart shows the summary range again

  @price-history @touch
  Scenario: The price chart can be sampled by touch
    Given the history service reports a price that fell 12 % this week
    When I open the details of the enchanted diamond sword
    And I tap the left side of the price chart
    Then the price chart shows a sampled market price of "16"
