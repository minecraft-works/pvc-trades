Feature: Price history in the trade details
  As a player judging a price
  I want to see how the item's median price moved recently
  So that I can tell whether to buy now or wait

  Background:
    Given the app is loaded with price history enabled

  @price-history
  Scenario: Trade details show the price history and trend
    Given the history service reports a price that fell 12 % this week
    When I open the details of the enchanted diamond sword
    Then the trade details show a price chart
    And the price trend reads "12 % in 7 days" going down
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

  @price-history
  Scenario: Trade details still open when the history service is down
    Given the history service is down
    When I open the details of the enchanted diamond sword
    Then the trade details dialog should be visible
    And I should see the result item name
    And the trade details show no price history

  @price-history
  Scenario: A trend arrow in the trade row opens the price history
    Given the price trends report that the diamond sword fell 12 % this week
    And the history service reports a price that fell 12 % this week
    Then the diamond sword row shows a falling price trend
    When I click the trend arrow of the diamond sword
    Then the trade details dialog should be visible
    And the trade details show a price chart
    And the map dialog is not opened

  @price-history
  Scenario: No trend arrows when the price trends are unavailable
    Given the price trends are unavailable
    Then no trade row shows a trend arrow
